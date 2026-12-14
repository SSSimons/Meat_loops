// Independent stereo multivoice delay. Static numerical laws: research/flangus_20261024.
// No proprietary code, host, files or audio devices are used by this PCM kernel.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const finite=(x,fallback=0)=>typeof x==='number'&&Number.isFinite(x)?x:fallback;
const f=Math.fround, HALF=2147483648, STRIDE=9, MAX_VOICES=18;
const VOICE_FACTORS=[.967,1.039,1.021,.1013,.977,1.033,.997,.971,1.061,.947,
  1.031,.1009,1.063,.953,.991,1.049,.983,1.051,1.019,1.069];
export const FLANGUS_CONTROLS=Object.freeze({order:[1,9],depth:[0,1],speed:[0,1],
  delay:[0,1],spread:[0,1],cross:[-1,1],dryGain:[-1,1],wetGain:[-1,1]});
export function normalizeFlangus(effect={}){
  const n=(name,fallback)=>clamp(finite(effect[name],fallback),...FLANGUS_CONTROLS[name]);
  return {...effect,type:'flangus',order:Math.round(n('order',4)),depth:n('depth',1),
    speed:n('speed',1),delay:n('delay',0),spread:n('spread',0),cross:n('cross',1),
    dryGain:n('dryGain',1),wetGain:n('wetGain',1),approximate:true,
    implementation:'independent-stereo-multivoice-polynomial-delay',
    fidelity:'static-laws-no-native-pcm-parity'};
}
function rate(x){
  if(typeof x!=='number'||!Number.isFinite(x)||x<8000||x>384000)
    throw new RangeError('Flangus sample rate must be finite and between 8000 and 384000 Hz');
  return x;
}
// Bounded allocation covers every depth/delay/spread/order without resizing live.
const ringLength=sampleRate=>Math.ceil(rate(sampleRate)*.151)+32;
export function flangusMemoryBytes(_effect={},sampleRate=48000){
  return 2*ringLength(sampleRate)*4+(MAX_VOICES*STRIDE+2)*8;
}
export function flangusTailSeconds(){return .151;}
export function flangusRoundEven(x){
  const lo=Math.floor(x),fraction=x-lo;
  return fraction===.5?(lo%2===0?lo:lo+1):Math.round(x);
}
function configure(p,sampleRate,voices){
  const count=2*p.order, ratio=sampleRate/44100;
  const depth=f(f(11**p.depth-1)*f(1092.5/10));
  const delay=f(f(11**p.delay-1)*441);
  const spread=f(f(1001**p.spread-1)/1000);
  const increment=HALF*500/(f(101**f(1-p.speed)-1)*75000+50000);
  const blend=(a,b)=>spread*a+(1-spread)*b;
  let gainSum=0;
  for(let i=0;i<count;i++){
    const j=i*STRIDE, right=i>=p.order;
    const mirror=right?count-i-1:i,q=f(1-f(mirror/p.order));
    const table=f(VOICE_FACTORS[i]),jitter=f(blend(f(table*table),1));
    const ampRef=f(f(depth*q)+10),amp=f(ampRef*ratio);
    const shift=f(blend(f(f(delay*q)*jitter),delay));
    const base=f(amp+Math.max(8,f(shift*ratio)));
    const step=flangusRoundEven(blend(increment*jitter/ampRef,increment/(depth+10))/ratio);
    const offset=(flangusRoundEven(f(f(f(q*spread)*HALF)/256))*256+(right?HALF:0))|0;
    const cross=f(p.cross*q);
    voices[j+1]=step;voices[j+2]=amp;voices[j+3]=base;
    voices[j+4]=right?cross:1;voices[j+5]=right?1:cross;
    voices[j+6]=right?1:0;voices[j+7]=offset;
    gainSum+=1+Math.abs(cross);
  }
  const norm=f(1-f(f(1001**f(1-f(1/gainSum))-1)/1000));
  for(let i=0;i<count;i++){
    const j=i*STRIDE;voices[j+4]=f(voices[j+4]*norm);voices[j+5]=f(voices[j+5]*norm);
    voices[j+8]=f(2*Math.sqrt(voices[j+2]));
  }
  return count;
}
// Offline inspection helper; the live path configures its preallocated storage.
export function flangusVoiceParameters(effect={},sampleRate=48000){
  const voices=new Float64Array(MAX_VOICES*STRIDE),p=normalizeFlangus(effect);
  const count=configure(p,rate(sampleRate),voices);
  return Array.from({length:count},(_,i)=>{
    const j=i*STRIDE;return {step:voices[j+1],amplitude:voices[j+2],baseDelay:voices[j+3],
      leftGain:voices[j+4],rightGain:voices[j+5],sourceChannel:voices[j+6],phaseOffset:voices[j+7]};
  });
}
export class FlangusKernel{
  constructor(effect={},sampleRate=48000){
    this.sampleRate=rate(sampleRate);this.params=normalizeFlangus(effect);
    this.left=new Float32Array(ringLength(this.sampleRate));
    this.right=new Float32Array(this.left.length);
    this.voices=new Float64Array(MAX_VOICES*STRIDE);this.output=new Float64Array(2);
    this.voiceCount=configure(this.params,this.sampleRate,this.voices);this.reset();
  }
  setControl(name,value){
    const range=FLANGUS_CONTROLS[name];
    if(!range||!Number.isFinite(value))return false;
    value=clamp(value,...range);if(name==='order')value=Math.round(value);
    if(this.params[name]===value)return true;
    const oldCount=this.voiceCount;this.params[name]=value;
    if(name!=='dryGain'&&name!=='wetGain'){
      this.voiceCount=configure(this.params,this.sampleRate,this.voices);
      for(let i=oldCount;i<this.voiceCount;i++)this.voices[i*STRIDE]=this.voices[i*STRIDE+7];
    }
    return true;
  }
  reset(){
    this.left.fill(0);this.right.fill(0);this.output.fill(0);this.position=0;
    for(let i=0;i<MAX_VOICES;i++)this.voices[i*STRIDE]=this.voices[i*STRIDE+7];
    return this;
  }
  // Host may skip the zero-filled delay reads only before any nonzero input.
  // Integer phase advancement keeps the first audible sample unchanged.
  advanceInitialSilence(frames){
    for(let i=0;i<this.voiceCount;i++){const j=i*STRIDE;this.voices[j]=(this.voices[j]+this.voices[j+1]*frames)|0;}
    this.position=(this.position+frames)%this.left.length;
    this.output[0]=this.output[1]=0*this.params.dryGain+0*this.params.wetGain;
    return this.output;
  }
  process(left,right){
    left=finite(left);right=finite(right);
    const position=this.position,length=this.left.length,v=this.voices;
    this.left[position]=left;this.right[position]=right;
    let outL=0,outR=0;
    for(let i=0;i<this.voiceCount;i++){
      const j=i*STRIDE,shape=v[j+8];
      const t=f(Math.abs(f(f(v[j])*f(shape/HALF)))-f(shape*.5));
      const delay=f(t*(shape-Math.abs(t))+v[j+3]);
      const n=flangusRoundEven(delay),fraction=f(delay-n);
      let a=position-n;a%=length;if(a<0)a+=length;
      const b=a===0?length-1:a-1,ring=v[j+6]?this.right:this.left;
      const sample=f(ring[a]+fraction*f(ring[b]-ring[a]));
      outL+=sample*v[j+4];outR+=sample*v[j+5];
      v[j]=(v[j]+v[j+1])|0;
    }
    this.position=position+1===length?0:position+1;
    this.output[0]=left*this.params.dryGain+outL*this.params.wetGain;
    this.output[1]=right*this.params.dryGain+outR*this.params.wetGain;
    return this.output;
  }
}
