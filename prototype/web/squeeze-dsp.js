const inRange=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const filters=['lowpass','highpass','bandpass','notch','peak'];
export function normalizeSqueeze(effect){
  if(!effect||!inRange(effect.steps,1,32768)||!inRange(effect.outputGain,0,1.3)||
    !inRange(effect.mix,0,1)||!inRange(effect.cutoff,0,1)||!inRange(effect.resonance,0,1)||
    !inRange(effect.impactSeconds,0,1)||!inRange(effect.preserveSeconds,0,1)||
    !inRange(effect.punchAmount,0,1)||!filters.includes(effect.filterType))return null;
  return {...effect,type:'fruitySqueeze',filterEnabled:effect.filterEnabled===true,filterPost:effect.filterPost===true};
}

export class SqueezeKernel{
  constructor(effect,sampleRate=48000){
    this.p=normalizeSqueeze(effect);
    if(!this.p||!inRange(sampleRate,8000,384000))throw new RangeError('Invalid Squeeze state or sample rate');
    const hz=50*(sampleRate*.75/50)**this.p.cutoff;
    const f=this.filterStep=2*Math.sin(Math.PI*Math.min(.25,hz/(sampleRate*2)));
    this.damping=Math.min(2*(1-this.p.resonance**.25),2/f-.5*f,2);
    this.impact=Math.round(sampleRate*this.p.impactSeconds);
    this.preserve=Math.round(sampleRate*this.p.preserveSeconds);
    this.cycle=this.impact+this.preserve;
    this.output=new Float64Array(2);
    this.low=new Float64Array(2);
    this.band=new Float64Array(2);
    this.phase=0;
  }
  reset(){
    this.low.fill(0);
    this.band.fill(0);
    this.output.fill(0);
    this.phase=0;
  }
  filter(x,channel){
    let low=this.low[channel],band=this.band[channel],result=0;
    for(let step=0;step<2;step++){
      const notch=x-this.damping*band;
      low+=this.filterStep*band;
      const high=notch-low;
      band+=this.filterStep*high;
      switch(this.p.filterType){
        case 'lowpass':result+=low;break;
        case 'highpass':result+=high;break;
        case 'bandpass':result+=band;break;
        case 'notch':result+=notch;break;
        case 'peak':result+=low-high;break;
      }
    }
    this.low[channel]=low;
    this.band[channel]=band;
    return result*.5;
  }
  process(left,right=left){
    const p=this.p;
    const punch=this.impact>0&&this.phase>=this.preserve?p.punchAmount:1;
    for(let channel=0;channel<2;channel++){
      const input=channel?right:left;
      const dry=Number.isFinite(input)?input:0;
      let wet=p.filterEnabled&&!p.filterPost?this.filter(dry,channel):dry;
      if(p.steps<32768)wet=Math.round(wet*p.steps)/p.steps;
      wet*=punch;
      if(p.filterEnabled&&p.filterPost)wet=this.filter(wet,channel);
      this.output[channel]=(dry+(wet-dry)*p.mix)*p.outputGain;
    }
    if(this.impact>0&&++this.phase>=this.cycle)this.phase=0;
    return this.output;
  }
}
