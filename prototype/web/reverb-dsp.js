// Independent algorithmic reverb. This is not the proprietary Reeverb 2 DSP.
// Eight delay lines use an orthogonal Householder feedback network. All sample
// buffers are allocated at construction; parameter changes retain the tail.
const clamp=(v,a,b,d=a)=>Number.isFinite(Number(v))?Math.min(b,Math.max(a,Number(v))):d;
const clean=v=>Number.isFinite(v)?Math.max(-32,Math.min(32,v)):0;
const normal=v=>Math.abs(v)<2.2250738585072014e-308?0:v;
// Independent four-point Catmull-Rom interpolation. It improves fractional-delay
// accuracy without oversampling, additional rings or a change of musical delay.
export function interpolateRing(buffer,index,fraction){
  const n=buffer.length,a=buffer[index===0?n-1:index-1],b=buffer[index],
    c=buffer[index+1===n?0:index+1],d=buffer[index+2>=n?index+2-n:index+2];
  return b+.5*fraction*(c-a+fraction*(2*a-5*b+4*c-d+fraction*(3*(b-c)+d-a)));
}
// Four-point Lagrange interpolation through samples at -1, 0, 1 and 2.
export function lagrangeRing(buffer,index,t){
  const n=buffer.length,a=buffer[index===0?n-1:index-1],b=buffer[index],
    c=buffer[index+1===n?0:index+1],d=buffer[index+2>=n?index+2-n:index+2];
  return b+t*(-(t-1)*(t-2)*a/6+(t*t-2*t-1)*b/2-(t+1)*(t-2)*c/2+(t*t-1)*d/6);
}
const lowPassPole=(frequency,sr)=>{
  if(frequency<=0)return 0;
  // Match a one-pole low-pass's -3 dB point, including low sample rates.
  const q=2-Math.cos(2*Math.PI*Math.min(frequency,sr*.45)/sr);
  return q-Math.sqrt(q*q-1);
};
export const REVERB_PARAMETERS=Object.freeze(['decay','predelay','size','diffusion','damping','lowCut','highCut','dry','early','wetLevel','stereo','bassMultiplier','bassCrossover','modulation','modSpeed','side']);
export function normalizeReverb(p={}){
  p=p&&typeof p==='object'?p:{};
  return {type:'reeverb2',decay:clamp(p.decay,.05,20,1.5),predelay:clamp(p.predelay,0,2,0),size:clamp(p.size,0,1,.5),
    diffusion:clamp(p.diffusion,0,1,.75),damping:clamp(p.damping,0,22000,6000),lowCut:clamp(p.lowCut,0,20000,0),
    highCut:clamp(p.highCut,0,22000,18000),dry:clamp(p.dry,0,12,1),early:clamp(p.early,0,12,.25),wetLevel:clamp(p.wetLevel,0,12,.3),
    stereo:clamp(p.stereo,-1,1,0),bassMultiplier:clamp(p.bassMultiplier,.2,2,1),bassCrossover:clamp(p.bassCrossover,20,20000,500),
    modulation:clamp(p.modulation,0,1,0),modSpeed:clamp(p.modSpeed,0,1,.3),side:p.side===true||p.side===1,
    highQuality:p.highQuality===true||p.highQuality===1};
}
// Normalized saved controls have a cubic rate, not a frequency in hertz.
// Recovered control units are used with our independently chosen delay network.
export function reverbModulationControls(p={}){
  const depth=clamp(p.modulation,0,1,0),speed=clamp(p.modSpeed,0,1,.3);
  return {rateHz:.1+9.9*speed*speed*speed,depthSeconds:depth*(200/44100)};
}
// SEP changes the generated ambience, preserving its mid component. The merge
// half has a nonlinear law; negative values widen by subtractive crossfeed.
export function reverbStereoSideGain(separation=0){
  const s=clamp(separation,-1,1,0);return s<=0?1-s:1-(Math.pow(5,s)-1)/4;
}
export function reverbTailSeconds(p){p=normalizeReverb(p);return Math.min(42,p.predelay+p.decay*Math.max(1,p.bassMultiplier)+.2);}
const BASE=[.0297,.0371,.0411,.0437,.0531,.0617,.0719,.0833];
const EARLY=[.0071,.0113,.0179,.0233,.0311,.0419];
const SIN=Float64Array.from({length:8},(_,i)=>Math.sin(i*Math.PI/4));
const COS=Float64Array.from({length:8},(_,i)=>Math.cos(i*Math.PI/4));
export class ReverbKernel{
  constructor(effect={},sampleRate=48000,stereoInput=false){
    this.sampleRate=clamp(sampleRate,8000,192000,48000);this.output=new Float64Array(2);
    this.predelay=new Float32Array(Math.ceil(this.sampleRate*2)+2);this.preIndex=0;
    this.earlyBuffer=new Float32Array(Math.ceil(this.sampleRate*.13)+2);this.earlyIndex=0;
    this.lines=Array.from({length:8},()=>new Float32Array(Math.ceil(this.sampleRate*.15)+4));
    this.indices=new Int32Array(8);this.lengths=new Float64Array(8);this.targetLengths=new Float64Array(8);
    this.feedbackLow=new Float64Array(8);this.feedbackHigh=new Float64Array(8);this.targetFeedbackLow=new Float64Array(8);this.targetFeedbackHigh=new Float64Array(8);this.dampState=new Float64Array(8);this.bassState=new Float64Array(8);this.reads=new Float64Array(8);
    this.ap1=new Float32Array(Math.ceil(this.sampleRate*.0037)+1);this.ap2=new Float32Array(Math.ceil(this.sampleRate*.0113)+1);this.ai1=0;this.ai2=0;
    this.sideInput=stereoInput?{
      predelay:new Float32Array(this.predelay.length),early:new Float32Array(this.earlyBuffer.length),
      ap1:new Float32Array(this.ap1.length),ap2:new Float32Array(this.ap2.length),low:0,high:0,
    }:null;
    this.controlSlew=1-Math.exp(-1/(this.sampleRate*.01));this.roomSlew=1-Math.exp(-1/(this.sampleRate*.07));
    this.inputLow=0;this.inputHigh=0;this.phaseSin=0;this.phaseCos=1;this.phaseSamples=0;this.preSamples=0;
    this.setParams(effect);this.lengths.set(this.targetLengths);this.preSamples=this.preTarget;
    this.currentDry=this.params.dry;this.currentEarly=this.params.early;this.currentWet=this.params.wetLevel;this.currentSep=this.params.stereo;this.currentRoom=this.roomTarget;this.currentDiff=this.diff;
    this.snapControls();
  }
  get tailSeconds(){return reverbTailSeconds(this.params);}
  get memoryBytes(){const input=this.predelay.byteLength+this.earlyBuffer.byteLength+this.ap1.byteLength+this.ap2.byteLength;
    return input*(this.sideInput?2:1)+this.lines.reduce((n,b)=>n+b.byteLength,0)+512;}
  setParams(effect){
    const p=this.params=normalizeReverb(effect),sr=this.sampleRate,scale=.35+p.size*1.2;
    this.targetWidth=reverbStereoSideGain(p.stereo);
    this.roomTarget=scale;
    this.preTarget=p.predelay*sr;this.diff=p.diffusion*.75;
    const lowG=Math.tan(Math.PI*Math.min(p.lowCut,sr*.45)/sr);
    this.lowPole=lowG/(1+lowG);this.highPole=lowPassPole(p.highCut,sr);
    this.dampPole=lowPassPole(p.damping,sr);
    this.bassPole=Math.exp(-2*Math.PI*Math.min(p.bassCrossover,sr*.4)/sr);
    const modulation=reverbModulationControls(p),step=2*Math.PI*modulation.rateHz/sr;
    this.targetStepSin=Math.sin(step);this.targetStepCos=Math.cos(step);this.modDepth=modulation.depthSeconds*sr;
    for(let i=0;i<8;i++){
      const seconds=BASE[i]*scale;this.targetLengths[i]=Math.min(this.lines[i].length-3,seconds*sr);
    }
    this.setDecay(p.decay);
  }
  // Envelope-driven decay needs no new parameter object or filter/LFO rebuild.
  setDecay(decay){
    const p=this.params;p.decay=clamp(decay,.05,20,1.5);
    for(let i=0;i<8;i++){
      const seconds=BASE[i]*this.roomTarget;
      this.targetFeedbackHigh[i]=Math.min(.9995,Math.exp(-Math.LN10*3*seconds/p.decay));
      this.targetFeedbackLow[i]=Math.min(.9995,Math.exp(-Math.LN10*3*seconds/(p.decay*p.bassMultiplier)));
    }
  }
  snapControls(){
    this.feedbackHigh.set(this.targetFeedbackHigh);this.feedbackLow.set(this.targetFeedbackLow);
    this.currentLowPole=this.lowPole;this.currentHighPole=this.highPole;this.currentDampPole=this.dampPole;this.currentBassPole=this.bassPole;
    this.currentLowMix=this.params.lowCut>0?1:0;this.currentHighMix=this.params.highCut>0?1:0;
    this.currentSide=this.params.side?1:0;this.currentModDepth=this.modDepth;this.stepSin=this.targetStepSin;this.stepCos=this.targetStepCos;
    this.currentWidth=reverbStereoSideGain(this.params.stereo);
  }
  reset(){
    this.predelay.fill(0);this.earlyBuffer.fill(0);this.ap1.fill(0);this.ap2.fill(0);for(const b of this.lines)b.fill(0);
    this.dampState.fill(0);this.bassState.fill(0);this.indices.fill(0);this.reads.fill(0);this.preIndex=0;this.earlyIndex=0;this.ai1=0;this.ai2=0;this.inputLow=0;this.inputHigh=0;this.phaseSin=0;this.phaseCos=1;this.phaseSamples=0;
    this.preSamples=this.preTarget;this.lengths.set(this.targetLengths);this.currentRoom=this.roomTarget;this.currentDiff=this.diff;
    this.currentDry=this.params.dry;this.currentEarly=this.params.early;this.currentWet=this.params.wetLevel;this.currentSep=this.params.stereo;this.snapControls();this.output.fill(0);
    if(this.sideInput){const s=this.sideInput;s.predelay.fill(0);s.early.fill(0);s.ap1.fill(0);s.ap2.fill(0);s.low=s.high=0;}
  }
  process(left,right=left,out=this.output){
    left=clean(left);right=clean(right);const p=this.params;
    const slew=this.controlSlew;
    this.currentSide+=((p.side?1:0)-this.currentSide)*slew;
    const stereo=this.sideInput,cubic=stereo?lagrangeRing:interpolateRing;
    let input=left+right-2*right*this.currentSide,side=left-right;
    // Low/high cuts affect the excitation only, leaving the dry path exact.
    this.currentLowPole+=(this.lowPole-this.currentLowPole)*slew;this.currentHighPole+=(this.highPole-this.currentHighPole)*slew;
    this.currentDampPole+=(this.dampPole-this.currentDampPole)*slew;this.currentBassPole+=(this.bassPole-this.currentBassPole)*slew;
    this.currentLowMix+=((p.lowCut>0?1:0)-this.currentLowMix)*slew;this.currentHighMix+=((p.highCut>0?1:0)-this.currentHighMix)*slew;
    const lowV=(input-this.inputLow)*this.currentLowPole,low=lowV+this.inputLow;
    this.inputLow=normal(low+lowV);input-=low*this.currentLowMix;
    this.inputHigh=normal((1-this.currentHighPole)*input+this.currentHighPole*this.inputHigh);input+=(this.inputHigh-input)*this.currentHighMix;
    if(stereo){
      const step=(side-stereo.low)*this.currentLowPole,filtered=stereo.low+step;
      stereo.low=normal(filtered+step);side-=filtered*this.currentLowMix;
      stereo.high=normal((1-this.currentHighPole)*side+this.currentHighPole*stereo.high);
      side+=(stereo.high-side)*this.currentHighMix;stereo.predelay[this.preIndex]=side;
    }
    this.predelay[this.preIndex]=input;this.preSamples+=(this.preTarget-this.preSamples)*this.controlSlew;
    let pos=this.preIndex-this.preSamples;if(pos<0)pos+=this.predelay.length;let n=Math.floor(pos),f=pos-n;
    const useCubic=p.highQuality&&this.preSamples>=2, next=n+1===this.predelay.length?0:n+1;
    input=useCubic?cubic(this.predelay,n,f):this.predelay[n]*(1-f)+this.predelay[next]*f;
    if(stereo){side=useCubic?cubic(stereo.predelay,n,f):stereo.predelay[n]*(1-f)+stereo.predelay[next]*f;stereo.early[this.earlyIndex]=side;}
    if(++this.preIndex===this.predelay.length)this.preIndex=0;
    this.earlyBuffer[this.earlyIndex]=input;let erL=0,erR=0;
    this.currentRoom+=(this.roomTarget-this.currentRoom)*this.roomSlew;
    for(let i=0;i<6;i++){
      // Normalized room scale keeps this positive and below two ring lengths.
      // Preserve the original add-then-wrap order (and its exact rounding),
      // replacing the floating remainder with a single bounded subtraction.
      let at=this.earlyIndex-EARLY[i]*this.currentRoom*this.sampleRate+this.earlyBuffer.length;
      if(at>=this.earlyBuffer.length)at-=this.earlyBuffer.length;
      n=Math.floor(at);f=at-n;
      const next=n+1===this.earlyBuffer.length?0:n+1,scale=.42/(1+i*.35);
      const midTap=p.highQuality?cubic(this.earlyBuffer,n,f):this.earlyBuffer[n]*(1-f)+this.earlyBuffer[next]*f;
      const sideTap=stereo?(p.highQuality?cubic(stereo.early,n,f):stereo.early[n]*(1-f)+stereo.early[next]*f):0;
      if(i&1)erR+=(midTap-sideTap)*scale;else erL+=(midTap+sideTap)*scale;
    }
    if(++this.earlyIndex===this.earlyBuffer.length)this.earlyIndex=0;
    this.currentDiff+=(this.diff-this.currentDiff)*this.controlSlew;
    if(stereo){
      const first=stereo.ap1[this.ai1]-this.currentDiff*side;
      stereo.ap1[this.ai1]=side+this.currentDiff*first;
      side=stereo.ap2[this.ai2]-this.currentDiff*first;stereo.ap2[this.ai2]=first+this.currentDiff*side;
    }
    let delayed=this.ap1[this.ai1],diffused=delayed-this.currentDiff*input;this.ap1[this.ai1]=input+this.currentDiff*diffused;if(++this.ai1===this.ap1.length)this.ai1=0;
    delayed=this.ap2[this.ai2];input=delayed-this.currentDiff*diffused;this.ap2[this.ai2]=diffused+this.currentDiff*input;if(++this.ai2===this.ap2.length)this.ai2=0;
    this.currentModDepth+=(this.modDepth-this.currentModDepth)*slew;
    this.stepSin+=(this.targetStepSin-this.stepSin)*slew;this.stepCos+=(this.targetStepCos-this.stepCos)*slew;
    let sum=0,wetL=0,wetR=0;
    for(let i=0;i<8;i++){
      const line=this.lines[i];this.lengths[i]+=(this.targetLengths[i]-this.lengths[i])*this.roomSlew;
      let at=this.indices[i]-this.lengths[i]-(this.phaseSin*COS[i]+this.phaseCos*SIN[i]+1)*.5*this.currentModDepth;
      // Read distance is positive: after wrapping a negative position once or
      // more, it is already below the ring length. Avoid a division per line.
      while(at<0)at+=line.length;n=Math.floor(at);f=at-n;
      const read=p.highQuality?cubic(line,n,f):line[n]*(1-f)+line[n+1===line.length?0:n+1]*f;
      const damp=this.dampState[i]=normal((1-this.currentDampPole)*read+this.currentDampPole*this.dampState[i]);
      const bass=this.bassState[i]=normal((1-this.currentBassPole)*damp+this.currentBassPole*this.bassState[i]);
      this.feedbackLow[i]+=(this.targetFeedbackLow[i]-this.feedbackLow[i])*slew;this.feedbackHigh[i]+=(this.targetFeedbackHigh[i]-this.feedbackHigh[i])*slew;
      const value=bass*this.feedbackLow[i]+(damp-bass)*this.feedbackHigh[i];this.reads[i]=value;sum+=value;
      wetL+=read*(i<4?.25:-.25);wetR+=read*((i&1)?.25:-.25);
    }
    for(let i=0;i<8;i++){
      // Inject the two components on orthogonal axes of the same feedback network.
      const sideDrive=stereo?side*((i&2)?-.25:.25):0;
      const value=input*((i&1)?-.25:.25)+sideDrive+this.reads[i]-sum*.25;
      this.lines[i][this.indices[i]]=Math.abs(value)<1e-25?0:clean(value);if(++this.indices[i]===this.lines[i].length)this.indices[i]=0;
    }
    const nextSin=this.phaseSin*this.stepCos+this.phaseCos*this.stepSin;this.phaseCos=this.phaseCos*this.stepCos-this.phaseSin*this.stepSin;this.phaseSin=nextSin;
    if((++this.phaseSamples&4095)===0){const norm=1/Math.hypot(this.phaseSin,this.phaseCos);this.phaseSin*=norm;this.phaseCos*=norm;}
    this.currentDry+=(p.dry-this.currentDry)*this.controlSlew;this.currentEarly+=(p.early-this.currentEarly)*this.controlSlew;this.currentWet+=(p.wetLevel-this.currentWet)*this.controlSlew;this.currentSep+=(p.stereo-this.currentSep)*this.controlSlew;
    wetL=wetL*this.currentWet+erL*this.currentEarly;wetR=wetR*this.currentWet+erR*this.currentEarly;
    // Compute the exponential only when controls change, never per sample.
    this.currentWidth+=(this.targetWidth-this.currentWidth)*slew;
    const mid=(wetL+wetR)*.5,wetSide=(wetL-wetR)*.5*this.currentWidth;
    out[0]=left*this.currentDry+mid+wetSide;out[1]=right*this.currentDry+(mid-wetSide)*(1-2*this.currentSide);return out;
  }
}

