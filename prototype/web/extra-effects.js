// Independent replacements, not implementations of proprietary plugin DSP.
// Pure kernels also work in an OfflineAudioContext or a future desktop host.
import {ReverbKernel,lagrangeRing} from './reverb-dsp.js';
const bound=(v,a,b,d)=>Number.isFinite(Number(v))?Math.max(a,Math.min(b,Number(v))):d;
export const EXTRA_FX_CONTROLS={
  harmorChorus:{chorusOrder:['Voices per side',1,2,1],chorusDelay:['Delay',0,1,.001],chorusRate:['Rate',0,1,.001],
    chorusDepth:['Depth',0,1,.001],chorusPhase:['Phase',0,1,.001],chorusSpread:['Spread',0,1,.001],chorusMix:['Mix',-1,1,.001]},
  bassBoost:{bassFrequency:['Bass frequency · Hz',20,100,1],bassAmount:['Bass amount',0,1,.001]},
  frequencyShifter:{shiftMix:['Internal mix',0,1,.001],shiftPosition:['Frequency',-1,1,.00001],shiftRange:['Range',0,1,1],shiftFeedback:['Feedback',-1.005,1.005,.001]},
  frequencySplitter:{splitLowHz:['Low crossover · Hz',30,16000,1],splitHighHz:['High crossover · Hz',30,16000,1],splitBands:['Bands',2,3,1],splitLowOrder:['Low filter order · ×6 dB',1,16,1],splitHighOrder:['High filter order · ×6 dB',1,16,1],splitLowDb:['Low main · dB (−18 = mute)',-18,18,.1],splitMidDb:['Mid main · dB (−18 = mute)',-18,18,.1],splitHighDb:['High main · dB (−18 = mute)',-18,18,.1]},
  luxeVerb:{luxeInput:['Input wet gain',0,12,.01],luxeDry:['Dry level',0,12,.01],luxeWet:['Wet level',0,12,.01],luxeReverb:['Reverb enabled',0,1,1],
    luxeDecay:['Decay · s',.25,20,.01],luxePredelay:['Predelay · s',0,.5,.001],luxeSize:['Size',.01,1,.01],luxeBrightness:['Brightness',0,1,.01],luxeCharacter:['Character',0,1,.01],luxeDiffusion:['Diffusion',0,1,.01],
    luxeModulation:['Modulation depth',0,1,.01],luxeModRate:['Modulation · Hz',0,1,.001],luxeLowCut:['Input low cut · Hz',20,5000,1],luxeHighCut:['Input high cut · Hz',40,20000,1],
    luxePeakHz:['Output peak · Hz',40,10000,1],luxePeakDb:['Output peak · dB',-18,18,.1],luxePeakQ:['Output peak Q',.25,5,.001],luxeWidth:['Stereo width',0,2,.01],
    luxeFreeze:['Freeze · 0 normal / 1 freeze / 2 sustain',0,2,1],luxeFeedbackEnabled:['Pitch feedback enabled',0,1,1],
    luxeFeedbackPitch:['Feedback pitch · semitones',-12,12,.1],luxeFeedbackDelay:['Feedback delay · s',.001,.5,.001],luxeFeedbackGain:['Feedback gain',0,1,.001],
    luxeFeedbackHighCut:['Feedback high cut · Hz',20,5000,1],luxeFeedbackLowCut:['Feedback low cut · Hz',20,5000,1],luxeFeedbackMix:['Feedback source · 0 input / 1 reverb',0,1,.001],
    luxeEnvMode:['Envelope · 0 off / 1 wet / 2 decay',0,2,1],luxeEnvScale:['Envelope scale',-1,1,.001],luxeEnvThresholdDb:['Envelope threshold · dB',-60,0,.1],
    luxeEnvAttack:['Envelope attack · s',.05,1,.001],luxeEnvRelease:['Envelope decay · s',.05,1,.001],luxeEnvOffset:['Envelope offset',-.5,.5,.01],
    luxeEnvSidechain:['Envelope external sidechain (not connected)',0,1,1],luxeEnvLowCut:['Envelope low cut · Hz',20,2000,1],luxeEnvSmoothing:['Envelope smoothing · s',.001,.1,.001],
    luxePredelaySync:['Predelay tempo sync',0,1,1],luxePredelayBeats:['Predelay · beats',0,16,.001],luxeFeedbackSync:['Feedback tempo sync',0,1,1],luxeFeedbackBeats:['Feedback delay · beats',0,16,.001]},
};
EXTRA_FX_CONTROLS.luxeVerb.luxeHighQuality=['HQ interpolation',0,1,1];
const DEFAULTS={shiftMix:1,shiftPosition:0,shiftRange:0,shiftFeedback:0,bassFrequency:60,bassAmount:.75,splitLowHz:200,splitHighHz:3000,splitBands:3,splitLowOrder:4,splitHighOrder:4,splitLowDb:0,splitMidDb:0,splitHighDb:0,
  chorusOrder:2,chorusDelay:.3,chorusRate:.5,chorusDepth:.5,chorusPhase:.5,chorusSpread:.5,chorusMix:0,
  luxeInput:1,luxeDry:1,luxeWet:.3,luxeReverb:1,luxeDecay:2,luxePredelay:0,luxeSize:.5,luxeBrightness:.65,luxeCharacter:.3,luxeDiffusion:.75,luxeModulation:.1,luxeModRate:.47,
  luxeLowCut:20,luxeHighCut:12991,luxePeakHz:3000,luxePeakDb:0,luxePeakQ:.884,luxeWidth:1.25,
  luxeFreeze:0,luxeFeedbackEnabled:0,luxeFeedbackPitch:0,luxeFeedbackDelay:.1,luxeFeedbackGain:0,luxeFeedbackHighCut:5000,luxeFeedbackLowCut:20,luxeFeedbackMix:1,
  luxeEnvMode:0,luxeEnvScale:0,luxeEnvThresholdDb:-40,luxeEnvAttack:.05,luxeEnvRelease:.4,luxeEnvOffset:0,luxeEnvSidechain:0,luxeEnvLowCut:20,luxeEnvSmoothing:.001,
  luxeHighQuality:0,luxePredelaySync:0,luxePredelayBeats:4,luxeFeedbackSync:0,luxeFeedbackBeats:4};
