import {BloodKernel} from './blood-dsp.js';
import {FastDistKernel,FAST_DIST_RANGES} from './fast-dist-dsp.js';
// Independent PCM module chain; no proprietary host, DLL, device or file access.
const finite=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
export function normalizeDistructor(e){
  if(e?.wrapperLimiter!==undefined&&typeof e.wrapperLimiter!=='boolean')return null;
  if(!Array.isArray(e?.modules)||e.modules.length!==4||!Array.isArray(e.order)||e.order.length!==4||
    e.order.some(x=>!Number.isInteger(x))||new Set(e.order).size!==4||e.order.some(x=>x<0||x>3))return null;
  const modules=[];
  for(const m of e.modules){
    if(!['lowpass6','harmorFlathat','combMinus','bloodOverdrive','fastDist','aperture','softClipper','cabinet','bypass'].includes(m.algorithm)||!finite(m.inputGain,0,2)||!finite(m.outputGain,0,2)||!finite(m.mix,0,1)||
      !Number.isInteger(m.oversamplingSelector)||m.oversamplingSelector<0||m.oversamplingSelector>4)return null;
    if(m.algorithm==='lowpass6'&&(!finite(m.cutoffHz,20,20480)||m.resonance!==0))return null;
    if(m.algorithm==='harmorFlathat'&&(!finite(m.preGain,.19,210)||!finite(m.postGain,0,6)||!finite(m.asymmetry,-1,1)||
      m.postCutoffHz!==null&&!finite(m.postCutoffHz,20,20480)))return null;
    if(m.algorithm==='combMinus'&&(!finite(m.cutoffHz,20,20480)||!finite(m.resonance,0,1)))return null;
    if(m.algorithm==='bloodOverdrive'&&['preBand','color','preAmp','postGain','postFilter'].some(k=>!finite(m[k],0,1)))return null;
    if(m.algorithm==='fastDist'&&Object.entries(FAST_DIST_RANGES).some(([key,[lo,hi]])=>!finite(m.fastDist?.[key],lo,hi)))return null;
    if(m.algorithm==='aperture'&&(!finite(m.preGain,1,21)||!finite(m.crossover,-1,1)||!finite(m.bias,-1,1)||
      !finite(m.foldThreshold,.5,1)||!finite(m.warp,-1,1)))return null;
    if(m.algorithm==='softClipper'&&(!finite(m.knee,0,127/128)||!finite(m.postGain,0,12)))return null;
    if(m.algorithm==='cabinet'&&!validImpulse(m.impulse))return null;
    modules.push({...m,enabled:m.enabled!==false,dcBlock:m.dcBlock===true});
  }
  return {...e,type:'distructor',modules,order:[...e.order],approximate:true};
}
export const distructorLatencySamples=e=>(e?.modules||[]).filter(m=>m.enabled!==false&&m.algorithm==='cabinet').length*128;
export const distructorMemoryBytes=(e,sr=48000)=>528+(e?.modules||[]).reduce((sum,m)=>sum+(m.algorithm==='cabinet'?cabinetMemory(m.impulse,sr):m.algorithm==='combMinus'?2*(Math.ceil(sr/m.cutoffHz)+3)*4:m.algorithm==='bloodOverdrive'?384:0),0);
export const distructorTailSeconds=e=>Math.max(1,...(e?.modules||[]).filter(m=>m.algorithm==='combMinus').map(m=>Math.min(8,12/Math.max(.02,1-m.resonance*.98)/m.cutoffHz)));
function sampleRate(sr){if(typeof sr!=='number'||!Number.isFinite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid Distructor sample rate');return sr;}
export function flathatSample(x){return Math.tanh(Math.expm1(Math.max(-40,Math.min(20,x))));}
function apertureSample(x,m){
  let value=x+m.bias;
  value=(value+Math.sign(value)*m.crossover)*m.preGain;
  for(let i=0;i<8&&Math.abs(value)>m.foldThreshold;i++)
    value=Math.sign(value)*(Math.abs(value)-m.foldThreshold-m.warp);
  return Math.max(-m.foldThreshold,Math.min(m.foldThreshold,value));
}
export class DistructorKernel{
  constructor(effect,sr=48000){this.p=normalizeDistructor(effect);if(!this.p)throw new TypeError('Unsupported Distructor module chain');this.sampleRate=sampleRate(sr);
    this.stages=this.p.modules.map(m=>m.algorithm==='cabinet'?new Cabinet(m.impulse,sr):m.algorithm==='bloodOverdrive'?new BloodKernel({...m,sampleRate:sr}):m.algorithm==='combMinus'?new CombMinus(m,sr):m.algorithm==='fastDist'?new FastDistKernel(m.fastDist):null);
    this.latencySamples=distructorLatencySamples(this.p);
    this.state=new Float64Array(4*2*8);this.output=new Float64Array(2);this.coefficients=this.p.modules.map(m=>{
      const factor=m.oversamplingSelector===0?1:2,rate=sr*factor,cutoff=Math.min(rate*.45,m.cutoffHz??m.postCutoffHz??rate*.45),g=Math.tan(Math.PI*cutoff/rate);
      return {factor,b:g/(1+g),a:(g-1)/(g+1),dc:Math.exp(-2*Math.PI*5/rate),
        zero:m.algorithm==='aperture'?apertureSample(0,m):0};});}
  reset(){this.state.fill(0);this.output.fill(0);for(const stage of this.stages)stage?.reset();}
  step(x,m,c,i,ch){const s=this.state;
    if(m.algorithm==='lowpass6'){
      const y=c.b*(x+s[i])-c.a*s[i+1];s[i]=x;s[i+1]=y;return y;
    }
    if(m.algorithm==='softClipper')return softClip(x,m.knee)*m.postGain;
    if(m.algorithm==='aperture'){
      const value=apertureSample(x,m)-c.zero;
      if(!m.dcBlock)return value;
      const dc=value-s[i+2]+c.dc*s[i+3];
      s[i+2]=value;
      s[i+3]=dc;
      return dc;
    }
    const bias=m.asymmetry*m.asymmetry*.75*(m.asymmetry<0&&ch? -1:1),v=(x+bias)*m.preGain;
    // Remove the static asymmetric offset before filtering, keeping silence silent.
    let y=(flathatSample(v)-(m.dcBlock?flathatSample(bias*m.preGain):0))*m.postGain;
    if(m.postCutoffHz!==null){const low=c.b*(y+s[i])-c.a*s[i+1];s[i]=y;s[i+1]=low;y=low;}
    if(m.dcBlock){const dc=y-s[i+2]+c.dc*s[i+3];s[i+2]=y;s[i+3]=dc;y=dc;}
    return y;
  }
  process(left,right=left){const out=this.output,s=this.state;out[0]=Number.isFinite(left)?left:0;out[1]=Number.isFinite(right)?right:0;
    for(const index of this.p.order){const m=this.p.modules[index],c=this.coefficients[index];if(!m.enabled||m.algorithm==='bypass')continue;
      const stage=this.stages[index];
      if(stage){
        const l=out[0]*m.inputGain,r=out[1]*m.inputGain;
        const wet=m.algorithm==='bloodOverdrive'?stage.processSample(l,r):stage.process(l,r),dry=stage.dryOutput;
        out[0]=((1-m.mix)*(dry?dry[0]:l)+m.mix*wet[0])*m.outputGain;
        out[1]=((1-m.mix)*(dry?dry[1]:r)+m.mix*wet[1])*m.outputGain;
        if(m.dcBlock)for(let ch=0;ch<2;ch++){const i=(index*2+ch)*8,y=out[ch],dc=y-s[i+2]+c.dc*s[i+3];s[i+2]=y;s[i+3]=dc;out[ch]=dc;}
        continue;
      }
      for(let ch=0;ch<2;ch++){const i=(index*2+ch)*8,dry=out[ch]*m.inputGain;let wet;
        if(c.factor===2){const prev=s[i+4],a=this.step((prev+dry)*.5,m,c,i,ch),b=this.step(dry,m,c,i,ch);wet=(a+b)*.5;s[i+4]=dry;}
        else wet=this.step(dry,m,c,i,ch);
        out[ch]=((1-m.mix)*dry+m.mix*wet)*m.outputGain;
      }
    }
    if(this.p.wrapperLimiter)for(let ch=0;ch<2;ch++)out[ch]=softClip(out[ch],100/128);
    return out;
  }
}

export function softClip(x,knee){const magnitude=Math.abs(x),range=1-knee;return Math.sign(x)*(magnitude<=knee?magnitude:knee-range*Math.expm1((knee-magnitude)/range));}
function validImpulse(p){return p&&Number.isInteger(p.impulseFrames)&&p.impulseFrames>=1&&p.impulseFrames<=8192&&p.impulseChannels===2&&p.sampleRate===44100&&finite(p.nativeTableGain,0,2)&&typeof p.impulsePcm==='string'&&p.impulsePcm.length===Math.ceil(p.impulseFrames*8/3)*4&&/^[A-Za-z0-9+/]*={0,2}$/.test(p.impulsePcm);}
function cabinetMemory(p,sr){const frames=Math.ceil(p.impulseFrames*sr/p.sampleRate),parts=Math.ceil(frames/128);return 2*(parts*512*8*2+4*512*8+4*128*8)+8192;}
class CombMinus{
  constructor(m,sr){this.delay=sr/m.cutoffHz;this.rings=[new Float32Array(Math.ceil(this.delay)+3),new Float32Array(Math.ceil(this.delay)+3)];this.position=0;this.feedback=Math.min(.98,m.resonance*.98);this.output=new Float64Array(2);}
  process(l,r){for(let ch=0;ch<2;ch++){const b=this.rings[ch],p=(this.position-this.delay+b.length)%b.length,i=Math.floor(p),f=p-i,delayed=b[i]*(1-f)+b[(i+1)%b.length]*f,x=ch?r:l,y=x-this.feedback*delayed;b[this.position]=y;this.output[ch]=y;}this.position=(this.position+1)%this.rings[0].length;return this.output;}
  reset(){this.rings.forEach(b=>b.fill(0));this.output.fill(0);this.position=0;}
}
// Fixed 128-frame uniform FFT partitioning. Explicit latency is reported to PDC.
// The IR is portable project/audio data; no native code or installed files used.
class Cabinet{
  constructor(p,sr){
    this.block=128;this.position=0;this.output=new Float64Array(2);this.dryOutput=new Float64Array(2);this.rate=sr;
    const bytes=decodePcmBase64(p.impulsePcm,p.impulseFrames*8),view=new DataView(bytes.buffer),input=[new Float64Array(p.impulseFrames),new Float64Array(p.impulseFrames)];
    for(let i=0;i<p.impulseFrames;i++)for(let ch=0;ch<2;ch++){const x=view.getFloat32((i*2+ch)*4,true);if(!Number.isFinite(x)||Math.abs(x)>32)throw new TypeError('Invalid cabinet PCM');input[ch][i]=x;}
    this.parts=Math.ceil(Math.ceil(p.impulseFrames*sr/p.sampleRate)/128);
    this.channels=input.map(raw=>{
      const frames=Math.ceil(raw.length*sr/p.sampleRate),impulse=new Float64Array(frames),ratio=p.sampleRate/sr;
      for(let i=0;i<frames;i++){
        if(sr===p.sampleRate){impulse[i]=raw[i]*p.nativeTableGain;continue;}
        const center=Math.floor(i*ratio),cutoff=Math.min(1,1/ratio);let sum=0,weight=0;
        for(let j=center-24;j<=center+24;j++){const distance=i*ratio-j;if(Math.abs(distance)>=24)continue;const x=distance*cutoff,w=(x===0?1:Math.sin(Math.PI*x)/(Math.PI*x))*cutoff*(.5+.5*Math.cos(Math.PI*distance/24));weight+=w;if(j>=0&&j<raw.length)sum+=raw[j]*w;}
        impulse[i]=(weight?sum/weight:0)*p.nativeTableGain*ratio;
      }
      const spectra=Array.from({length:this.parts},(_,part)=>{const f=new Float64Array(512);for(let j=0;j<128&&part*128+j<frames;j++)f[j*2]=impulse[part*128+j];fft(f,false);return f;});
      return {spectra,history:Array.from({length:this.parts},()=>new Float64Array(512)),sum:new Float64Array(512),frame:new Float64Array(512),input:new Float64Array(128),out:new Float64Array(128),overlap:new Float64Array(128),dry:new Float64Array(128)};
    });this.index=0;
  }
  process(l,r){const at=this.position;
    for(let ch=0;ch<2;ch++){const c=this.channels[ch],x=ch?r:l;this.output[ch]=c.out[at];this.dryOutput[ch]=c.dry[at];c.dry[at]=x;c.input[at]=x;}
    if(++this.position===128){this.position=0;for(const c of this.channels){
      c.frame.fill(0);for(let i=0;i<128;i++)c.frame[2*i]=c.input[i];fft(c.frame,false);c.history[this.index].set(c.frame);c.sum.fill(0);
      for(let part=0;part<this.parts;part++){const a=c.history[(this.index-part+this.parts)%this.parts],b=c.spectra[part];for(let i=0;i<512;i+=2){c.sum[i]+=a[i]*b[i]-a[i+1]*b[i+1];c.sum[i+1]+=a[i]*b[i+1]+a[i+1]*b[i];}}
      fft(c.sum,true);for(let i=0;i<128;i++){c.out[i]=c.sum[2*i]+c.overlap[i];c.overlap[i]=c.sum[2*(i+128)];}
    }this.index=(this.index+1)%this.parts;}
    return this.output;
  }
  reset(){for(const c of this.channels){for(const b of c.history)b.fill(0);for(const k of ['sum','frame','input','out','overlap','dry'])c[k].fill(0);}this.index=0;this.position=0;this.output.fill(0);this.dryOutput.fill(0);}
}
// Standard radix-2 Cooley-Tukey FFT, fixed size256, in-place preallocated storage.
const COS=Float64Array.from({length:128},(_,i)=>Math.cos(2*Math.PI*i/256)),SIN=Float64Array.from({length:128},(_,i)=>Math.sin(2*Math.PI*i/256));
function fft(a,inverse){
  for(let i=1,j=0;i<256;i++){let bit=128;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let t=a[i*2];a[i*2]=a[j*2];a[j*2]=t;t=a[i*2+1];a[i*2+1]=a[j*2+1];a[j*2+1]=t;}}
  for(let length=2;length<=256;length*=2){const half=length/2,step=256/length;for(let start=0;start<256;start+=length)for(let j=0;j<half;j++){const k=j*step,wr=COS[k],wi=(inverse?1:-1)*SIN[k],p=2*(start+j),q=2*(start+j+half),re=wr*a[q]-wi*a[q+1],im=wr*a[q+1]+wi*a[q];a[q]=a[p]-re;a[q+1]=a[p+1]-im;a[p]+=re;a[p+1]+=im;}}
  if(inverse)for(let i=0;i<512;i++)a[i]/=256;
}

// AudioWorkletGlobalScope has no window/atob contract. Decode only at setup,
// after validating bounded PCM dimensions, using ordinary numeric operations.
function decodePcmBase64(text,expected){
  const padding=text.endsWith('==')?2:text.endsWith('=')?1:0;
  if(text.length/4*3-padding!==expected)throw new TypeError('Cabinet PCM byte count mismatch');
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',out=new Uint8Array(expected);let at=0;
  for(let i=0;i<text.length;i+=4){const a=alphabet.indexOf(text[i]),b=alphabet.indexOf(text[i+1]),c=text[i+2]==='='?0:alphabet.indexOf(text[i+2]),d=text[i+3]==='='?0:alphabet.indexOf(text[i+3]);
    if(a<0||b<0||c<0||d<0)throw new TypeError('Invalid cabinet PCM encoding');const word=(a<<18)|(b<<12)|(c<<6)|d;
    if(at<expected)out[at++]=word>>>16;if(at<expected)out[at++]=word>>>8;if(at<expected)out[at++]=word;
  }return out;
}
