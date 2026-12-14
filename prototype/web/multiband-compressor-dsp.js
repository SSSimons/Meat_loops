import {DynamicsKernel} from './dynamics-dsp.js';
import {LinearPhaseSplit,linearPhaseLatencySamples} from './maximus-quality.js';
const bound=(v,d,lo,hi)=>Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):d;
export function normalizeMultiband(e){
 if(!e||!Array.isArray(e.bands)||e.bands.length!==3)return null;
 const lowFrequency=bound(e.lowFrequency,200,20,20000),highFrequency=bound(e.highFrequency,5000,20,20000),midLowFrequency=bound(e.midLowFrequency,200,20,20000),midHighFrequency=bound(e.midHighFrequency,5000,20,20000);
 if(lowFrequency>highFrequency||(midLowFrequency>midHighFrequency&&e.bands[1]?.mode!=='muted'))return null;
 return {...e,type:'multibandCompressor',implementationStatus:'partial',approximate:true,filterMode:e.filterMode==='fir'?'fir':'iir',limiter:e.limiter===true,
  lowFrequency,highFrequency,midLowFrequency,midHighFrequency,masterGain:bound(e.masterGain,1,0,3),
  bands:e.bands.map(b=>({mode:['active','muted','bypass'].includes(b?.mode)?b.mode:'active',gain:bound(b?.gain,1,0,7),
   threshold:bound(b?.threshold,-18,-60,0),ratio:bound(b?.ratio,1,1,1e9),attack:bound(b?.attack,.01,.0001,.1),release:bound(b?.release,.1,.01,1),knee:bound(b?.knee,0,0,24),makeup:0}))};
}
export const multibandLatencySamples=(e,rate=48000)=>e.filterMode==='fir'?linearPhaseLatencySamples(rate):0;
export function multibandMemoryBytes(e,rate=48000){const n=multibandLatencySamples(e,rate);return n?2*(2*(2*n+1)+2*(n+1)+8)*8+512:1024;}
export function multibandTailSeconds(e){return e.filterMode==='fir'?256/8000:Math.min(1,32/(2*Math.PI*Math.min(e.lowFrequency,e.midLowFrequency,e.midHighFrequency,e.highFrequency)));}
class Butterworth4{
 constructor(type,frequency,rate){
  this.state=new Float64Array(8);this.coefficients=[];this.output=new Float64Array(2);
  const w=2*Math.PI*Math.min(frequency,rate*.49)/rate,c=Math.cos(w),sn=Math.sin(w);
  for(const q of [.541196100146197,1.306562964876377]){
   const alpha=sn/(2*q),a0=1+alpha,v=type==='lowpass'?1-c:1+c;
   this.coefficients.push([v/(2*a0),(type==='lowpass'?v:-v)/a0,v/(2*a0),-2*c/a0,(1-alpha)/a0]);
  }
 }
 process(left,right){
  for(let ch=0;ch<2;ch++){let x=ch?right:left;
   for(let stage=0;stage<2;stage++){const at=stage*4+ch*2,s=this.state,b=this.coefficients[stage],y=b[0]*x+s[at];s[at]=b[1]*x-b[3]*y+s[at+1];s[at+1]=b[2]*x-b[4]*y;x=y;}
   this.output[ch]=x;
  }return this.output;
 }
 reset(){this.state.fill(0);this.output.fill(0);}
}
export class MultibandCompressorKernel{
 constructor(effect,rate=48000){
  if(!Number.isFinite(rate)||rate<8000||rate>384000)throw new RangeError('Invalid multiband sample rate');
  this.p=normalizeMultiband(effect);if(!this.p)throw new TypeError('Invalid multiband snapshot');
  const p=this.p;this.output=new Float64Array(2);this.bandOutput=new Float64Array(6);this.dynamics=p.bands.map(()=>new DynamicsKernel(rate));
  this.latencySamples=multibandLatencySamples(p,rate);
  if(p.filterMode==='fir'){
   this.outer=new LinearPhaseSplit(rate,p.lowFrequency,p.highFrequency,24,24);
   this.middle=p.bands[1].mode==='muted'||p.midLowFrequency===p.midHighFrequency?null:new LinearPhaseSplit(rate,p.midLowFrequency,p.midHighFrequency,24,24);
  }else this.filters=[new Butterworth4('lowpass',p.lowFrequency,rate),new Butterworth4('highpass',p.midLowFrequency,rate),new Butterworth4('lowpass',p.midHighFrequency,rate),new Butterworth4('highpass',p.highFrequency,rate)];
 }
 process(left,right=left){
  const l=Number.isFinite(left)?left:0,r=Number.isFinite(right)?right:0,b=this.bandOutput,p=this.p;
  if(this.outer){const a=this.outer.process(l,r),m=this.middle?.process(l,r);b[0]=a[4];b[1]=a[5];b[2]=m?.[2]??0;b[3]=m?.[3]??0;b[4]=a[0];b[5]=a[1];}
  else{const low=this.filters[0].process(l,r),hp=this.filters[1].process(l,r),mid=this.filters[2].process(hp[0],hp[1]),high=this.filters[3].process(l,r);b[0]=high[0];b[1]=high[1];b[2]=mid[0];b[3]=mid[1];b[4]=low[0];b[5]=low[1];}
  let outL=0,outR=0;
  // Saved bands are H/M/L. Bypass still applies the saved band output gain.
  for(let i=0;i<3;i++){const band=p.bands[i];if(band.mode==='muted')continue;
   const at=i*2,gain=band.gain*(band.mode==='bypass'?1:this.dynamics[i].sample(Math.max(Math.abs(b[at]),Math.abs(b[at+1])),band));outL+=b[at]*gain;outR+=b[at+1]*gain;
  }
  outL*=p.masterGain;outR*=p.masterGain;if(p.limiter){outL=Math.max(-1,Math.min(1,outL));outR=Math.max(-1,Math.min(1,outR));}
  if(!Number.isFinite(outL)||!Number.isFinite(outR))throw new RangeError('Nonfinite multiband output');this.output[0]=outL;this.output[1]=outR;return this.output;
 }
 reset(){this.output.fill(0);this.bandOutput.fill(0);this.outer?.reset();this.middle?.reset();for(const f of this.filters||[])f.reset();for(const d of this.dynamics)d.reduction=0;}
}
