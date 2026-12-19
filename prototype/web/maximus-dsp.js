// Independent multiband dynamics model. No Image-Line executable code is used.
// Imported 12 and 24 dB IIR profiles use cascaded LP/HP pairs. The fallback
// complementary residual crossover reconstructs flat audio exactly.
import {OversampledStereo,LinearPhaseSplit,oversamplingLatencySamples,linearPhaseLatencySamples} from './maximus-quality.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const number=(x,f)=>Number.isFinite(Number(x))?Number(x):f;
const dbGain=x=>x<=-120?0:10**(x/20);
const identity=[{x:0,y:0,tension:0},{x:1,y:1,tension:0}];
// Flush only IEEE-754 double subnormals; all normal-valued audio is retained.
const normal=v=>Math.abs(v)<2.2250738585072014e-308?0:v;

export function normalizeMaximusCurve(raw){
  if(!Array.isArray(raw)||raw.length<2||raw.length>2048)return identity.map(p=>({...p}));
  let previous=-1;
  const points=[];
  for(const p of raw){
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<previous||p.x<0||p.x>32||p.y<0||p.y>32)
      return identity.map(p=>({...p}));
    previous=p.x;points.push({x:p.x,y:p.y,tension:clamp(number(p.tension,0),-1,1),
      mode:p.mode==='hold'?'hold':p.mode==='curve'?'curve':'linear'});
  }
  return points;
}

export function maximusCurveAt(points,x){
  x=Math.max(0,number(x,0));
  if(x<=points[0].x)return points[0].y;
  let lo=0,hi=points.length-1;
  if(x>=points[hi].x){
    const a=points[hi-1],b=points[hi],slope=(b.y-a.y)/Math.max(1e-12,b.x-a.x);
    return Math.max(0,b.y+Math.max(0,slope)*(x-b.x));
  }
  while(hi-lo>1){const m=(lo+hi)>>1;if(points[m].x>x)hi=m;else lo=m;}
  const a=points[lo],b=points[hi],span=b.x-a.x;
  if(span<=0)return b.y;
  let t=clamp((x-a.x)/span,0,1);
  if(b.mode==='hold')return a.y;
  if(b.mode==='curve'&&Math.abs(b.tension)>1e-6){const k=b.tension*5;t=Math.expm1(k*t)/Math.expm1(k);}
  return Math.max(0,a.y+(b.y-a.y)*t);
}

export function maximusTransferAt(band,amplitude){
  if(band.curveSpace!=='fl-log3')return maximusCurveAt(band.curve,amplitude);
  const x=Math.log1p(2*Math.max(0,number(amplitude,0)))/(2*Math.log(3));
  return Math.expm1(clamp(maximusCurveAt(band.curve,x),0,2)*2*Math.log(3))*.5*band.curveScale;
}

function normalizeBand(raw={},name='master'){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))raw={};
  const mode=['on','compOff','muted','off'].includes(raw.mode)?raw.mode:'on';
  return {...raw,name,enabled:raw.enabled!==false,muted:raw.muted===true,mode,
    compressionEnabled:raw.compressionEnabled!==false&&mode==='on',
    preGainDb:clamp(number(raw.preGainDb,0),-120,36),postGainDb:clamp(number(raw.postGainDb,0),-120,36),
    attackMs:clamp(number(raw.attackMs,2),0,2000),releaseMs:clamp(number(raw.releaseMs,100),0,10000),
    attackDefault:raw.attackDefault===true,releaseDefault:raw.releaseDefault===true,
    attackOrder:clamp(Math.round(number(raw.attackOrder,1)),1,8),releaseOrder:clamp(Math.round(number(raw.releaseOrder,1)),1,8),
    release2Ms:clamp(number(raw.release2Ms,0),0,10000),sustainMs:clamp(number(raw.sustainMs,0),0,1000),
    detectorMode:raw.detectorMode==='rms'?'rms':'peak',
    saturation:clamp(number(raw.saturation,0),-1,1),saturationCeiling:clamp(number(raw.saturationCeiling,1),.001,16),
    stereoLink:clamp(number(raw.stereoLink,1),0,1),stereoSeparation:clamp(number(raw.stereoSeparation,0),-1,1),
    curveSpace:raw.curveSpace==='fl-log3'?'fl-log3':'amplitude',curveScale:clamp(number(raw.curveScale,1),.5,1),
    curve:normalizeMaximusCurve(raw.curve)};
}

