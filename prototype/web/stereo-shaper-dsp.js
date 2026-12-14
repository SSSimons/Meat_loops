// Pure PCM matrix, one-channel delay and all-pass; no host, files or devices.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
function rate(sr){if(!finite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid Stereo Shaper sample rate');return sr;}
function roundEven(x){const n=Math.floor(x),f=x-n;return f===.5?n+(n%2):Math.round(x);}
export function normalizeStereoShaper(e){
  const enhancer=e?.type==='stereoEnhancer',matrixLimit=enhancer?24:4;
  if(!e||!Array.isArray(e.matrix)||e.matrix.length!==4||e.matrix.some(v=>!finite(v)||Math.abs(v)>matrixLimit)||
    !finite(e.delaySeconds)||e.delaySeconds<0||e.delaySeconds>.5+1e-12||![0,1].includes(e.delayChannel)||typeof e.postMatrix!=='boolean')return null;
  const phaseHz=e.phaseHz??0,phaseChannel=e.phaseChannel??1;
  if(!finite(phaseHz)||(phaseHz!==0&&(enhancer||phaseHz<10||phaseHz>22000))||![0,1].includes(phaseChannel))return null;
  return {...e,type:enhancer?'stereoEnhancer':'stereoShaper',matrix:[...e.matrix],phaseHz,phaseChannel,approximate:true,implementationStatus:'partial'};
}
export function stereoShaperDelayFrames(e,sr){
  const p=normalizeStereoShaper(e);if(!p)throw new TypeError('Unsupported Stereo Shaper profile');
  return roundEven(Math.fround(Math.fround(p.delaySeconds*100000)*Math.fround(rate(sr)/100000)));
}
export const stereoShaperMemoryBytes=(e,sr)=>stereoShaperDelayFrames(e,sr)*4+16+(normalizeStereoShaper(e).phaseHz?16:0);
export function stereoShaperTailSeconds(e,sr=48000){
  const delay=stereoShaperDelayFrames(e,sr)/sr,p=normalizeStereoShaper(e);
  if(!p.phaseHz)return delay;
  const t=Math.tan(Math.PI*Math.min(p.phaseHz,sr*.45)/sr),pole=Math.abs((1-t)/(1+t));
  return delay+Math.ceil(32/Math.max(1e-12,-Math.log(pole)))/sr;
}
export class StereoShaperKernel{
  constructor(effect,sampleRate=48000){
    this.effect=normalizeStereoShaper(effect);if(!this.effect)throw new TypeError('Unsupported Stereo Shaper profile');
    this.sampleRate=rate(sampleRate);this.ring=new Float32Array(stereoShaperDelayFrames(this.effect,this.sampleRate));this.output=new Float64Array(2);this.position=0;
    if(this.effect.phaseHz){
      // Static coefficient topology: second-order all-pass with Q=.5.
      // Clamp below Nyquist at low host rates; native coefficient rounding differs.
      const w=2*Math.PI*Math.min(this.effect.phaseHz,sampleRate*.45)/sampleRate,a=Math.sin(w);
      this.a1=-2*Math.cos(w)/(1+a);this.a2=(1-a)/(1+a);this.phaseState=new Float64Array(2);
    }
  }
  process(left,right=left){
    if(!finite(left)||!finite(right))throw new RangeError('Nonfinite Stereo Shaper input');
    const e=this.effect,m=e.matrix;let l=left,r=right;
    if(e.postMatrix){l=left*m[0]+right*m[1];r=left*m[2]+right*m[3];}
    if(this.ring.length){const delayed=this.ring[this.position];this.ring[this.position]=e.delayChannel?r:l;
      if(e.delayChannel)r=delayed;else l=delayed;this.position=(this.position+1)%this.ring.length;}
    if(this.phaseState){const x=e.phaseChannel?r:l,s=this.phaseState,y=this.a2*x+s[0];
      s[0]=this.a1*x-this.a1*y+s[1];s[1]=x-this.a2*y;
      if(e.phaseChannel)r=y;else l=y;}
    this.output[0]=e.postMatrix?l:l*m[0]+r*m[1];this.output[1]=e.postMatrix?r:l*m[2]+r*m[3];return this.output;
  }
  reset(){this.ring.fill(0);this.output.fill(0);this.phaseState?.fill(0);this.position=0;}
}
