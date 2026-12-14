// Independent, bounded FIR helpers. Coefficients are calculated from public
// windowed-sinc mathematics; these are not native Maximus impulse responses.
const finite=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));
const factorValue=value=>[1,2,4,8].includes(Number(value))?Number(value):1;
const rateValue=value=>clamp(finite(value,48000),8000,384000);

function lowpass(taps,cutoff){
  const result=new Float64Array(taps),middle=(taps-1)/2;let sum=0;
  for(let i=0;i<taps;i++){
    const x=i-middle,window=.42-.5*Math.cos(2*Math.PI*i/(taps-1))+.08*Math.cos(4*Math.PI*i/(taps-1));
    const value=(x===0?2*cutoff:Math.sin(2*Math.PI*cutoff*x)/(Math.PI*x))*window;
    result[i]=value;sum+=value;
  }
  for(let i=0;i<taps;i++)result[i]/=sum;
  return result;
}

export function oversamplingLatencySamples(factor=1){return factorValue(factor)===1?0:32;}

// Delay is an integer multiple of alignment, so an oversampled core still has
// an integer base-rate group delay. Aperture is about 2 ms, capped at 257 taps.
export function linearPhaseLatencySamples(rate=48000,alignment=1){
  const step=clamp(Math.round(finite(alignment,1)),1,128),maximum=Math.floor(128/step)*step;
  return clamp(Math.round(rateValue(rate)*.002/step)*step,step,maximum);
}

export class OversampledStereo {
  constructor(factor=1,processHighRate=null){
    this.factor=factorValue(factor);
    this.identityPair=processHighRate===null?new Float64Array(2):null;
    if(processHighRate===null)processHighRate=(l,r)=>{this.identityPair[0]=l;this.identityPair[1]=r;return this.identityPair;};
    if(typeof processHighRate!=='function')throw new TypeError('Oversampling requires a stereo process callback.');
    this.processHighRate=processHighRate;this.output=new Float64Array(2);
    this.latencySamples=oversamplingLatencySamples(this.factor);this.memoryBytes=this.output.byteLength+(this.identityPair?.byteLength||0);
    this.basePosition=this.highPosition=0;
    if(this.factor===1)return;
    this.baseLength=33;this.highLength=32*this.factor+1;this.highMiddle=(this.highLength-1)/2;
    this.baseLeft=new Float64Array(this.baseLength);this.baseRight=new Float64Array(this.baseLength);
    this.highLeft=new Float64Array(this.highLength);this.highRight=new Float64Array(this.highLength);
    const filter=lowpass(this.highLength,.45/this.factor);
    this.phases=Array.from({length:this.factor},(_,phase)=>{
      const values=new Float64Array(Math.floor((filter.length-1-phase)/this.factor)+1);let sum=0;
      for(let i=0;i<values.length;i++){values[i]=filter[i*this.factor+phase];sum+=values[i];}
      // Exact per-phase DC normalization prevents a constant signal acquiring
      // a small phase-dependent ripple before nonlinear processing.
      for(let i=0;i<values.length;i++)values[i]/=sum;
      return values;
    });
    this.downHalf=filter.slice(0,this.highMiddle+1);
    this.memoryBytes+=[this.baseLeft,this.baseRight,this.highLeft,this.highRight,this.downHalf,...this.phases]
      .reduce((sum,array)=>sum+array.byteLength,0);
  }
  reset(){
    this.basePosition=this.highPosition=0;this.output.fill(0);
    if(this.factor!==1){this.baseLeft.fill(0);this.baseRight.fill(0);this.highLeft.fill(0);this.highRight.fill(0);}
  }
  process(left,right){
    left=finite(left,0);right=finite(right,0);
    if(this.factor===1){
      const pair=this.processHighRate(left,right);this.output[0]=finite(pair?.[0],0);this.output[1]=finite(pair?.[1],0);return this.output;
    }
    this.baseLeft[this.basePosition]=left;this.baseRight[this.basePosition]=right;
    for(let phase=0;phase<this.factor;phase++){
      const weights=this.phases[phase];let l=0,r=0,index=this.basePosition;
      for(let i=0;i<weights.length;i++){
        l+=weights[i]*this.baseLeft[index];r+=weights[i]*this.baseRight[index];
        if(--index<0)index=this.baseLength-1;
      }
      const pair=this.processHighRate(l,r),position=this.highPosition;
      this.highLeft[position]=finite(pair?.[0],0);this.highRight[position]=finite(pair?.[1],0);
      if(phase===0){
        l=r=0;let a=position,b=position+1;if(b===this.highLength)b=0;
        for(let i=0;i<this.highMiddle;i++){
          const weight=this.downHalf[i];
          l+=weight*(this.highLeft[a]+this.highLeft[b]);r+=weight*(this.highRight[a]+this.highRight[b]);
          if(--a<0)a=this.highLength-1;if(++b===this.highLength)b=0;
        }
        const center=this.downHalf[this.highMiddle];
        this.output[0]=finite(l+center*this.highLeft[a],0);this.output[1]=finite(r+center*this.highRight[a],0);
      }
      if(++this.highPosition===this.highLength)this.highPosition=0;
    }
    if(++this.basePosition===this.baseLength)this.basePosition=0;
    return this.output;
  }
}