export function normalizeMaximus(raw={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))raw={};
  const low=clamp(number(raw.crossoverLowHz,200),20,10000);
  const high=clamp(number(raw.crossoverHighHz,3000),low+10,22000);
  return {...raw,type:'maximus',enabled:raw.enabled!==false,wet:clamp(number(raw.wet,1),0,1),
    crossoverLowSlopeDb:number(raw.crossoverLowSlopeDb,raw.sourceCrossoverLowSlope===1?24:12)===24?24:12,
    crossoverHighSlopeDb:number(raw.crossoverHighSlopeDb,raw.sourceCrossoverHighSlope===1?24:12)===24?24:12,
    linearPhase:raw.linearPhase===true||(raw.linearPhase==null&&raw.sourceLinearPhase===true),
    oversampling:[1,2,4,8].includes(raw.oversampling)?raw.oversampling:raw.sourceOversamplingIndex>=0&&raw.sourceOversamplingIndex<=3?2**raw.sourceOversamplingIndex:1,
    masterMidMode:raw.masterMidMode===true,
    crossoverLowHz:low,crossoverHighHz:high,lookaheadMs:clamp(number(raw.lookaheadMs,0),0,100),
    masterLookaheadMs:clamp(number(raw.masterLookaheadMs,0),0,100),
    lowCutHz:clamp(number(raw.lowCutHz,0),0,500),bandMix:clamp(number(raw.bandMix,1),0,1),
    bands:['low','mid','high'].map((name,i)=>normalizeBand(Array.isArray(raw.bands)?raw.bands[i]:null,name)),
    master:normalizeBand(raw.master,'master'),
    approximate:true,implementation:'independent-complementary-multiband-dynamics',
    fidelity:raw.fidelity||'partial-state-curves-and-controls-independent-detector-crossover'};
}

export function maximusOversampling(raw,rate=48000){
  let factor=normalizeMaximus(raw).oversampling;const r=clamp(number(rate,48000),8000,384000);
  while(factor>1&&r*factor>384000)factor/=2;
  return factor;
}

export function maximusLatencySamples(raw,rate=48000){
  const p=normalizeMaximus(raw),r=clamp(number(rate,48000),8000,384000);
  if(!p.enabled)return 0;
  const factor=maximusOversampling(p,r);
  return Math.round(p.lookaheadMs*r/1000)+Math.round(p.masterLookaheadMs*r/1000)+oversamplingLatencySamples(factor)+(p.linearPhase?linearPhaseLatencySamples(r*factor,factor)/factor:0);
}

export function maximusTailSeconds(raw){
  const p=normalizeMaximus(raw);
  return (p.lookaheadMs+p.masterLookaheadMs)/1000+.04+Math.min(2,16/(2*Math.PI*Math.min(p.crossoverLowHz,p.lowCutHz||Infinity)));
}

// Conservative peak + energy history budget, including retained capacity on a
// live detector-mode change. Enforced by the host before Worklet allocation.
export function maximusMemoryBytes(raw,rate=48000,retainedWindows=null){
  const p=normalizeMaximus(raw),baseRate=clamp(number(rate,48000),8000,384000),factor=maximusOversampling(p,baseRate),r=baseRate*factor;
  const bandDelay=Math.round(p.lookaheadMs*baseRate/1000)*factor,masterDelay=Math.round(p.masterLookaheadMs*baseRate/1000)*factor;
  let bytes=8*(8*(bandDelay+1)+2*(masterDelay+1)+36)+4*32769*4+4096+(factor>1?8000:0)+(p.linearPhase?6400:0);
  for(const [i,b] of [...p.bands,p.master].entries()){
    const window=Math.max(1,(i===3?masterDelay:bandDelay)+1,Math.round(b.sustainMs*r/1000));
    const capacity=Math.max(retainedWindows?.[i]||0,2**Math.ceil(Math.log2(window+1)));
    if(retainedWindows)retainedWindows[i]=capacity;
    bytes+=capacity*40;
  }
  return bytes;
}

