const inRange=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;

export function normalizeEquo(effect){
  if(!Array.isArray(effect?.bands)||effect.bands.length!==31||
    !effect.bands.every(gain=>inRange(gain,-4,16))||
    !inRange(effect.bandwidth,.1,4)||!inRange(effect.outputGain,0,12))return null;
  return {...effect,type:'equo',drySum:effect.drySum===true,internalBypass:effect.internalBypass===true};
}

export function equoCoefficients(bandwidth,sampleRate,doubleRate=false){
  return Array.from({length:31},(_,index)=>{
    const frequency=20*2**(index/3);
    if(frequency>=sampleRate*.499)return null;
    const oversampled=doubleRate&&frequency>11050;
    const w=2*Math.PI*frequency/(oversampled?2*sampleRate:sampleRate);
    const sin=Math.sin(w);
    const alpha=sin*Math.sinh(Math.min(12,Math.LN2/2*bandwidth/3*w/sin));
    const a0=1+alpha;
    return {b:alpha/a0,a1:-2*Math.cos(w)/a0,a2:(1-alpha)/a0,oversampled};
  });
}

function processBand(band,left,right){
  const xl=band.b*left,xr=band.b*right;
  const yl=xl+band.l1,yr=xr+band.r1;
  band.l1=band.l2-band.a1*yl;
  band.r1=band.r2-band.a1*yr;
  band.l2=-xl-band.a2*yl;
  band.r2=-xr-band.a2*yr;
  band.left=yl;band.right=yr;
}

// Parallel constant-peak bandpasses. The dry-sum mode adds only the
// difference from a neutral filter bank so a flat curve remains transparent.
export class EquoKernel{
  constructor(effect,sampleRate=48000){
    this.p=normalizeEquo(effect);
    if(!this.p||!inRange(sampleRate,8000,384000))throw new RangeError('Invalid EQUO state or sample rate');
    const scale=10**(-3/20)/this.p.bandwidth;
    this.bands=equoCoefficients(this.p.bandwidth,sampleRate,this.p.upperBandResponse==='double-rate').flatMap((coeff,index)=>{
      const gain=(this.p.bands[index]-(this.p.drySum?1:0))*scale;
      return coeff&&gain!==0?[{...coeff,gain,l1:0,l2:0,r1:0,r2:0,left:0,right:0}]:[];
    });
    this.output=new Float64Array(2);
    this.lastLeft=this.lastRight=0;
  }
  reset(){
    for(const b of this.bands)b.l1=b.l2=b.r1=b.r2=0;
    this.lastLeft=this.lastRight=0;
    this.output.fill(0);
  }
  process(left,right=left){
    left=Number.isFinite(left)?left:0;
    right=Number.isFinite(right)?right:0;
    const {p,output}=this;
    if(p.internalBypass){
      output[0]=left*p.outputGain;
      output[1]=right*p.outputGain;
      return output;
    }
    let sumL=p.drySum?left:0,sumR=p.drySum?right:0;
    const halfL=(this.lastLeft+left)*.5,halfR=(this.lastRight+right)*.5;
    this.lastLeft=left;this.lastRight=right;
    for(const band of this.bands){
      if(band.oversampled)processBand(band,halfL,halfR);
      processBand(band,left,right);
      sumL+=band.left*band.gain;
      sumR+=band.right*band.gain;
    }
    output[0]=sumL*p.outputGain;
    output[1]=sumR*p.outputGain;
    return output;
  }
}