for(const band of ['Low','Mid','High']){
  EXTRA_FX_CONTROLS.frequencySplitter[`split${band}Mute`]=[`${band} main mute`,0,1,1];DEFAULTS[`split${band}Mute`]=0;
}
export function normalizeExtraEffect(effect){
  const result={...effect};
  for(const [key,[,min,max,step]] of Object.entries(EXTRA_FX_CONTROLS[effect.type]||{})){
    result[key]=bound(effect[key],min,max,DEFAULTS[key]);if(step===1&&['shiftRange','chorusOrder','splitBands','splitLowOrder','splitHighOrder','luxeReverb','luxeFreeze','luxeFeedbackEnabled','luxeEnvMode','luxeEnvSidechain','luxePredelaySync','luxeFeedbackSync','luxeHighQuality'].includes(key))result[key]=Math.round(result[key]);
  }
  return result;
}
export const HARMOR_CHORUS_MAX_DELAY=.18;
const chorusRingSize=rate=>Math.ceil(HARMOR_CHORUS_MAX_DELAY*rate)+3;
export function extraEffectMemoryBytes(effect,sr){
  if(effect.type==='harmorChorus')return chorusRingSize(sr)*8+512;
  if(effect.type==='frequencyShifter')return 1024;
  if(effect.type!=='luxeVerb')return effect.type==='frequencySplitter'?4096:effect.type==='bassBoost'?256:0;
  const inputSamples=Math.ceil(sr*2)+Math.ceil(sr*.13)+Math.ceil(sr*.0037)+Math.ceil(sr*.0113)+6;
  return (2*inputSamples+8*(Math.ceil(sr*.15)+4)+2*(Math.ceil(sr*2.15)+4))*4+4096;
}
// Four fractional-delay taps for the supported one- and two-voice Harmor
// profiles. The folded phase and taper come from the observed control laws.
const referenceRate=44100;
const chorusRates=[.967,1.039,1.021,.1013];
const chorusAmplitude=x=>1-Math.expm1(Math.log(5)*x)/4;
const blend=(a,b,t)=>a+(b-a)*t;
export class HarmorChorusKernel{
  constructor(effect,sampleRate){
    this.sampleRate=sampleRate;
    this.ring=Array.from({length:2},()=>new Float32Array(chorusRingSize(sampleRate)));
    this.taps=Array.from({length:4},()=>({channel:0,phase:0,initial:0,step:0,base:0,center:0,left:0,right:0}));
    this.output=new Float64Array(2);
    this.setParams(effect);this.reset();
  }
  setParams(effect){
    const p=normalizeExtraEffect(effect),order=p.chorusOrder,sr=this.sampleRate,scale=sr/referenceRate;
    const delay=Math.expm1(Math.log(11)*p.chorusDelay)*109.25;
    const depth=Math.expm1(Math.log(11)*p.chorusDepth)*441;
    const phase=Math.expm1(Math.log(1001)*p.chorusPhase)/1000;
    const speed=250/(50000+75000*Math.expm1(Math.log(101)*(1-p.chorusRate)));
    const mix=Math.abs(p.chorusMix);
    const gainSum=2*order+p.chorusSpread*(order+1);
    const wet=Math.sign(p.chorusMix)*chorusAmplitude(1-mix)*
      (1-Math.expm1(Math.log(1001)*(1-1/gainSum))/1000);
    const resetPhase=this.lastPhase!==p.chorusPhase||this.count!==order*2;
    this.lastPhase=p.chorusPhase;this.count=order*2;this.dry=chorusAmplitude(mix);
    for(let i=0;i<this.count;i++){
      const tap=this.taps[i],channel=i<order?0:1,voice=channel?this.count-i-1:i;
      const weight=1-voice/order,variation=blend(1,chorusRates[i]**2,p.chorusSpread);
      const nominal=delay*weight+10;
      const cross=p.chorusSpread*weight;
      tap.channel=channel;tap.initial=channel*.5+phase*weight*.5;
      tap.step=speed/scale*blend(1/(delay+10),variation/nominal,p.chorusSpread);
      tap.base=nominal*scale;
      tap.center=tap.base+Math.max(8,depth*scale*blend(1,weight*variation,p.chorusSpread));
      tap.left=wet*(channel?cross:1);tap.right=wet*(channel?1:cross);
      if(resetPhase)tap.phase=tap.initial;
    }
  }
  reset(){
    for(const channel of this.ring)channel.fill(0);
    for(const tap of this.taps)tap.phase=tap.initial;
    this.position=0;this.output.fill(0);
  }
  advance(frames){
    for(let i=0;i<this.count;i++){
      const tap=this.taps[i],next=tap.phase+frames*tap.step;
      tap.phase=next-Math.floor(next);
    }
  }
  process(left,right=left){
    const at=this.position,n=this.ring[0].length;
    this.ring[0][at]=left;this.ring[1][at]=right;
    let l=this.dry*left,r=this.dry*right;
    for(let i=0;i<this.count;i++){
      const tap=this.taps[i],phase=tap.phase,folded=Math.min(phase,1-phase)*2-.5;
      const distance=tap.center+4*tap.base*folded*(1-Math.abs(folded));
      const delay=Math.round(distance),f=distance-delay,ring=this.ring[tap.channel];
      let a=at-delay;if(a<0)a+=n;
      const b=a===0?n-1:a-1,sample=ring[a]+(ring[b]-ring[a])*f;
      l+=sample*tap.left;r+=sample*tap.right;
      const next=phase+tap.step;tap.phase=next>=1?next-1:next;
    }
    this.position=at+1===n?0:at+1;
    this.output[0]=l;this.output[1]=r;return this.output;
  }
}
export function luxeDelaySeconds(effect,bpm=120,feedback=false){
  const p=normalizeExtraEffect(effect),tempo=bound(bpm,10,999,120);
  return Math.min(2,(feedback?p.luxeFeedbackSync:p.luxePredelaySync)?
    (feedback?p.luxeFeedbackBeats:p.luxePredelayBeats)*60/tempo:(feedback?p.luxeFeedbackDelay:p.luxePredelay));
}
export function luxeTailSeconds(effect,bpm=120){
  const p=normalizeExtraEffect(effect);if(p.luxeFreeze)return 30;
  const feedback=p.luxeFeedbackEnabled&&p.luxeFeedbackGain>0?Math.min(.98,p.luxeFeedbackGain):0;
  const echoes=feedback>0?luxeDelaySeconds(p,bpm,true)*Math.log(1e-5)/Math.log(feedback):0;
  return Math.min(30,luxeDelaySeconds(p,bpm)+p.luxeDecay+echoes+.3);
}

