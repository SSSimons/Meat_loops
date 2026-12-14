export function normalizePanomatic(effect={}){
  const p={pan:effect.pan??0,gain:effect.gain??1,lfoAmount:effect.lfoAmount??0,lfoRateHz:effect.lfoRateHz??1};
  if(Object.values(p).some(x=>!Number.isFinite(x))||Math.abs(p.pan)>1||p.gain<0||p.gain>12||
    p.lfoAmount<0||p.lfoAmount>1||p.lfoRateHz<=0||p.lfoRateHz>44100||
    (effect.lfoShape??'sine')!=='sine'||(effect.lfoMode??'pan')!=='pan')return null;
  return {...effect,...p,type:'panomatic',lfoShape:'sine',lfoMode:'pan',approximate:true,implementationStatus:'partial'};
}
export class PanomaticKernel{
  constructor(effect={},sampleRate=48000){
    this.effect=normalizePanomatic(effect);if(!this.effect)throw new TypeError('Unsupported PanOMatic profile');
    if(typeof sampleRate!=='number'||!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>384000)throw new RangeError('Unsupported PanOMatic sample rate');
    this.sampleRate=sampleRate;this.phase=0;this.output=new Float64Array(2);
  }
  reset(timeSeconds=0){if(!Number.isFinite(timeSeconds)||timeSeconds<0)throw new RangeError('Invalid PanOMatic seek time');this.phase=(timeSeconds*this.effect.lfoRateHz)%1;this.output.fill(0);}
  process(left,right){
    if(!Number.isFinite(left)||!Number.isFinite(right))throw new RangeError('Non-finite PanOMatic input');
    const e=this.effect,p=Math.max(-1,Math.min(1,e.pan+Math.sin(this.phase*2*Math.PI)*e.lfoAmount)),g=e.gain,out=this.output;
    this.phase=(this.phase+e.lfoRateHz/this.sampleRate)%1;
    if(p>=0){out[0]=left*(1-p)*g;out[1]=(right*(1-p*.5)+left*p*.5)*g;}
    else{out[0]=(left*(1+p*.5)-right*p*.5)*g;out[1]=right*(1+p)*g;}
    return out;
  }
}
