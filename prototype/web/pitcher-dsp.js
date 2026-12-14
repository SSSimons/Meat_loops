// Independent monophonic YIN + pitch-synchronous overlap-add. No host/device code.
const finite=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
function rate(sr){if(!finite(sr,8000,192000))throw new RangeError('Invalid Pitcher sample rate');return sr;}
export function normalizePitcher(e={}){
  const speed=e.speed??.7,fineCents=e.fineCents??0,minFrequency=e.minFrequency??110,referenceChannel=e.referenceChannel??0,gender=e.gender??0,formantMode=e.formantMode??'preserve';
  const noteMask=e.noteMask??Array(12).fill(1);
  if(e.midiPort!=null&&(!Number.isInteger(e.midiPort)||!finite(e.midiPort,0,255)||referenceChannel===2||
      !Array.isArray(e.voicePans)||e.voicePans.length!==4||e.voicePans.some(p=>!finite(p,-1,1))||
      !finite(e.stereoSpread,0,1)))return null;
  if(!finite(speed,0,1)||!finite(fineCents,-100,100)||![25,55,80,110,170,220].includes(minFrequency)||
    ![0,1,2].includes(referenceChannel)||!Array.isArray(noteMask)||noteMask.length!==12||noteMask.some(x=>x!==0&&x!==1)||!noteMask.some(Boolean)||
    !['preserve','shift'].includes(formantMode)||!finite(gender,-100,100)||(e.referenceHz??440)!==440)return null;
  return {...e,type:'pitcher',speed,fineCents,minFrequency,referenceChannel,gender,noteMask:[...noteMask],referenceHz:440,formantMode,approximate:true,implementationStatus:'partial',
    ...(e.midiPort==null?{}:{voicePans:[...e.voicePans]})};
}
function dimensions(e,sr){const p=normalizePitcher(e);if(!p)throw new TypeError('Unsupported Pitcher profile');rate(sr);
  const period=Math.ceil(sr/p.minFrequency),latency=Math.ceil(sr*(3/p.minFrequency+.01));
  return {p,period,latency,history:latency+period*4+8,output:period*4+8};
}
export const pitcherLatencySamples=(e,sr=48000)=>dimensions(e,sr).latency;
export const pitcherTailSeconds=(e,sr=48000)=>{const d=dimensions(e,sr);return (d.latency+6*d.period)/sr+.02;};
export function pitcherMemoryBytes(e,sr=48000){const d=dimensions(e,sr),step=Math.max(1,Math.floor(sr/6000)),lag=Math.ceil(sr/step/d.p.minFrequency),n=lag*2+4,base=8*(2*d.history+3*d.output+2049+2*n+lag+1+2);return d.p.midiPort!=null?4*base+80:d.p.referenceChannel===2?2*base+16:base;}

export class PitchDetector{
  constructor(sr=48000,minFrequency=110){rate(sr);if(![25,55,80,110,170,220].includes(minFrequency))throw new RangeError('Invalid Pitcher detector range');this.step=Math.max(1,Math.floor(sr/6000));this.sampleRate=sr/this.step;
    this.maxLag=Math.ceil(this.sampleRate/minFrequency);this.minLag=Math.max(2,Math.floor(this.sampleRate/1200));this.size=2*this.maxLag+4;
    this.ring=new Float64Array(this.size);this.frame=new Float64Array(this.size);this.difference=new Float64Array(this.maxLag+1);
    this.hop=Math.max(1,Math.round(this.sampleRate*.01));this.reset();}
  reset(){this.ring.fill(0);this.frame.fill(0);this.difference.fill(0);this.position=0;this.count=0;this.sum=0;this.samples=0;this.hops=0;this.frequency=0;this.confidence=0;this.voiced=false;this.analyses=0;}
  process(x){this.sum+=x;if(++this.count<this.step)return false;
    this.ring[this.position]=this.sum/this.step;this.sum=0;this.count=0;this.position=(this.position+1)%this.size;this.samples++;
    if(++this.hops<this.hop||this.samples<this.size)return false;this.hops=0;this.analyze();return true;}
  analyze(){this.analyses++;const n=this.size,f=this.frame,d=this.difference,w=this.maxLag;
    let energy=0;for(let i=0;i<n;i++){const x=this.ring[(this.position+i)%n];f[i]=x;energy+=x*x;}
    if(energy/n<1e-20){this.voiced=false;this.confidence=0;return;}
    d[0]=1;let cumulative=0;
    for(let lag=1;lag<=w;lag++){let value=0;for(let j=0;j<w;j++){const delta=f[j]-f[j+lag];value+=delta*delta;}cumulative+=value;d[lag]=cumulative?value*lag/cumulative:1;}
    let best=0;
    for(let lag=this.minLag;lag<w;lag++)if(d[lag]<.15){while(lag+1<w&&d[lag+1]<d[lag])lag++;best=lag;break;}
    if(!best){this.voiced=false;this.confidence=0;return;}
    const before=d[best-1],value=d[best],after=d[best+1],den=before-2*value+after;
    const refined=best+(den?Math.max(-.5,Math.min(.5,.5*(before-after)/den)):0);
    this.frequency=this.sampleRate/refined;this.confidence=1-value;this.voiced=true;
  }
}