// Harmor uses crossed feedback tanks with separate signed output taps. The
// durations are the recovered control units in seconds at 100% room size.
const roomLines=[.0071,.00535,.01895,.01385,.0336,.22265,.09,.186,.0454,.21085,.1328,.15815];
const roomLeft=[[9,.0133,1],[9,.1487,-.25],[10,.09565,-.7],[11,.1248,-.2],[5,.0845,.6],[6,.00935,1],[7,.0783,.5]];
const roomRight=[[5,.01765,1],[5,.18135,.25],[6,.0864,-.7],[7,.15865,-.2],[9,.09055,-.6],[10,.01675,1],[11,.03105,.5]];

export class HarmorRoomKernel{
  constructor(params,sampleRate){
    this.sampleRate=clamp(sampleRate,8000,192000,48000);
    this.buffers=roomLines.map(seconds=>new Float32Array(Math.ceil(seconds*this.sampleRate)+2));
    this.positions=new Int32Array(roomLines.length);this.sizes=new Int32Array(roomLines.length);
    this.predelay=new Float32Array(this.sampleRate*2+2);this.output=new Float64Array(2);
    this.taps=[roomLeft,roomRight].map(side=>side.map(()=>({line:0,delay:0,amount:0})));
    this.setParams(params);this.reset();
  }
  setParams(params){
    const p=this.params=normalizeReverb(params),sr=this.sampleRate;
    const roomRate=Math.floor((Math.round(p.size*100)+15)*sr/115);
    roomLines.forEach((value,i)=>{
      this.sizes[i]=Math.max(1,Math.floor(value*roomRate));this.positions[i]%=this.sizes[i];
    });
    const decay=-3*Math.LN10/(sr*p.decay);
    this.feedback=Math.exp(decay*(this.sizes[5]+this.sizes[7]+this.sizes[9]+this.sizes[11])/4);
    const diffuse=(a,b,factor)=>p.diffusion?Math.exp(-3*Math.LN10*(this.sizes[a]+this.sizes[b])/(2*sr*p.diffusion*factor)):0;
    this.diffuseIn=diffuse(0,1,.07);this.diffuseFirst=diffuse(4,8,.35);this.diffuseSecond=diffuse(6,10,.51);
    this.highPole=lowPassPole(p.highCut,sr);this.dampPole=lowPassPole(p.damping,sr);
    const g=Math.tan(Math.PI*Math.min(p.lowCut,sr*.49)/sr);
    this.lowPole=g/(1+g);this.preSamples=Math.max(1,Math.round(p.predelay*sr));
    [roomLeft,roomRight].forEach((side,ch)=>side.forEach(([line,time,gain],i)=>{
      const tap=this.taps[ch][i];tap.line=line;tap.delay=Math.min(this.sizes[line],Math.max(1,Math.floor(time*roomRate)));
      tap.amount=Math.sign(gain)*(this.feedback+(1-this.feedback)*Math.abs(gain));
    }));
  }
  reset(){
    for(const buffer of this.buffers)buffer.fill(0);
    this.positions.fill(0);this.predelay.fill(0);this.output.fill(0);
    this.preIndex=0;this.inputHigh=0;this.inputLow=0;this.dampedL=0;this.dampedR=0;
  }
  shift(line,value){
    const buffer=this.buffers[line],index=this.positions[line],out=buffer[index];
    buffer[index]=Math.abs(value)<1e-25?0:value;
    this.positions[line]=index+1===this.sizes[line]?0:index+1;
    return out;
  }
  diffuse(line,input,amount){
    const output=this.buffers[line][this.positions[line]]-input*amount;
    this.shift(line,input+output*amount);return output;
  }
  tank(base,input){
    const a=this.diffuse(base,input,this.diffuseFirst);
    const b=this.shift(base+1,a)*this.feedback;
    this.shift(base+3,this.diffuse(base+2,b,this.diffuseSecond));
  }
  wet(ch){
    let result=0;
    for(const {line,delay,amount} of this.taps[ch]){
      const at=this.positions[line]-delay;
      result+=this.buffers[line][at<0?at+this.sizes[line]:at]*amount;
    }
    return result;
  }
  process(left,right=left){
    left=clean(left);right=clean(right);
    const gain=this.params,loop=this.feedback;
    this.inputHigh=normal(this.highPole*this.inputHigh+(1-this.highPole)*(left+right));
    const low=(this.inputHigh-this.inputLow)*this.lowPole;
    // The mono input averages the all-pass subtraction when low cut is active.
    const input=this.lowPole===0?this.inputHigh:(this.inputHigh-this.inputLow-low)*.5;
    this.inputLow=normal(this.inputLow+2*low);
    let sample=this.diffuse(0,input,this.diffuseIn);
    for(let i=1;i<4;i++)sample=this.diffuse(i,sample,this.diffuseIn);
    this.predelay[this.preIndex]=sample;
    const at=this.preIndex-this.preSamples;
    sample=this.predelay[at<0?at+this.predelay.length:at];
    if(++this.preIndex===this.predelay.length)this.preIndex=0;
    const a=sample+loop*this.buffers[11][this.positions[11]];
    this.dampedL=normal(this.dampPole*this.dampedL+(1-this.dampPole)*a);
    this.tank(4,this.dampedL);
    // The right tank reads the left line after that line has advanced.
    const b=sample+loop*this.buffers[7][this.positions[7]];
    this.dampedR=normal(this.dampPole*this.dampedR+(1-this.dampPole)*b);
    this.tank(8,this.dampedR);
    this.output[0]=left*gain.dry+this.wet(0)*gain.wetLevel;
    this.output[1]=right*gain.dry+this.wet(1)*gain.wetLevel;
    return this.output;
  }
}
