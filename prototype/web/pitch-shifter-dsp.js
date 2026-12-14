// Independent phase vocoder and granular overlap. No native code or devices.
import {lagrangeRing} from './reverb-dsp.js';
const valid=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
const tau=2*Math.PI;
function rate(sr){if(!valid(sr,8000,384000))throw new RangeError('Invalid Pitch Shifter sample rate');return sr;}
export function normalizePitchShifter(e){
  if(!e||!valid(e.pitchCents,-1200,1200)||e.formantCents!==e.pitchCents||e.correction!==1||
    !valid(e.mix,0,1)||!valid(e.durationSeconds,.02,.15)||!valid(e.density,1,5)||
    !['fft','granular'].includes(e.engine)||![0,1,2].includes(e.analysisChannel)||![0,1].includes(e.detectorQuality))return null;
  return {...e,type:'pitchShifter',approximate:true,implementationStatus:'partial'};
}
function dimensions(effect,sr){
  const p=normalizePitchShifter(effect);if(!p)throw new TypeError('Unsupported Pitch Shifter profile');rate(sr);
  const n=2**Math.max(9,Math.min(13,Math.round(Math.log2(sr*.04644))));
  const grain=Math.max(16,Math.floor(sr*p.durationSeconds));
  return {p,n,grain,latency:p.engine==='fft'?n:0};
}
export const pitchShifterLatencySamples=(e,sr=48000)=>dimensions(e,sr).latency;
export const pitchShifterTailSeconds=(e,sr)=>{
  const p=normalizePitchShifter(e);if(!p)throw new TypeError('Unsupported Pitch Shifter profile');
  if(sr===undefined)return p.engine==='fft'?.14:p.durationSeconds+.001;
  const d=dimensions(p,sr);return (p.engine==='fft'?d.latency+d.n:d.grain+8)/sr;
};
export function pitchShifterMemoryBytes(e,sr=48000){
  const d=dimensions(e,sr);return d.p.engine==='fft'?(d.n*19+4*(d.n/2+1)+2)*8:(3*d.grain+16+6*3+2)*8;
}

