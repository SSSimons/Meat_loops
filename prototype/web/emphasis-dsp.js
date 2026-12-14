import {oversamplingFir} from './waveshaper-dsp.js';

const inRange=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const samplePair=length=>[new Float64Array(length),new Float64Array(length)];
const cleanSlopeLogScale=.41703239;
const cleanDetectorInterval=128;

function cleanDetectorGain(peak,threshold,slope){
  if(peak<=threshold)return 1;
  return (threshold+(peak-threshold)*slope)/peak;
}

export function normalizeEmphasis(effect){
  if(!effect||effect.mode!=='versatile'||!inRange(effect.inputGainDb,0,24)||
    !inRange(effect.outputGain,0,1)||![effect.amount,effect.link,effect.hardness].every(x=>inRange(x,0,1))||
    !Number.isInteger(effect.envelopeOrder)||!inRange(effect.envelopeOrder,1,4)||
    !inRange(effect.lookaheadMs??0,0,50)||![1,2,4,8,16].includes(effect.sourceOversampling??1))return null;
  return {...effect,type:'emphasis',midSide:effect.midSide===true,internalBypass:effect.internalBypass===true};
}

function processingFactor(effect,rate){
  if(!effect.lookaheadMs)return 1;
  let factor=effect.sourceOversampling??1;
  while(factor>1&&rate*factor>192000)factor/=2;
  return factor;
}
export function emphasisLatencySamples(effect,rate){
  const delay=Math.floor(rate*(effect.lookaheadMs??0)/1000);
  return delay+(processingFactor(effect,rate)>1?12:0);
}
export function emphasisMemoryBytes(effect,rate){
  const factor=processingFactor(effect,rate),delay=emphasisLatencySamples(effect,rate);
  return 256+16*(delay*factor+16+12*factor)+8*(12*factor+1);
}