class Band {
  constructor(raw,rate,lookahead=0){
    this.rate=rate;this.envelope=[0,0];this.output=[0,0];this.lookahead=lookahead;
    this.peakHead=[0,0];this.peakTail=[0,0];this.frame=0;this.energySum=[0,0];this.energyPosition=0;
    this.gainStages=new Float64Array(16).fill(1);this.releaseStages=new Float64Array(16);
    this.setParams(raw);
  }
  setParams(raw){
    const previous=this.p;
    if(this.sharedDetector&&raw.stereoLink!==1)this.materializeDetector();
    // A previously independent history cannot be shared merely by changing Link.
    this.sharedDetector=raw.stereoLink===1&&(!previous||this.sharedDetector);
    this.p=raw;this.pre=dbGain(raw.preGainDb);this.post=dbGain(raw.postGainDb);
    // Shape constants change with controls, not with the audio sample.
    this.saturationAmount=Math.abs(raw.saturation);this.saturationPower=20-19*Math.log1p(100*this.saturationAmount)/Math.log(101);
    this.saturationInversePower=1/this.saturationPower;
    this.saturationKnee=(1-this.saturationAmount)*raw.saturationCeiling;this.saturationRange=raw.saturationCeiling-this.saturationKnee;
    const attackMs=raw.attackDefault&&raw.name!=='master'?this.lookahead*1000/this.rate:raw.attackMs;
    const releaseMs=raw.releaseDefault?attackMs*.8:raw.releaseMs;
    const coefficient=ms=>ms<=0?0:Math.exp(-1/Math.max(1,ms*this.rate/1000));
    this.attack=coefficient(attackMs*.8/Math.sqrt(raw.attackOrder));
    this.release=coefficient(releaseMs/Math.sqrt(raw.attackOrder));
    this.release2=coefficient(raw.release2Ms/Math.sqrt(raw.releaseOrder));
    const window=Math.max(1,this.lookahead+1,Math.round(raw.sustainMs*this.rate/1000));
    if(window!==this.window||raw.detectorMode!==previous?.detectorMode){
      this.window=window;
      const capacity=2**Math.ceil(Math.log2(window+1));
      if(!this.peakLength||capacity>this.peakLength){
        this.peakLength=capacity;
        this.peakValues=[new Float64Array(capacity),new Float64Array(capacity)];
        this.peakFrames=[new Uint32Array(capacity),new Uint32Array(capacity)];
        this.energyValues=[new Float64Array(capacity),new Float64Array(capacity)];
      }
      this.resetDetector();
    }
    if(previous&&(raw.attackOrder!==previous.attackOrder||raw.releaseOrder!==previous.releaseOrder)){
      // Populate newly selected stages from the current output, avoiding an
      // uninitialized unity-gain jump during a live order edit.
      for(let c=0;c<2;c++){this.gainStages.fill(this.gainStages[c*8+previous.attackOrder-1],c*8,c*8+8);this.releaseStages.fill(this.envelope[c],c*8,c*8+8);}
    }
    if(previous&&(raw.compressionEnabled!==previous.compressionEnabled||raw.enabled!==previous.enabled||raw.muted!==previous.muted))this.reset();
    else if(previous&&previous.release2Ms===0&&raw.release2Ms>0){
      for(let c=0;c<2;c++)this.releaseStages.fill(this.envelope[c],c*8,c*8+8);
    }
    const signature=JSON.stringify([raw.curve,raw.curveSpace,raw.curveScale]);
    if(raw.compressionEnabled&&(!this.curveGains||signature!==this.curveSignature)){
      this.curveSignature=signature;this.curveGains=new Float32Array(32769);
      for(let i=0;i<this.curveGains.length;i++){
        const value=Math.max(1e-9,i/8192);
        this.curveGains[i]=clamp(maximusTransferAt(raw,value)/value,0,64);
      }
    }
  }
  reset(){
    this.envelope[0]=this.envelope[1]=this.output[0]=this.output[1]=0;
    this.gainStages.fill(1);this.releaseStages.fill(0);this.resetDetector();
    this.sharedDetector=this.p.stereoLink===1;
  }
  materializeDetector(){
    this.peakValues[1].set(this.peakValues[0]);this.peakFrames[1].set(this.peakFrames[0]);this.energyValues[1].set(this.energyValues[0]);
    this.peakHead[1]=this.peakHead[0];this.peakTail[1]=this.peakTail[0];this.energySum[1]=this.energySum[0];this.envelope[1]=this.envelope[0];
    this.gainStages.copyWithin(8,0,8);this.releaseStages.copyWithin(8,0,8);
  }
  resetDetector(){
    this.frame=0;this.peakHead[0]=this.peakHead[1]=this.peakTail[0]=this.peakTail[1]=0;
    this.peakValues[0].fill(0);this.peakValues[1].fill(0);this.peakFrames[0].fill(0);this.peakFrames[1].fill(0);
    this.energySum[0]=this.energySum[1]=this.energyPosition=0;this.energyValues[0].fill(0);this.energyValues[1].fill(0);
  }
  detect(left,right){
    if(!this.p.compressionEnabled||!this.p.enabled||this.p.muted)return;
    const l=Math.abs(left*this.pre),r=Math.abs(right*this.pre),maximum=Math.max(l,r),link=this.p.stereoLink;
    const rms=this.p.detectorMode==='rms',linkedEnergy=(l*l+r*r)*.5;
    for(let c=0;c<(this.sharedDetector?1:2);c++){
      let value=(c?r:l)*(1-link)+maximum*link;
      if(rms){
        const energy=(c?r*r:l*l)*(1-link)+linkedEnergy*link,buffer=this.energyValues[c],pos=this.energyPosition;
        this.energySum[c]+=energy-buffer[pos];buffer[pos]=energy;
        value=Math.sqrt(Math.max(0,this.energySum[c])/this.window);
      }else if(this.window>1){
        // O(1) amortized peak hold; sustain/lookahead never rescan a window.
        const values=this.peakValues[c],frames=this.peakFrames[c],mask=this.peakLength-1;
        let head=this.peakHead[c],tail=this.peakTail[c];
        while(head!==tail&&((this.frame-frames[head])>>>0)>=this.window)head=(head+1)&mask;
        while(head!==tail){const back=(tail-1)&mask;if(values[back]>value)break;tail=back;}
        values[tail]=value;frames[tail]=this.frame;tail=(tail+1)&mask;
        value=values[head];this.peakHead[c]=head;this.peakTail[c]=tail;
      }
      if(this.p.release2Ms>0)for(let s=0;s<this.p.releaseOrder;s++){
        const at=c*8+s,old=this.releaseStages[at];
        value=value>old?value:normal(value+this.release2*(old-value));this.releaseStages[at]=value;
      }
      this.envelope[c]=value;
      let target=1,position=value*8192;
      if(position<32768){const i=Math.floor(position),fraction=position-i;target=this.curveGains[i]+fraction*(this.curveGains[i+1]-this.curveGains[i]);}
      else target=clamp(maximusTransferAt(this.p,value)/Math.max(1e-10,value),0,64);
      // Independent gain-domain cascade: REL2 is before the transfer curve,
      // ATT/REL are after it, producing distinct release trajectories.
      for(let s=0;s<this.p.attackOrder;s++){
        const at=c*8+s,old=this.gainStages[at],k=target<old?this.attack:this.release;
        target=normal(target+k*(old-target));this.gainStages[at]=target;
      }
    }
    if(this.sharedDetector)this.envelope[1]=this.envelope[0];
    if(++this.energyPosition===this.window)this.energyPosition=0;
    this.frame=(this.frame+1)>>>0;
  }
  apply(left,right){
    if(this.p.mode==='off'&&this.p.name==='master'){this.output[0]=left*this.post;this.output[1]=right*this.post;return this.output;}
    if(this.p.muted||this.p.mode==='muted'||this.p.mode==='off'){this.output[0]=this.output[1]=0;return this.output;}
    if(!this.p.enabled){this.output[0]=left;this.output[1]=right;return this.output;}
    for(let c=0;c<2;c++){
      let gain=1;
      if(this.p.compressionEnabled)gain=this.gainStages[(this.sharedDetector?0:c*8)+this.p.attackOrder-1];
      const pre=this.p.mode==='compOff'?1:this.pre;
      let value=(c?right:left)*pre*gain*this.post;
      const amount=this.saturationAmount,ceiling=this.p.saturationCeiling;
      if(amount>0){
        const magnitude=Math.abs(value);
        if(this.p.saturation<0){
          const power=this.saturationPower;
          // At the saved maximum soft-saturation setting both powers are
          // exactly one. The direct expression retains the same arithmetic
          // and PCM without calling the generic power implementation twice.
          value=power===1?value/(1+magnitude/ceiling):value/Math.pow(1+Math.pow(magnitude/ceiling,power),this.saturationInversePower);
        }else{
          const knee=this.saturationKnee,range=this.saturationRange;
          if(magnitude>knee)value=Math.sign(value)*(knee-range*Math.expm1((knee-magnitude)/range));
        }
      }
      this.output[c]=Number.isFinite(value)?clamp(value,-64,64):0;
    }
    const mid=(this.output[0]+this.output[1])*.5,side=(this.output[0]-this.output[1])*.5;
    const separation=this.p.stereoSeparation;
    const width=1-separation;
    this.output[0]=mid+side*width;this.output[1]=mid-side*width;return this.output;
  }
}