// Independent two-head fractional delay: continuous pitch ratio with a raised
// cosine crossfade. Original native pitch, filtering and loop topology differ.
class LuxeFeedback{
  constructor(rate){this.rate=rate;this.size=Math.ceil(rate*2.15)+4;this.buffers=[new Float32Array(this.size),new Float32Array(this.size)];this.out=new Float64Array(2);this.low=new Float64Array(2);this.high=new Float64Array(2);this.reset();}
  reset(){this.buffers.forEach(b=>b.fill(0));this.low.fill(0);this.high.fill(0);this.out.fill(0);this.index=0;this.phase=0;}
  setParams(p,seconds){
    this.delay=Math.max(1,seconds*this.rate);this.pitch=p.luxeFeedbackPitch;this.window=this.rate*.08;
    this.step=(1-2**(this.pitch/12))/this.window;this.lowPole=Math.exp(-2*Math.PI*Math.min(p.luxeFeedbackLowCut,this.rate*.45)/this.rate);
    this.highPole=Math.exp(-2*Math.PI*Math.min(p.luxeFeedbackHighCut,this.rate*.45)/this.rate);
  }
  read(channel,distance){
    let pos=this.index-Math.min(this.size-2,Math.max(1,distance))+this.size;
    if(pos>=this.size)pos-=this.size;
    const i=Math.floor(pos),f=pos-i,b=this.buffers[channel];return this.highQuality&&distance>=2?lagrangeRing(b,i,f):b[i]*(1-f)+b[i+1===this.size?0:i+1]*f;
  }
  process(){
    let phase2=this.phase+.5;if(phase2>=1)phase2-=1;
    const weight=this.pitch===0?0:.5-.5*Math.cos(this.phase*2*Math.PI);
    for(let ch=0;ch<2;ch++){
      let x=this.pitch===0?this.read(ch,this.delay):this.read(ch,this.delay+this.phase*this.window)*weight+this.read(ch,this.delay+phase2*this.window)*(1-weight);
      this.low[ch]=(1-this.lowPole)*x+this.lowPole*this.low[ch];x-=this.low[ch];
      this.high[ch]=(1-this.highPole)*x+this.highPole*this.high[ch];this.out[ch]=this.high[ch];
    }
    this.phase=this.phase+this.step+1;
    // Pitch is bounded to +/-12 semitones and rate>=8k, so the sum stays in
    // [0,3). Keep the same additions before wrapping to retain exact PCM.
    if(this.phase>=2)this.phase-=2;else if(this.phase>=1)this.phase-=1;
    return this.out;
  }
  write(left,right){this.buffers[0][this.index]=Math.max(-32,Math.min(32,left));this.buffers[1][this.index]=Math.max(-32,Math.min(32,right));if(++this.index===this.size)this.index=0;}
}
// Transposed direct-form II with cookbook coefficients. No plugin coefficient
// tables or native DSP are used. States survive parameter edits and clear on seek.
class Biquad{
  constructor(){this.z=new Float64Array(4);this.b=[1,0,0];this.a=[0,0];}
  set(type,hz,q,db,sr){
    const w=2*Math.PI*Math.min(sr*.45,Math.max(1,hz))/sr,c=Math.cos(w),s=Math.sin(w),alpha=s/(2*Math.max(.025,q)),A=10**(db/40);
    let b0,b1,b2,a0,a1,a2;
    if(type==='lowpass'){b0=(1-c)/2;b1=1-c;b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;}
    else if(type==='highpass'){b0=(1+c)/2;b1=-1-c;b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;}
    else{b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a1=-2*c;a2=1-alpha/A;}
    this.b=[b0/a0,b1/a0,b2/a0];this.a=[a1/a0,a2/a0];
  }
  at(x,ch){const i=ch*2,y=this.b[0]*x+this.z[i];this.z[i]=this.b[1]*x-this.a[0]*y+this.z[i+1];this.z[i+1]=this.b[2]*x-this.a[1]*y;return y;}
  reset(){this.z.fill(0);}
}
class LowCascade{
  constructor(){this.filters=Array.from({length:8},()=>new Biquad());this.first=new Biquad();}
  set(hz,order,sr){
    this.order=order;this.count=Math.floor(order/2);
    // Public Butterworth poles; complementary residual bands preserve a flat
    // unity sum. This is not a reconstruction of native crossover phase.
    for(let i=0;i<this.count;i++)this.filters[i].set('lowpass',hz,1/(2*Math.sin(Math.PI*(2*i+1)/(2*order))),0,sr);
    if(order%2){const k=Math.tan(Math.PI*Math.min(hz,sr*.45)/sr);this.first.b=[k/(1+k),k/(1+k),0];this.first.a=[(k-1)/(k+1),0];}
  }
  at(x,ch){for(let i=0;i<this.count;i++)x=this.filters[i].at(x,ch);return this.order%2?this.first.at(x,ch):x;}
  reset(){this.filters.forEach(f=>f.reset());this.first.reset();}
}
// Staggered first-order all-pass sections approximate an analytic pair.
// The lower-frequency branch lags the other by a quarter turn in the passband.
export function frequencyShiftHz(position,range){
  return position===0?0:Math.sign(position)*.1*Math.exp(Math.abs(position)*Math.log(range===1?2000:200000));
}
export class FrequencyShiftKernel{
  constructor(effect,sampleRate){
    this.sr=sampleRate;
    this.a=new Float64Array(28);
    this.state=new Float64Array(56);
    for(let i=0;i<28;i++){
      const tangent=2**(i-18);
      this.a[i]=(tangent-1)/(tangent+1);
    }
    this.out=new Float64Array(2);
    this.loop=new Float64Array(2);
    this.hp=new Biquad();
    this.lp=new Biquad();
    this.hp.set('highpass',20,.5,0,sampleRate);
    this.lp.set('lowpass',Math.min(sampleRate*.47,20000),.5,0,sampleRate);
    this.smooth=-Math.expm1(-200/sampleRate);
    this.glide=-Math.expm1(-10/sampleRate);
    this.setParams(effect);this.reset();
  }
  setParams(effect){
    this.p=normalizeExtraEffect(effect);
    if(this.position!==undefined)this.updateRate();
  }
  reset(){
    this.state.fill(0);this.out.fill(0);this.loop.fill(0);
    this.hp.reset();this.lp.reset();this.phase=0;
    this.mix=this.p.shiftMix;this.feedback=this.p.shiftFeedback;this.position=this.p.shiftPosition;
    this.updateRate();
  }
  updateRate(){
    const pos=this.position;
    this.hz=frequencyShiftHz(pos,this.p.shiftRange);
    this.step=2*Math.PI*this.hz/this.sr;
  }
  process(l,r){
    const p=this.p;
    this.mix+=this.smooth*(p.shiftMix-this.mix);
    this.feedback+=this.smooth*(p.shiftFeedback-this.feedback);
    if(this.position!==p.shiftPosition){
      const diff=p.shiftPosition-this.position;
      this.position=Math.abs(diff)<.0002?p.shiftPosition:this.position+diff*this.glide;
      this.updateRate();
    }
    const cos=Math.cos(this.phase),sin=Math.sin(this.phase);
    this.phase+=this.step;
    if(Math.abs(this.phase)>2*Math.PI)this.phase%=2*Math.PI;
    const wet=Math.min(1,this.mix*2),dry=Math.min(1,2-2*this.mix);
    for(let c=0;c<2;c++){
      const input=c?r:l,base=c*28;
      const x=input+Math.tanh(this.feedback*this.loop[c]);
      let q=this.lp.at(this.hp.at(x,c),c),real=q;
      for(let j=0;j<28;j+=2){
        const index=base+j,a=this.a[j],b=this.a[j+1];
        const nextQ=a*q+this.state[index],nextR=b*real+this.state[index+1];
        this.state[index]=q-a*nextQ;this.state[index+1]=real-b*nextR;
        q=nextQ;real=nextR;
      }
      const shifted=real*cos-q*sin;
      this.loop[c]=shifted;
      this.out[c]=input*dry+shifted*wet;
    }
    return this.out;
  }
}

