import {valueAt} from './automation.js';

const declickThresholdSeconds=.002;
const decayForSamples=samples=>samples>0?.01**(1/Math.max(1,samples)):0;

export class MotionKernel{
  constructor(sampleRate,options){
    this.sampleRate=sampleRate;
    this.options=options;
    this.size=Math.ceil(sampleRate*options.maxSeconds)+256;
    this.buffers=[new Float32Array(this.size),new Float32Array(this.size)];
    this.output=new Float64Array(2);
    this.previous=new Float64Array(2);
    this.correction=new Float64Array(2);
    this.attack=decayForSamples(options.attackMs*sampleRate/(1000*Math.SQRT2));
    this.release=decayForSamples(options.releaseMs*sampleRate/(1000*Math.SQRT2));
    this.clickDecay=decayForSamples(options.clickReductionMs*sampleRate/1000);
    this.clickThreshold=sampleRate*declickThresholdSeconds;
    this.reset();
  }

  reset(){
    this.at=0;
    this.delay=null;
    this.gain1=this.gain2=null;
    for(const buffer of this.buffers)buffer.fill(0);
    this.previous.fill(0);
    this.correction.fill(0);
  }

  sample(left,right,beat,bpm){
    const p=this.options;
    const phase=((beat%p.cycleBeats)+p.cycleBeats)%p.cycleBeats;
    const time=valueAt(p.timeEnvelope.points,phase);
    const target=1-p.volumeMix+p.volumeMix*valueAt(p.volumeEnvelope.points,phase);
    // The gain envelope passes through two asymmetric one-poles in series.
    if(this.gain1===null){
      this.gain1=this.gain2=target;
    }else if(this.attack||this.release){
      this.gain1=target+(this.gain1-target)*(target>=this.gain1?this.attack:this.release);
      this.gain2=this.gain1+(this.gain2-this.gain1)*(this.gain1>=this.gain2?this.attack:this.release);
      if(this.gain1<1e-20)this.gain1=0;
      if(this.gain2<1e-20)this.gain2=0;
    }else{
      this.gain2=target;
    }

    const delay=Math.min(this.size-2,Math.max(0,(1-time)*p.bufferBeats*60/bpm*this.sampleRate));
    const read=(this.at-delay+this.size)%this.size;
    const a=Math.floor(read),b=(a+1)%this.size,u=read-a;
    // A change of the delay equals the read-head discontinuity after removing
    // the ordinary one-frame advance.
    const jump=this.clickDecay&&this.delay!==null&&Math.abs(delay-this.delay)>this.clickThreshold;
    for(let ch=0;ch<2;ch++){
      const input=ch===0?left:right,buffer=this.buffers[ch];
      buffer[this.at]=input;
      const delayed=buffer[a]*(1-u)+buffer[b]*u;
      if(jump)this.correction[ch]+=this.previous[ch]-delayed;
      this.previous[ch]=delayed;
      this.output[ch]=(input*(1-p.timeMix)+(delayed+this.correction[ch])*p.timeMix)*this.gain2;
      this.correction[ch]*=this.clickDecay;
      if(Math.abs(this.correction[ch])<1e-20)this.correction[ch]=0;
    }
    this.delay=delay;
    this.at=(this.at+1)%this.size;
    return this.output;
  }
}