export class LinearPhaseSplit {
  constructor(rate=48000,lowHz=200,highHz=3000,lowSlopeDb=12,highSlopeDb=12,alignment=1){
    this.rate=rateValue(rate);this.latencySamples=linearPhaseLatencySamples(this.rate,alignment);
    this.length=this.latencySamples*2+1;this.position=0;
    this.left=new Float64Array(this.length);this.right=new Float64Array(this.length);this.output=new Float64Array(8);
    this.lowHalf=new Float64Array(this.latencySamples+1);this.highHalf=new Float64Array(this.latencySamples+1);
    this.memoryBytes=[this.left,this.right,this.output,this.lowHalf,this.highHalf].reduce((sum,a)=>sum+a.byteLength,0);
    this.setParams(lowHz,highHz,lowSlopeDb,highSlopeDb);
  }
  setParams(lowHz=200,highHz=3000,lowSlopeDb=12,highSlopeDb=12){
    const low=clamp(finite(lowHz,200),10,this.rate*.45),high=clamp(finite(highHz,3000),low,this.rate*.49);
    this.lowHz=low;this.highHz=high;this.lowSlopeDb=Number(lowSlopeDb)===24?24:12;this.highSlopeDb=Number(highSlopeDb)===24?24:12;
    // The slope presets select two finite apertures. They approximate crossover
    // transition sharpness, not an exact analogue dB/oct asymptote or FL FIR.
    for(const [destination,frequency,slope] of [[this.lowHalf,low,this.lowSlopeDb],[this.highHalf,high,this.highSlopeDb]]){
      const half=slope===24?this.latencySamples:Math.max(1,Math.round(this.latencySamples/2));
      const weights=lowpass(half*2+1,frequency/this.rate),offset=this.latencySamples-half;
      destination.fill(0);for(let i=offset;i<=this.latencySamples;i++)destination[i]=weights[i-offset];
    }
  }
  reset(){this.position=0;this.left.fill(0);this.right.fill(0);this.output.fill(0);}
  process(left,right){
    const position=this.position;this.left[position]=finite(left,0);this.right[position]=finite(right,0);
    let loL=0,loR=0,upperL=0,upperR=0,a=position,b=position+1;if(b===this.length)b=0;
    for(let i=0;i<this.latencySamples;i++){
      const l=this.left[a]+this.left[b],r=this.right[a]+this.right[b];
      loL+=this.lowHalf[i]*l;loR+=this.lowHalf[i]*r;upperL+=this.highHalf[i]*l;upperR+=this.highHalf[i]*r;
      if(--a<0)a=this.length-1;if(++b===this.length)b=0;
    }
    const dryL=this.left[a],dryR=this.right[a];
    loL+=this.lowHalf[this.latencySamples]*dryL;loR+=this.lowHalf[this.latencySamples]*dryR;
    upperL+=this.highHalf[this.latencySamples]*dryL;upperR+=this.highHalf[this.latencySamples]*dryR;
    const out=this.output;out[0]=loL;out[1]=loR;out[2]=upperL-loL;out[3]=upperR-loR;
    out[4]=dryL-upperL;out[5]=dryR-upperR;out[6]=dryL;out[7]=dryR;
    if(++this.position===this.length)this.position=0;return out;
  }
}