// A pair of bilinear one-poles gives Q=0.5. Both outputs share the
// first pole. The second HP must process the first HP, not the dry input.
function pole12(hz,rate){
  const k=Math.tan(Math.PI*Math.min(hz/rate,.47));
  return k/(1+k);
}
function lowPole(x,state,i,g){
  const delta=(x-state[i])*g,y=state[i]+delta;
  state[i]=normal(y+delta);
  return y;
}
function split12(x,state,i,g,out,base){
  const low=lowPole(x,state,i,g),high=x-low;
  out[base]=lowPole(low,state,i+1,g);
  out[base+2]=high-lowPole(high,state,i+2,g);
}

// Two Butterworth sections per branch, evaluated with a transposed biquad.
// The low branch gets a separate all-pass at the upper crossover (Q = .5).
function crossover24(hz,rate){
  const k=Math.tan(Math.PI*Math.min(hz/rate,.47)),k2=k*k;
  const norm=1/(1+Math.SQRT2*k+k2),apNorm=1/(1+2*k+k2);
  return {low:k2*norm,high:norm,a1:2*(k2-1)*norm,a2:(1-Math.SQRT2*k+k2)*norm,
    ap1:2*(k2-1)*apNorm,ap2:(1-2*k+k2)*apNorm};
}
function section(x,state,i,b0,b1,b2,a1,a2){
  const y=b0*x+state[i];
  state[i]=normal(b1*x-a1*y+state[i+1]);
  state[i+1]=normal(b2*x-a2*y);
  return y;
}
function split24(x,state,i,coeff,out,base){
  const {low,high,a1,a2}=coeff;
  const l=section(x,state,i,low,2*low,low,a1,a2);
  const h=section(x,state,i+4,high,-2*high,high,a1,a2);
  out[base]=section(l,state,i+2,low,2*low,low,a1,a2);
  out[base+2]=section(h,state,i+6,high,-2*high,high,a1,a2);
}