// In-place radix-2 FFT, written from the DFT butterfly equations. Tables and
// all working buffers are allocated before processing starts.
class Transform{
  constructor(n){this.n=n;this.cos=new Float64Array(n/2);this.sin=new Float64Array(n/2);for(let i=0;i<n/2;i++){this.cos[i]=Math.cos(tau*i/n);this.sin[i]=Math.sin(tau*i/n);}}
  run(re,im,inverse=false){
    const n=this.n;
    for(let i=1,j=0;i<n;i++){
      let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
      if(i<j){const r=re[i],v=im[i];re[i]=re[j];im[i]=im[j];re[j]=r;im[j]=v;}
    }
    for(let length=2;length<=n;length*=2){const half=length/2,step=n/length;
      for(let i=0;i<n;i+=length)for(let j=0;j<half;j++){
        const k=j*step,c=this.cos[k],s=(inverse?1:-1)*this.sin[k],at=i+j+half;
        const r=re[at]*c-im[at]*s,v=re[at]*s+im[at]*c;
        re[at]=re[i+j]-r;im[at]=im[i+j]-v;re[i+j]+=r;im[i+j]+=v;
      }
    }
    if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}
  }
}
class Spectral{
  constructor(n,ratio){
    this.n=n;this.hop=n/4;this.ratio=ratio;this.transform=new Transform(n);
    this.window=new Float64Array(n);for(let i=0;i<n;i++)this.window[i]=Math.sqrt(.5-.5*Math.cos(tau*i/n));
    this.input=[new Float64Array(n),new Float64Array(n)];this.output=[new Float64Array(n*2),new Float64Array(n*2)];
    this.last=[new Float64Array(n/2+1),new Float64Array(n/2+1)];this.phase=[new Float64Array(n/2+1),new Float64Array(n/2+1)];
    this.re=new Float64Array(n);this.im=new Float64Array(n);this.mag=new Float64Array(n);this.freq=new Float64Array(n);
    this.reset();
  }
  reset(){for(const group of [this.input,this.output,this.last,this.phase])for(const b of group)b.fill(0);this.re.fill(0);this.im.fill(0);this.mag.fill(0);this.freq.fill(0);this.position=0;this.outputPosition=0;this.count=0;}
  frame(ch){
    const n=this.n,re=this.re,im=this.im,mag=this.mag,freq=this.freq;
    for(let i=0;i<n;i++){re[i]=this.input[ch][(this.position+i)%n]*this.window[i];im[i]=0;}
    this.transform.run(re,im);mag.fill(0);freq.fill(0);
    for(let k=0;k<=n/2;k++){
      const magnitude=Math.hypot(re[k],im[k]),phase=Math.atan2(im[k],re[k]);
      let delta=phase-this.last[ch][k]-tau*k*this.hop/n;this.last[ch][k]=phase;delta-=tau*Math.round(delta/tau);
      const omega=(tau*k/n+delta/this.hop)*this.ratio,target=k*this.ratio,at=Math.floor(target),fraction=target-at;
      if(at<=n/2){const amount=magnitude*(1-fraction);mag[at]+=amount;freq[at]+=amount*omega;}
      if(at+1<=n/2){const amount=magnitude*fraction;mag[at+1]+=amount;freq[at+1]+=amount*omega;}
    }
    re.fill(0);im.fill(0);
    for(let k=0;k<=n/2;k++){
      this.phase[ch][k]+=mag[k]>1e-20?freq[k]/mag[k]*this.hop:tau*k*this.hop/n;
      this.phase[ch][k]%=tau;re[k]=mag[k]*Math.cos(this.phase[ch][k]);im[k]=mag[k]*Math.sin(this.phase[ch][k]);
      if(k>0&&k<n/2){re[n-k]=re[k];im[n-k]=-im[k];}
    }
    im[0]=im[n/2]=0;this.transform.run(re,im,true);
    for(let i=0;i<n;i++)this.output[ch][(this.outputPosition+i)%(2*n)]+=re[i]*this.window[i]*.5;
  }
  process(l,r,out){
    const n=this.n,pos=this.outputPosition;
    out[0]=this.output[0][pos];out[1]=this.output[1][pos];this.output[0][pos]=this.output[1][pos]=0;
    this.input[0][this.position]=l;this.input[1][this.position]=r;
    this.position=(this.position+1)%n;this.outputPosition=(pos+1)%(2*n);
    if(++this.count===this.hop){this.count=0;this.frame(0);this.frame(1);}
  }
}
class Granular{
  constructor(length,density){
    this.length=length;this.hop=Math.max(1,Math.round(length/density));this.size=length+8;
    this.history=[new Float64Array(this.size),new Float64Array(this.size)];
    this.window=Float64Array.from({length},(_,i)=>Math.sin(Math.PI*i/(length-1))**2);
    this.remaining=new Int32Array(6);this.heads=new Float64Array(6);this.ratios=new Float64Array(6);this.reset();
  }
  reset(){for(const b of this.history)b.fill(0);this.remaining.fill(0);this.position=0;this.untilGrain=0;}
  process(left,right,ratio,out){
    const [l,r]=this.history,size=this.size,length=this.length,pos=this.position;
    l[pos]=left;r[pos]=right;
    if(this.untilGrain===0){
      this.untilGrain=this.hop;
      const voice=this.remaining.indexOf(0);
      if(voice>=0){
        // The upward shift starts further back so the read head cannot reach
        // unwritten samples. Each grain keeps the ratio at its launch.
        const head=pos-4-Math.floor(Math.max(0,ratio-1)*length);
        this.heads[voice]=head<0?head+size:head;
        this.remaining[voice]=length;this.ratios[voice]=ratio;
      }
    }
    this.untilGrain--;
    let a=0,b=0;
    for(let voice=0;voice<this.remaining.length;voice++){
      const remaining=this.remaining[voice];if(!remaining)continue;
      const head=this.heads[voice],index=Math.floor(head),fraction=head-index,weight=this.window[length-remaining];
      a+=weight*lagrangeRing(l,index,fraction);b+=weight*lagrangeRing(r,index,fraction);
      const next=head+this.ratios[voice];this.heads[voice]=next>=size?next-size:next;
      this.remaining[voice]=remaining-1;
    }
    // Density is also a level control: overlap adds the windowed grains.
    out[0]=a;out[1]=b;this.position=pos+1===size?0:pos+1;
  }
}
export class PitchShifterKernel{
  constructor(effect,sampleRate=48000){
    const d=dimensions(effect,sampleRate);this.p=d.p;this.sampleRate=sampleRate;this.latencySamples=d.latency;
    this.grain=d.grain;this.pitchCents=d.p.pitchCents;this.mix=d.p.mix;this.ratio=2**(d.p.pitchCents/1200);this.out=new Float64Array(2);
    this.size=d.n;
    this.granular=d.p.engine==='granular'?new Granular(d.grain,d.p.density):null;
    this.history=this.granular?.history??[new Float64Array(this.size),new Float64Array(this.size)];
    if(!this.granular&&this.ratio!==1)this.spectral=new Spectral(d.n,this.ratio);
    this.reset();
  }
  setControls(pitchCents=this.pitchCents,mix=this.mix){
    if(!valid(pitchCents,-1200,1200)||!valid(mix,0,1))throw new RangeError('Invalid Pitch Shifter control');
    if(this.p.engine==='fft'&&pitchCents!==this.p.pitchCents)throw new RangeError('Dynamic FFT pitch with separate formant is not supported');
    if(pitchCents!==this.pitchCents){this.pitchCents=pitchCents;this.ratio=2**(pitchCents/1200);}
    this.mix=mix;
  }
  reset(){if(this.granular)this.granular.reset();else for(const b of this.history)b.fill(0);this.spectral?.reset();this.out.fill(0);this.position=0;}
  process(left,right=left){
    const l=Number.isFinite(left)?left:0,r=Number.isFinite(right)?right:0;
    let dl=l,dr=r;
    if(this.granular)this.granular.process(l,r,this.ratio,this.out);
    else{
      // The FFT path delays its dry tap by a whole frame.
      dl=this.history[0][this.position];dr=this.history[1][this.position];
      this.history[0][this.position]=l;this.history[1][this.position]=r;
      if(this.spectral)this.spectral.process(l,r,this.out);
      else{this.out[0]=dl;this.out[1]=dr;}
      this.position=(this.position+1)%this.size;
    }
    this.out[0]=dl*(1-this.mix)+this.out[0]*this.mix;this.out[1]=dr*(1-this.mix)+this.out[1]*this.mix;
    return this.out;
  }
}