export class EmphasisKernel{
  constructor(effect,sampleRate=48000){
    this.p=normalizeEmphasis(effect);
    if(!this.p||!inRange(sampleRate,8000,384000))throw new RangeError('Invalid Emphasis state or sample rate');
    const p=this.p;
    this.factor=processingFactor(p,sampleRate);
    this.latencySamples=emphasisLatencySamples(p,sampleRate);
    const rate=sampleRate*this.factor;
    this.inputGain=10**(p.inputGainDb/20);
    this.fastPole=Math.exp(-1/(rate*(.007-.005*p.hardness)));
    this.slowPole=Math.exp(-1/(rate*(.024+.012*p.envelopeOrder)));
    this.release=Math.exp(-1/(rate*.065));
    this.lookahead=Math.floor(sampleRate*(p.lookaheadMs??0)/1000)*this.factor;
    this.preview=Math.min(this.lookahead,Math.ceil(rate*.008));
    this.delay=samplePair(p.internalBypass?this.latencySamples+1:this.lookahead+1);
    this.detectorGain=new Float64Array([1,1]);
    if(this.factor>1&&!p.internalBypass){
      this.taps=oversamplingFir(this.factor);
      this.inputHistory=samplePair(13);
      this.outputHistory=samplePair(this.taps.length);
    }
    this.fast=new Float64Array(2);
    this.slow=new Float64Array(2);
    this.cleanDetector=p.version===8&&this.lookahead>0;
    if(this.cleanDetector){
      this.cleanLow=new Float64Array(2);
      this.cleanPower=new Float64Array(2);
      this.cleanHighPower=new Float64Array(2);
      this.cleanLowStep=1-Math.exp(-2*Math.PI*320/rate);
      this.cleanPowerStep=1-Math.exp(-2*Math.PI*5/rate);
      this.cleanDriveFactor=(24-p.inputGainDb)/24;
    }
    this.output=new Float64Array(2);
    this.reset();
  }
  reset(){
    this.fast.fill(0);
    this.slow.fill(0);
    this.output.fill(0);
    this.detectorGain.fill(1);
    if(this.cleanDetector){
      this.cleanLow.fill(0);
      this.cleanPower.fill(0);
      this.cleanHighPower.fill(0);
      this.cleanSamples=0;
      this.cleanSlope=1;
      this.cleanThreshold=this.inputGain;
    }
    for(const buffer of [...this.delay,...(this.inputHistory??[]),...(this.outputHistory??[])])buffer.fill(0);
    this.position=this.inputPosition=this.outputPosition=0;
    this.limiterGain=1;
  }
  shape(value,channel){
    const level=Math.abs(value),p=this.p;
    const fast=this.fast[channel]=level+(this.fast[channel]-level)*this.fastPole;
    const slow=this.slow[channel]=level+(this.slow[channel]-level)*this.slowPole;
    const onset=Math.max(0,fast-slow)/Math.max(.04,fast+slow);
    return value*(1+p.amount*(.45+.35*p.hardness)*onset);
  }
  updateCleanDetector(left,right){
    for(let i=0;i<2;i++){
      const input=i===0?left:right;
      this.cleanLow[i]+=(input-this.cleanLow[i])*this.cleanLowStep;
      const high=input-this.cleanLow[i];
      this.cleanPower[i]+=(input*input-this.cleanPower[i])*this.cleanPowerStep;
      this.cleanHighPower[i]+=(high*high-this.cleanHighPower[i])*this.cleanPowerStep;
    }
    if(++this.cleanSamples!==cleanDetectorInterval)return;
    this.cleanSamples=0;
    // Versatile adapts the clean stage from the ratio of total to high-passed power.
    let feature=0;
    for(let i=0;i<2;i++){
      const ratio=Math.sqrt(this.cleanPower[i])/Math.max(1.19e-7,Math.sqrt(this.cleanHighPower[i]));
      feature=Math.max(feature,Math.tanh(10*(1-Math.tanh(ratio))));
    }
    this.cleanSlope=1-cleanSlopeLogScale*Math.log1p(10*Math.sqrt(Math.sqrt(feature)*this.cleanDriveFactor));
    this.cleanThreshold=1+(this.inputGain-1)*this.cleanSlope;
  }
  sample(left,right){
    const p=this.p,out=this.output;
    if(this.cleanDetector)this.updateCleanDetector(left,right);
    left*=this.inputGain;
    right*=this.inputGain;
    let a=p.midSide?(left+right)*.5:left,b=p.midSide?(left-right)*.5:right;
    if(this.lookahead){
      const [first,second]=this.delay,n=first.length;
      first[this.position]=a;second[this.position]=b;
      this.position=(this.position+1)%n;
      const preview=(this.position+this.preview)%n;
      const peakA=Math.abs(first[preview]),peakB=Math.abs(second[preview]),peak=Math.max(peakA,peakB);
      // Linking blends detector peaks before the nonlinear gain law.
      const linkedA=peakA+(peak-peakA)*p.link,linkedB=peakB+(peak-peakB)*p.link;
      for(let i=0;i<2;i++){
        const peak=i===0?linkedA:linkedB,last=this.detectorGain[i];
        const target=this.cleanDetector?cleanDetectorGain(peak,this.cleanThreshold,this.cleanSlope):1/Math.max(1,peak);
        this.detectorGain[i]=target<last?target:target+(last-target)*this.release;
      }
      a=this.shape(first[this.position],0)*this.detectorGain[0];
      b=this.shape(second[this.position],1)*this.detectorGain[1];
    }else{
      a=this.shape(a,0);b=this.shape(b,1);
    }
    const wetL=p.midSide?a+b:a,wetR=p.midSide?a-b:b;
    if(this.lookahead){
      // The detector already holds gain reduction after a peak. The output
      // ceiling only catches overshoot from shaping and M/S recombination.
      const ceilingGain=p.outputGain/Math.max(1,Math.abs(wetL),Math.abs(wetR));
      out[0]=wetL*ceilingGain;out[1]=wetR*ceilingGain;
      return out;
    }
    const limitL=1/Math.max(1,Math.abs(wetL)),limitR=1/Math.max(1,Math.abs(wetR));
    const limit=Math.min(limitL,limitR);
    this.limiterGain=limit<this.limiterGain?limit:limit+(this.limiterGain-limit)*this.release;
    out[0]=wetL*(limitL+(this.limiterGain-limitL)*p.link)*p.outputGain;
    out[1]=wetR*(limitR+(this.limiterGain-limitR)*p.link)*p.outputGain;
    return out;
  }
  process(left,right=left){
    left=Number.isFinite(left)?left:0;
    right=Number.isFinite(right)?right:0;
    if(this.p.internalBypass){
      const [l,r]=this.delay;
      l[this.position]=left;r[this.position]=right;this.position=(this.position+1)%l.length;
      this.output[0]=l[this.position];this.output[1]=r[this.position];return this.output;
    }
    const factor=this.factor;
    if(factor===1)return this.sample(left,right);
    const taps=this.taps,n=taps.length;
    const [inL,inR]=this.inputHistory,[outL,outR]=this.outputHistory;
    inL[this.inputPosition]=left;inR[this.inputPosition]=right;
    for(let phase=0;phase<factor;phase++){
      let l=0,r=0,read=this.inputPosition;
      for(let tap=phase;tap<n;tap+=factor){
        l+=inL[read]*taps[tap];r+=inR[read]*taps[tap];
        if(--read<0)read=12;
      }
      const sample=this.sample(l*factor,r*factor),write=(this.outputPosition+phase)%n;
      outL[write]=sample[0];outR[write]=sample[1];
    }
    let l=0,r=0,read=this.outputPosition;
    for(const tap of taps){
      l+=outL[read]*tap;r+=outR[read]*tap;
      if(--read<0)read=n-1;
    }
    this.inputPosition=(this.inputPosition+1)%13;
    this.outputPosition=(this.outputPosition+factor)%n;
    const ceiling=this.p.outputGain;
    this.output[0]=Math.max(-ceiling,Math.min(ceiling,l));
    this.output[1]=Math.max(-ceiling,Math.min(ceiling,r));
    return this.output;
  }
}