class MaximusCore {
  constructor(raw={},rate=48000,alignment=1){
    this.rate=clamp(number(rate,48000),8000,384000);this.params=normalizeMaximus(raw);
    this.bandDelay=Math.round(this.params.lookaheadMs*this.rate/1000);
    this.masterDelay=Math.round(this.params.masterLookaheadMs*this.rate/1000);
    this.split=this.params.linearPhase?new LinearPhaseSplit(this.rate,this.params.crossoverLowHz,this.params.crossoverHighHz,this.params.crossoverLowSlopeDb,this.params.crossoverHighSlopeDb,alignment):null;
    this.latencySamples=this.bandDelay+this.masterDelay+(this.split?.latencySamples||0);
    this.ringLength=this.bandDelay+1;this.position=0;
    this.masterRingLength=this.masterDelay+1;this.masterPosition=0;
    // Three delayed bands, two channels. Detectors observe the corresponding
    // undelayed band, providing exactly the advertised integer lookahead.
    this.rings=Array.from({length:6},()=>new Float64Array(this.ringLength));
    this.dryRing=[new Float64Array(this.ringLength),new Float64Array(this.ringLength)];
    this.masterRing=[new Float64Array(this.masterRingLength),new Float64Array(this.masterRingLength)];
    this.cutState=new Float64Array(2);
    this.inputValues=new Float64Array(2);
    this.lowState=new Float64Array(8);this.highState=new Float64Array(8);this.midDetector=new Float64Array(2);
    this.bandValues=new Float64Array(6);this.output=[0,0];
    this.bands=this.params.bands.map(p=>new Band(p,this.rate,this.bandDelay));
    this.master=new Band(this.params.master,this.rate,this.masterDelay);
    this.setParams(this.params);
  }
  setParams(raw={}){
    const p=normalizeMaximus(raw);
    // Latency is immutable for a graph's lifetime; the host rebuilds it when
    // this value changes. Never report a delay which is not actually rendered.
    p.lookaheadMs=this.bandDelay*1000/this.rate;p.masterLookaheadMs=this.masterDelay*1000/this.rate;this.params=p;
    this.lowOff=p.bands[0].mode==='off';this.midOff=p.bands[1].mode==='off';this.highOff=p.bands[2].mode==='off';
    this.allBandsOff=this.lowOff&&this.midOff&&this.highOff;
    const modern=p.version===14||p.version===15;
    const imported=p.schema==='vital-maximus-state-v1'&&(modern||p.version===10)&&
      p.sourceFirFilter===false&&!this.split&&!p.masterMidMode&&
      !this.lowOff&&!this.midOff&&!this.highOff;
    const paired=imported&&p.sourceCrossoverLowSlope===0&&p.sourceCrossoverHighSlope===0&&
      p.crossoverLowSlopeDb===12&&p.crossoverHighSlopeDb===12;
    const use24=imported&&modern&&p.sourceCrossoverLowSlope===1&&p.sourceCrossoverHighSlope===1&&
      p.crossoverLowSlopeDb===24&&p.crossoverHighSlopeDb===24;
    if(use24){
      this.iir24??=new Float64Array(36);
      this.low24=crossover24(p.crossoverLowHz,this.rate);
      this.high24=crossover24(p.crossoverHighHz,this.rate);
    }
    if(this.use24!==use24){
      this.iir24?.fill(0);this.lowState.fill(0);this.highState.fill(0);
    }
    this.use24=use24;
    if(this.paired!==paired){this.lowState.fill(0);this.highState.fill(0);}
    this.paired=paired;
    this.lowPoleGain=pole12(p.crossoverLowHz,this.rate);
    this.highPoleGain=pole12(p.crossoverHighHz,this.rate);
    this.lowStages=p.crossoverLowSlopeDb===24?4:2;this.highStages=p.crossoverHighSlopeDb===24?4:2;
    this.lowAlpha=1-Math.exp(-2*Math.PI*Math.min(p.crossoverLowHz,this.rate*.45)/this.rate);
    this.highAlpha=1-Math.exp(-2*Math.PI*Math.min(p.crossoverHighHz,this.rate*.47)/this.rate);
    this.cutAlpha=p.lowCutHz>0?1-Math.exp(-2*Math.PI*p.lowCutHz/this.rate):0;
    const splitSignature=[p.crossoverLowHz,p.crossoverHighHz,p.crossoverLowSlopeDb,p.crossoverHighSlopeDb].join(':');
    if(this.split&&splitSignature!==this.splitSignature){this.split.setParams(p.crossoverLowHz,p.crossoverHighHz,p.crossoverLowSlopeDb,p.crossoverHighSlopeDb);this.splitSignature=splitSignature;}
    this.bands.forEach((b,i)=>b.setParams(p.bands[i]));this.master.setParams(p.master);
  }
  reset(){
    this.position=this.masterPosition=0;
    this.iir24?.fill(0);
    for(const ring of [...this.rings,...this.dryRing,...this.masterRing])ring.fill(0);
    this.lowState.fill(0);this.highState.fill(0);this.cutState.fill(0);this.bandValues.fill(0);this.inputValues.fill(0);this.midDetector.fill(0);this.split?.reset();
    this.bands.forEach(b=>b.reset());this.master.reset();this.output[0]=this.output[1]=0;
  }
  process(left,right){
    left=clamp(number(left,0),-64,64);right=clamp(number(right,0),-64,64);
    if(!this.params.enabled){this.output[0]=left;this.output[1]=right;return this.output;}
    let split;
    if(this.split){
      this.inputValues[0]=left;this.inputValues[1]=right;
      if(this.cutAlpha>0)for(let c=0;c<2;c++){this.cutState[c]=normal(this.cutState[c]+this.cutAlpha*(this.inputValues[c]-this.cutState[c]));this.inputValues[c]-=this.cutState[c];}
      split=this.split.process(this.inputValues[0],this.inputValues[1]);
    }
    for(let c=0;c<2;c++){
      let x=split?split[6+c]:c?right:left;const s=c*4;
      if(!split&&this.cutAlpha>0){this.cutState[c]=normal(this.cutState[c]+this.cutAlpha*(x-this.cutState[c]));x-=this.cutState[c];}
      this.inputValues[c]=x;
      if(this.use24){
        const i=c*18,{ap1,ap2}=this.high24;
        split24(x,this.iir24,i,this.low24,this.bandValues,c);
        split24(this.bandValues[2+c],this.iir24,i+8,this.high24,this.bandValues,2+c);
        this.bandValues[c]=section(this.bandValues[c],this.iir24,i+16,ap2,ap1,1,ap1,ap2);
        continue;
      }
      if(this.paired){
        split12(x,this.lowState,s,this.lowPoleGain,this.bandValues,c);
        split12(this.bandValues[2+c],this.highState,s,this.highPoleGain,this.bandValues,2+c);
        continue;
      }
      let low=x,upper=x;
      if(split){low=split[c];upper=split[c]+split[2+c];}
      else{
        for(let stage=0;stage<this.lowStages;stage++){this.lowState[s+stage]=normal(this.lowState[s+stage]+this.lowAlpha*(low-this.lowState[s+stage]));low=this.lowState[s+stage];}
        for(let stage=0;stage<this.highStages;stage++){this.highState[s+stage]=normal(this.highState[s+stage]+this.highAlpha*(upper-this.highState[s+stage]));upper=this.highState[s+stage];}
      }
      this.midDetector[c]=upper-low;
      const loOff=this.lowOff,midOff=this.midOff,hiOff=this.highOff;
      if(midOff){
        this.bandValues[c]=loOff?0:hiOff?x:low;
        this.bandValues[2+c]=0;this.bandValues[4+c]=hiOff?0:loOff?x:x-low;
      }else{
        this.bandValues[c]=loOff?0:low;this.bandValues[4+c]=hiOff?0:x-upper;
        this.bandValues[2+c]=x-this.bandValues[c]-this.bandValues[4+c];
      }
      if(this.params.masterMidMode){this.bandValues[c]=0;this.bandValues[2+c]=x;this.bandValues[4+c]=0;}
    }
    const pos=this.position,read=pos+1===this.ringLength?0:pos+1;
    this.dryRing[0][pos]=this.inputValues[0];this.dryRing[1][pos]=this.inputValues[1];
    let sumL=0,sumR=0;
    for(let b=0;b<3;b++){
      const l=this.bandValues[b*2],r=this.bandValues[b*2+1],band=this.bands[b];
      band.detect(this.params.masterMidMode&&b===1?this.midDetector[0]:l,this.params.masterMidMode&&b===1?this.midDetector[1]:r);
      this.rings[b*2][pos]=l;this.rings[b*2+1][pos]=r;
      const dryL=this.rings[b*2][read],dryR=this.rings[b*2+1][read];
      const pair=band.apply(dryL,dryR);
      if(this.use24&&this.params.bandMix!==1){
        // Blend aligned, delayed band samples. Muted bands stay silent.
        if(!band.p.muted&&band.p.mode!=='muted'){
          const mix=this.params.bandMix;
          sumL+=dryL+(pair[0]-dryL)*mix;sumR+=dryR+(pair[1]-dryR)*mix;
        }
        continue;
      }
      // 12 dB IIR recombination reverses the outer bands after dynamics.
      const sign=this.paired&&b!==1?-1:1;
      sumL+=sign*pair[0];sumR+=sign*pair[1];
    }
    if(this.allBandsOff){sumL=this.dryRing[0][read];sumR=this.dryRing[1][read];}
    if(!this.use24){
      sumL=sumL*this.params.bandMix+this.dryRing[0][read]*(1-this.params.bandMix);
      sumR=sumR*this.params.bandMix+this.dryRing[1][read]*(1-this.params.bandMix);
    }
    this.master.detect(sumL,sumR);
    const mp=this.masterPosition,mr=mp+1===this.masterRingLength?0:mp+1;
    this.masterRing[0][mp]=sumL;this.masterRing[1][mp]=sumR;
    const wet=this.master.apply(this.masterRing[0][mr],this.masterRing[1][mr]);this.masterPosition=mr;
    this.output[0]=wet[0];this.output[1]=wet[1];this.position=read;return this.output;
  }
}

