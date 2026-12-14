// Independent state-variable filter; pure PCM/state, no host/device dependencies.
export const FRUITY_FILTER_RANGES={cutoff:[0,1,1],resonance:[0,1,0],lowpass:[0,1,1],bandpass:[0,1,0],highpass:[0,1,0],doubleFilter:[0,1,0],removeDC:[0,1,0]};
export const FRUITY_FILTER_FIELDS=Object.keys(FRUITY_FILTER_RANGES);
const clip=v=>Math.min(1,Math.max(0,Number.isFinite(v)?v:0));
export function normalizeFruityFilter(e){
 if(!e||typeof e!=='object')return null;const p={...e,type:'fruityFilter',implementationStatus:'partial',approximate:true};
 for(const n of FRUITY_FILTER_FIELDS)p[n]=clip(Number(e[n]??FRUITY_FILTER_RANGES[n][2]));
 p.doubleFilter=Math.round(p.doubleFilter);p.removeDC=Math.round(p.removeDC);return p;
}
export function fruityFilterTailSeconds(effect,sampleRate=8000){
 const e=normalizeFruityFilter(effect);if(!e||!(e.lowpass||e.bandpass||e.highpass))return 0;
 const f=Math.expm1(Math.log(26)*e.cutoff)*.04;
 let seconds=e.removeDC?Math.log(1e5)/(2*Math.PI*20):0;
 if(f>0)for(let stage=0;stage<1+e.doubleFilter;stage++){
  const damping=stage?1:1-e.resonance*.8,det=1-f*damping,trace=2-f*f-f*damping,disc=trace*trace-4*det;
  const pole=disc<0?Math.sqrt(Math.max(0,det)):Math.max(Math.abs((trace+Math.sqrt(disc))/2),Math.abs((trace-Math.sqrt(disc))/2));
  if(pole>0)seconds+=Math.log(1e-5)/Math.log(Math.min(.999999999,pole))/sampleRate;
 }
 return Math.min(8,seconds);
}
export class FruityFilterKernel{
 constructor(effect,sampleRate=48000){
  if(!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>384000)throw new RangeError('Invalid filter sample rate');
  this.sampleRate=sampleRate;this.state=new Float64Array(12);this.output=new Float64Array(2);
  this.dcPole=Math.exp(-2*Math.PI*20/sampleRate);this.controls={};
  const e=normalizeFruityFilter(effect);if(!e)throw new TypeError('Invalid filter');
  for(const n of FRUITY_FILTER_FIELDS)this.setControl(n,e[n]);
 }
 setControl(n,v){
  if(!Object.hasOwn(FRUITY_FILTER_RANGES,n))return;
  v=clip(v);if(n==='doubleFilter'||n==='removeDC')v=Math.round(v);
  if(v===this.controls[n])return;this.controls[n]=v;
  if(n==='cutoff')this.frequency=Math.expm1(Math.log(26)*v)*.04;
  else if(n==='resonance')this.damping=1-v*.8;
  else if(n==='lowpass'||n==='bandpass'||n==='highpass')this[n]=Math.expm1(Math.log(11)*v)/10;
  else if(n==='doubleFilter'){this.stages=1+v;this.reset();}
  else if(n==='removeDC'){this.removeDC=v;this.state.fill(0,8);}
 }
 process(left,right=left){
  const s=this.state,f=this.frequency;
  for(let ch=0;ch<2;ch++){
   let x=ch?right:left;x=Number.isFinite(x)?x:0;
   for(let stage=0;stage<this.stages;stage++){
    const at=stage*4+ch*2;let low=s[at]+f*s[at+1];
    const high=x-low-(stage?1:this.damping)*s[at+1];let band=s[at+1]+f*high;
    if(Math.abs(low)<1e-30)low=0;if(Math.abs(band)<1e-30)band=0;
    s[at]=low;s[at+1]=band;x=low*this.lowpass+band*this.bandpass+high*this.highpass;
   }
   if(this.removeDC){const at=8+ch*2,y=x-s[at]+this.dcPole*s[at+1];s[at]=x;s[at+1]=Math.abs(y)<1e-30?0:y;x=y;}
   if(!Number.isFinite(x))throw new RangeError('Nonfinite filter output');this.output[ch]=x;
  }
  return this.output;
 }
 reset(){this.state.fill(0);this.output.fill(0);}
}
