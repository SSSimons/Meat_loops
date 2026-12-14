// Independent two-state Fast LP reconstruction. No host, file or device API.
const finite=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const f32=Math.fround,LOG=f32(Math.log(601)),SCALE=f32(1/600);
export function normalizeFastLP(effect){
  if(!effect||!finite(effect.cutoff,0,1)||!finite(effect.resonance,0,1))return null;
  return {...effect,type:'fastLP',implementationStatus:'partial',approximate:true};
}
function exponential(value){
  if(value>=1)return 1;if(value<=0)return 0;
  return f32(Math.expm1(f32(value*LOG))*SCALE);
}
export function fastLPCoefficients(cutoff,resonance){
  if(!finite(cutoff,0,1)||!finite(resonance,0,1))throw new RangeError('Invalid Fast LP controls');
  return {frequency:frequencyCoefficient(cutoff),resonance:resonanceCoefficient(resonance)};
}
function frequencyCoefficient(cutoff){return exponential(f32(f32(cutoff+f32(1/63))*f32(63/64)));}
function resonanceCoefficient(resonance){const q=f32(resonance*.625);return q<=0?0:f32(1-exponential(f32(1-q)));}
export const fastLPMemoryBytes=()=>48;
export const fastLPLatencySamples=()=>0;
export function fastLPTailSeconds(effect,sampleRate=8000){
  const p=normalizeFastLP(effect);if(!p)throw new TypeError('Unsupported Fast LP state');
  if(!finite(sampleRate,8000,384000))throw new RangeError('Invalid Fast LP sample rate');
  const c=fastLPCoefficients(p.cutoff,p.resonance),sum=1+c.resonance-c.frequency;
  const discriminant=sum*sum-4*c.resonance;
  const pole=discriminant<0?Math.sqrt(c.resonance):Math.max(Math.abs((sum+Math.sqrt(discriminant))/2),Math.abs((sum-Math.sqrt(discriminant))/2));
  return pole<=0?0:Math.min(8,Math.log(1e-5)/Math.log(Math.min(.9999999,pole))/sampleRate);
}
export class FastLPKernel{
  constructor(effect,sampleRate=48000){
    const p=normalizeFastLP(effect);if(!p)throw new TypeError('Unsupported Fast LP state');
    if(!finite(sampleRate,8000,384000))throw new RangeError('Invalid Fast LP sample rate');
    this.sampleRate=sampleRate;this.state=new Float64Array(4);this.output=new Float64Array(2);
    this.cutoff=NaN;this.resonance=NaN;this.setControls(p.cutoff,p.resonance);
  }
  setControls(cutoff,resonance){
    if(cutoff===this.cutoff&&resonance===this.resonance)return;
    if(!finite(cutoff,0,1)||!finite(resonance,0,1))throw new RangeError('Invalid Fast LP controls');
    this.cutoff=cutoff;this.resonance=resonance;this.frequency=frequencyCoefficient(cutoff);this.feedback=resonanceCoefficient(resonance);
  }
  process(left,right=left){
    const l=Number.isFinite(left)?left:0,r=Number.isFinite(right)?right:0,s=this.state,o=this.output;
    if(this.frequency===1&&this.feedback===0){s[0]=l;s[2]=r;s[1]=s[3]=0;o[0]=l;o[1]=r;return o;}
    // Two integrator states per channel: native stationary recurrence recovered
    // from x87 stack operations, implemented independently in float64.
    for(let ch=0;ch<2;ch++){
      const i=ch*2,input=ch?r:l;
      let velocity=s[i+1]+(input-s[i])*this.frequency,level=s[i]+velocity;
      velocity*=this.feedback;
      if(Math.abs(level)<1e-30)level=0;if(Math.abs(velocity)<1e-30)velocity=0;
      if(!Number.isFinite(level)||!Number.isFinite(velocity))throw new RangeError('Nonfinite Fast LP output');
      s[i]=level;s[i+1]=velocity;o[ch]=level;
    }
    return o;
  }
  reset(){this.state.fill(0);this.output.fill(0);}
}