// Quality choices allocate one immutable graph. The host rebuilds on any
// lookahead, oversampling or phase-mode edit and compensates the actual delay.
export class MaximusKernel {
  constructor(raw={},rate=48000){
    this.rate=clamp(number(rate,48000),8000,384000);this.params=normalizeMaximus(raw);
    this.factor=maximusOversampling(this.params,this.rate);this.linearPhase=this.params.linearPhase;this.requestedOversampling=this.params.oversampling;
    this.lookaheadMs=Math.round(this.params.lookaheadMs*this.rate/1000)*1000/this.rate;
    this.masterLookaheadMs=Math.round(this.params.masterLookaheadMs*this.rate/1000)*1000/this.rate;
    this.core=new MaximusCore({...this.params,enabled:true,oversampling:1,lookaheadMs:this.lookaheadMs,masterLookaheadMs:this.masterLookaheadMs},this.rate*this.factor,this.factor);
    this.resampler=new OversampledStereo(this.factor,(l,r)=>this.core.process(l,r));this.output=[0,0];
    this.setParams(this.params);
  }
  setParams(raw={}){
    const p=normalizeMaximus(raw);p.lookaheadMs=this.lookaheadMs;p.masterLookaheadMs=this.masterLookaheadMs;p.oversampling=this.requestedOversampling;p.linearPhase=this.linearPhase;
    this.params=p;this.core.setParams({...p,enabled:true,oversampling:1});
    this.latencySamples=p.enabled?this.core.latencySamples/this.factor+this.resampler.latencySamples:0;
  }
  get bands(){return this.core.bands;}
  get master(){return this.core.master;}
  setBandMix(value){this.params.bandMix=clamp(number(value,1),0,1);this.core.params.bandMix=this.params.bandMix;}
  reset(){this.core.reset();this.resampler.reset();this.output[0]=this.output[1]=0;}
  process(left,right){
    left=clamp(number(left,0),-64,64);right=clamp(number(right,0),-64,64);
    if(!this.params.enabled){this.output[0]=left;this.output[1]=right;return this.output;}
    // At 1x the core already receives base-rate samples; no resampling adapter is needed.
    const pair=this.factor===1?this.core.process(left,right):this.resampler.process(left,right);
    this.output[0]=number(pair[0],0);this.output[1]=number(pair[1],0);return this.output;
  }
}