export function nearestPitchNote(frequency,mask,referenceHz=440){
  const note=69+12*Math.log2(frequency/referenceHz);let best=Math.round(note),distance=Infinity;
  for(let k=Math.max(0,Math.floor(note)-12);k<=Math.min(127,Math.ceil(note)+12);k++)if(mask[k%12]&&Math.abs(k-note)<distance){best=k;distance=Math.abs(k-note);}
  return best-note;
}
export class PitcherKernel{
  constructor(effect={},sampleRate=48000){const d=dimensions(effect,sampleRate);this.effect=d.p;this.sampleRate=sampleRate;this.latencySamples=d.latency;this.maxPeriod=d.period;
    if(d.p.midiPort!=null){
      this.midiVoices=d.p.voicePans.map(()=>new PitcherKernel({...d.p,midiPort:null},sampleRate));
      this.midiGains=new Float64Array(4);
      this.midiNotes=new Float64Array(4);
      this.midiFade=1/(sampleRate*.008);
      this.output=new Float64Array(2);
      this.detector=this.midiVoices[0].detector;
      for(const voice of this.midiVoices)voice.detector=this.detector;
      this.setControls(d.p.speed,d.p.fineCents,d.p.gender);
      this.reset();
      return;
    }
    if(d.p.referenceChannel===2){this.output=new Float64Array(2);this.lanes=[new PitcherKernel({...d.p,referenceChannel:0},sampleRate),new PitcherKernel({...d.p,referenceChannel:1},sampleRate)];this.speed=d.p.speed;this.fineCents=d.p.fineCents;this.gender=d.p.gender;return;}
    this.history=[new Float64Array(d.history),new Float64Array(d.history)];this.accum=[new Float64Array(d.output),new Float64Array(d.output)];this.weights=new Float64Array(d.output);
    this.window=new Float64Array(2049);for(let i=0;i<this.window.length;i++)this.window[i]=.5+.5*Math.cos(Math.PI*(i/1024-1));
    this.detector=new PitchDetector(sampleRate,d.p.minFrequency);this.output=new Float64Array(2);this.speed=-1;this.setControls(d.p.speed,d.p.fineCents,d.p.gender);this.reset();
  }
  setControls(speed=this.speed,fineCents=this.fineCents,gender=this.gender){if(!finite(speed,0,1)||!finite(fineCents,-100,100)||!finite(gender,-100,100))throw new RangeError('Invalid Pitcher control');
    if(this.midiVoices){if(speed!==this.speed||fineCents!==this.fineCents||gender!==this.gender)for(const voice of this.midiVoices)voice.setControls(speed,fineCents,gender);this.speed=speed;this.fineCents=fineCents;this.gender=gender;return;}
    if(this.lanes){for(const k of this.lanes)k.setControls(speed,fineCents,gender);this.speed=speed;this.fineCents=fineCents;this.gender=gender;return;}
    if(speed!==this.speed){const a=1-speed;this.alpha=a<.01?1:Math.min(1,8.819999777188059/(this.sampleRate*(a*a*a*3+.001)));this.speed=speed;}
    this.fineCents=fineCents;
    if(gender!==this.gender){this.gender=gender;this.genderRatio=2**(gender/100);}
  }
  reset(){if(this.midiVoices){for(const voice of this.midiVoices){voice.midiNote=-1;voice.reset();}this.midiGains.fill(0);this.midiNotes.fill(-1);this.output.fill(0);return;}if(this.lanes){for(const k of this.lanes)k.reset();this.output.fill(0);return;}for(const b of this.history)b.fill(0);for(const b of this.accum)b.fill(0);this.weights.fill(0);this.output.fill(0);this.detector.reset();
    this.time=0;this.target=0;this.shift=0;this.wet=0;this.period=this.sampleRate/220;this.nextCenter=NaN;this.lastMark=NaN;}
  read(channel,time){if(time<0||time>this.time||time<this.time-this.history[0].length+2)return 0;
    const n=this.history[0].length,lo=Math.floor(time),f=time-lo,p=lo%n,b=this.history[channel];return b[p]*(1-f)+b[(p+1)%n]*f;}
  grain(center,period){const e=this.effect,desired=center-this.latencySamples;
    let mark=Number.isFinite(this.lastMark)?this.lastMark+Math.round((desired-this.lastMark)/period)*period:desired;
    let best=-Infinity,index=Math.round(mark);const radius=Math.max(2,Math.floor(period*.25));
    for(let j=Math.round(mark)-radius;j<=Math.round(mark)+radius;j++){const x=this.read(e.referenceChannel,j);if(x>best){best=x;index=j;}}
    mark=index;this.lastMark=mark;const n=this.weights.length,first=Math.max(this.time,Math.ceil(center-period)),last=Math.floor(center+period);
    // Native Formant-off changes the spectral envelope with pitch; Gender is
    // dormant there. Formant-on uses an independent resampled-grain envelope.
    const readRatio=e.formantMode==='preserve'?this.genderRatio:2**(this.shift/12);
    for(let t=first;t<=last;t++){const offset=t-center,a=(offset/period+1)*1024,lo=Math.max(0,Math.min(2047,Math.floor(a))),frac=a-lo;
      const w=this.window[lo]*(1-frac)+this.window[lo+1]*frac,pos=t%n;
      this.weights[pos]+=w;this.accum[0][pos]+=this.read(0,mark+offset*readRatio)*w;this.accum[1][pos]+=this.read(1,mark+offset*readRatio)*w;}
  }
  setMidiVoice(index,note){
    if(this.midiVoices)this.midiNotes[index]=finite(note,0,127)?note:-1;
  }
  processHarmony(left,right){
    const updated=this.detector.process(this.effect.referenceChannel?right:left);
    const fade=this.midiFade;
    let sumLeft=0,sumRight=0,wet=0;
    for(let i=0;i<4;i++){
      const voice=this.midiVoices[i],note=this.midiNotes[i],enabled=note>=0&&this.detector.voiced;
      const gain=this.midiGains[i];
      const nextGain=this.midiGains[i]=enabled?Math.min(1,gain+fade):Math.max(0,gain-fade);
      const changed=note>=0&&voice.midiNote!==note;
      if(note>=0||nextGain===0)voice.midiNote=note;
      const sample=voice.process(left,right,updated||changed);
      const pan=this.effect.voicePans[i]*this.effect.stereoSpread;
      sumLeft+=sample[0]*nextGain*Math.min(1,1-pan);
      sumRight+=sample[1]*nextGain*Math.min(1,1+pan);
      wet=Math.max(wet,nextGain);
    }
    const source=this.midiVoices[0],dryTime=source.time-1-this.latencySamples;
    this.output[0]=sumLeft+source.read(0,dryTime)*(1-wet);
    this.output[1]=sumRight+source.read(1,dryTime)*(1-wet);
    return this.output;
  }
  process(left,right=left,detectorUpdated){if(!Number.isFinite(left)||!Number.isFinite(right))throw new RangeError('Nonfinite Pitcher input');
    if(this.midiVoices)return this.processHarmony(left,right);
    if(this.lanes){this.output[0]=this.lanes[0].process(left,left)[0];this.output[1]=this.lanes[1].process(right,right)[1];return this.output;}
    const time=this.time,n=this.history[0].length,pos=time%n;this.history[0][pos]=left;this.history[1][pos]=right;
    if((detectorUpdated??this.detector.process(this.effect.referenceChannel?right:left))&&this.detector.voiced){
      const frequency=this.detector.frequency;this.period=Math.min(this.maxPeriod,Math.max(this.sampleRate/1200,this.sampleRate/frequency));
      this.target=this.midiNote===undefined?nearestPitchNote(frequency,this.effect.noteMask):
        this.midiNote<0?0:Math.max(-36,Math.min(36,this.midiNote-(69+12*Math.log2(frequency/440))));
    }
    const voiced=this.detector.voiced&&this.midiNote!==-1;
    this.shift+=this.alpha*((voiced?this.target+this.fineCents/100:0)-this.shift);
    const active=voiced&&(Math.abs(this.shift)>.0001||this.effect.formantMode==='preserve'&&this.gender!==0);
    this.wet+=Math.max(-1/(this.sampleRate*.008),Math.min(1/(this.sampleRate*.008),(active?1:0)-this.wet));
    if(this.wet>0){if(!Number.isFinite(this.nextCenter))this.nextCenter=time+this.period;
      if(this.nextCenter-this.period<=time){this.grain(this.nextCenter,this.period);this.nextCenter+=this.period/2**(this.shift/12);}
    }else{this.nextCenter=NaN;this.lastMark=NaN;}
    const at=time%this.weights.length,weight=this.weights[at];
    for(let ch=0;ch<2;ch++){const dry=this.read(ch,time-this.latencySamples),wet=weight>1e-10?this.accum[ch][at]/weight:dry;
      this.output[ch]=dry+(wet-dry)*this.wet;this.accum[ch][at]=0;}
    this.weights[at]=0;this.time++;return this.output;
  }
}