export class ExtraEffectKernel{
  constructor(effect,sampleRate=48000){
    if(effect.type==='frequencyShifter')return new FrequencyShiftKernel(effect,sampleRate);
    this.sr=sampleRate;this.type=effect.type;this.out=new Float64Array(2);this.low=new Biquad();this.high=new Biquad();this.peak=new Biquad();
    if(this.type==='frequencySplitter'){this.low=new LowCascade();this.high=new LowCascade();}
    if(this.type==='luxeVerb'){
      this.reverb=new ReverbKernel({},sampleRate,true);
      this.feedback=new LuxeFeedback(sampleRate);this.bpm=120;this.envHighPass=new Biquad();this.envelope=0;this.smoothedEnvelope=0;this.frame=0;
    }
    this.setParams(effect);
  }
  setParams(effect){
    const p=this.p=normalizeExtraEffect(effect);
    if(this.type==='bassBoost'){this.low.set('lowpass',p.bassFrequency,Math.SQRT1_2,0,this.sr);this.boost=(11**p.bassAmount-1)/10;}
    else if(this.type==='frequencySplitter'){
      this.low.set(p.splitLowHz,p.splitLowOrder,this.sr);this.high.set(Math.max(p.splitLowHz,p.splitHighHz),p.splitHighOrder,this.sr);
      this.levels=[p.splitLowDb,p.splitMidDb,p.splitHighDb].map((db,i)=>db<=-18||p[`split${['Low','Mid','High'][i]}Mute`]>=.5?0:10**(db/20));
    }else{
      this.setLuxeReverb(p.luxeDecay);
      this.feedback.setParams(p,luxeDelaySeconds(p,this.bpm,true));
      this.envAttack=Math.exp(-2.2/(this.sr*p.luxeEnvAttack));this.envRelease=Math.exp(-2.2/(this.sr*p.luxeEnvRelease));
      this.envSmooth=Math.exp(-1/(this.sr*p.luxeEnvSmoothing));
      this.envHighPass.set('highpass',p.luxeEnvLowCut,.75,0,this.sr);
      this.envThreshold=10**(p.luxeEnvThresholdDb/20);
      this.peak.set('peaking',p.luxePeakHz,p.luxePeakQ,p.luxePeakDb,this.sr);
    }
  }
  setLuxeReverb(decay){
      const p=this.p;
      this.reverb.setParams({dry:0,wetLevel:1,early:.15*p.luxeCharacter,decay,predelay:luxeDelaySeconds(p,this.bpm),size:p.luxeSize,
        diffusion:p.luxeDiffusion,damping:500+19500*p.luxeBrightness,lowCut:p.luxeLowCut,highCut:p.luxeHighCut,bassMultiplier:1,
        modulation:p.luxeModulation,modSpeed:Math.cbrt(Math.max(0,(p.luxeModRate-.1)/9.9)),highQuality:p.luxeHighQuality>=.5});
      this.feedback.highQuality=p.luxeHighQuality>=.5;
      this.reverb.targetStepSin=Math.sin(2*Math.PI*p.luxeModRate/this.sr);this.reverb.targetStepCos=Math.cos(2*Math.PI*p.luxeModRate/this.sr);
      if(p.luxeFreeze){this.reverb.targetFeedbackHigh.fill(1);this.reverb.targetFeedbackLow.fill(1);this.reverb.dampPole=0;this.reverb.bassPole=0;}
  }
  setTempo(bpm){const tempo=bound(bpm,10,999,120);if(tempo===this.bpm||this.type!=='luxeVerb')return;this.bpm=tempo;this.setLuxeReverb(this.p.luxeDecay);this.feedback.setParams(this.p,luxeDelaySeconds(this.p,this.bpm,true));}
  reset(){this.low.reset();this.high.reset();this.peak.reset();this.reverb?.reset();this.feedback?.reset();this.envHighPass?.reset();this.envelope=0;this.smoothedEnvelope=0;this.frame=0;this.out.fill(0);}
  process(left,right){
    const p=this.p,o=this.out;
    if(this.type==='bassBoost'){o[0]=left+this.boost*this.low.at(left,0);o[1]=right+this.boost*this.low.at(right,1);}
    else if(this.type==='frequencySplitter'){
      for(let ch=0;ch<2;ch++){
        const x=ch?right:left,lo=this.low.at(x,ch),rest=x-lo;
        if(p.splitBands===2)o[ch]=lo*this.levels[0]+rest*this.levels[2];
        else{const mid=this.high.at(rest,ch);o[ch]=lo*this.levels[0]+mid*this.levels[1]+(rest-mid)*this.levels[2];}
      }
    }else{
      let envelopeGain=1;
      if(p.luxeEnvMode&&!p.luxeEnvSidechain&&(p.luxeEnvScale!==0||p.luxeEnvOffset!==0)){
        const level=Math.abs(this.envHighPass.at((left+right)*.5*p.luxeInput,0));
        this.envelope=level>this.envelope
          ?level+(this.envelope-level)*this.envAttack
          :this.envelope*this.envRelease;
        this.smoothedEnvelope=this.envelope+(this.smoothedEnvelope-this.envelope)*this.envSmooth;
        const normalized=Math.max(0,Math.min(1,(this.smoothedEnvelope-this.envThreshold)/Math.max(1e-6,1-this.envThreshold)));
        envelopeGain=Math.max(0,Math.min(2,1+p.luxeEnvScale*normalized+p.luxeEnvOffset));
        if(p.luxeEnvMode===2&&(this.frame&63)===0){
          this.reverb.setDecay(Math.max(.25,Math.min(20,p.luxeDecay*envelopeGain)));
          if(p.luxeFreeze){this.reverb.targetFeedbackHigh.fill(1);this.reverb.targetFeedbackLow.fill(1);}
        }
      }
      const active=p.luxeFeedbackEnabled&&p.luxeFeedbackGain>0,fb=active?this.feedback.process():null,gain=active?Math.min(.98,p.luxeFeedbackGain):0;
      const feedL=p.luxeFreeze===1?0:left*p.luxeInput+(fb?fb[0]*gain:0),feedR=p.luxeFreeze===1?0:right*p.luxeInput+(fb?fb[1]*gain:0);
      const wet=this.reverb.process(feedL,feedR),mid=(wet[0]+wet[1])*.5,side=(wet[0]-wet[1])*.5*p.luxeWidth;
      if(active)this.feedback.write(wet[0]*p.luxeFeedbackMix+feedL*(1-p.luxeFeedbackMix),wet[1]*p.luxeFeedbackMix+feedR*(1-p.luxeFeedbackMix));
      const wetGain=p.luxeWet*p.luxeReverb*(p.luxeEnvMode===1?envelopeGain:1);
      o[0]=left*p.luxeDry+this.peak.at(mid+side,0)*wetGain;
      o[1]=right*p.luxeDry+this.peak.at(mid-side,1)*wetGain;this.frame++;
    }
    return o;
  }
}
