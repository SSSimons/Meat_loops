// Independent transient shaper with complementary split; no host/device API.
export const TRANSIENT_RANGES={attackRaw:[0,160,80],driveRaw:[0,160,0],releaseRaw:[0,160,80],gainRaw:[0,160,80],attackShape:[0,2,1],releaseShape:[0,2,1],splitRaw:[0,160,80],balanceRaw:[0,160,80],processEnabled:[0,1,1]};
export const TRANSIENT_FIELDS=Object.keys(TRANSIENT_RANGES);
export function normalizeTransient(e){
 if(!e||typeof e!=='object')return null;const p={...e,type:'transientProcessor',implementationStatus:'partial',approximate:true};
 for(const [n,[lo,hi,fallback]] of Object.entries(TRANSIENT_RANGES)){const v=Number(e[n]??fallback);p[n]=Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):fallback;}
 p.attackShape=Math.round(p.attackShape);p.releaseShape=Math.round(p.releaseShape);p.processEnabled=Math.round(p.processEnabled);return p;
}
export function transientTailSeconds(e){const p=normalizeTransient(e);return p?.processEnabled?Math.log(1e5)/(2*Math.PI*(5+995*(p.splitRaw/160)**2)):0;}
export class TransientKernel{
 constructor(effect,sampleRate=48000){
  if(!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>384000)throw new RangeError('Invalid transient sample rate');
  this.sampleRate=sampleRate;this.state=new Float64Array(6);this.output=new Float64Array(2);this.controls={};
  const p=normalizeTransient(effect);if(!p)throw new TypeError('Invalid transient effect');for(const n of TRANSIENT_FIELDS)this.setControl(n,p[n]);
 }
 setControl(n,v){
  const range=TRANSIENT_RANGES[n];if(!range)return;v=Math.min(range[1],Math.max(range[0],Number.isFinite(v)?v:range[2]));
  if(n==='attackShape'||n==='releaseShape'||n==='processEnabled')v=Math.round(v);
  if(v===this.controls[n])return;this.controls[n]=v;
  if(n==='attackRaw')this.attackGain=10**((v-80)/80*18/20);
  else if(n==='releaseRaw')this.releaseGain=10**((v-80)/80*18/20);
  else if(n==='gainRaw')this.outputGain=10**((v/160-.5)*18/20);
  else if(n==='splitRaw')this.splitPole=Math.exp(-2*Math.PI*(5+995*(v/160)**2)/this.sampleRate);
  else if(n==='balanceRaw'){this.dry=Math.min(1,2*(1-v/160));this.wet=Math.min(1,2*v/160);}
  else if(n==='driveRaw'){this.drive=v/160;this.driveGain=1+9*this.drive;}
  else if(n==='processEnabled')this.enabled=v;
  else if(n==='attackShape'){const t=[.001,.005,.015][v];this.attackFast=Math.exp(-1/(this.sampleRate*t));this.attackSlow=Math.exp(-1/(this.sampleRate*t*8));}
  else if(n==='releaseShape'){const t=[.01,.04,.1][v];this.releaseFast=Math.exp(-1/(this.sampleRate*t));this.releaseSlow=Math.exp(-1/(this.sampleRate*t*6));}
 }
 process(left,right=left){
  const l=Number.isFinite(left)?left:0,r=Number.isFinite(right)?right:0,s=this.state;
  s[0]=l+(s[0]-l)*this.splitPole;s[1]=r+(s[1]-r)*this.splitPole;
  const hl=l-s[0],hr=r-s[1],level=Math.max(Math.abs(hl),Math.abs(hr));
  s[2]=level+(s[2]-level)*this.attackFast;s[3]=level+(s[3]-level)*this.attackSlow;
  // A decay detector captures the same rising peak in both followers. Only
  // their falling slopes differ, so sustain shaping starts during the decay
  // instead of waiting for a slow follower to catch up after the note.
  s[4]=level>=s[4]?level:level+(s[4]-level)*this.releaseFast;
  s[5]=level>=s[5]?level:level+(s[5]-level)*this.releaseSlow;
  const attack=Math.max(0,Math.min(1,(s[2]-s[3])/Math.max(1e-12,s[2]))),release=Math.max(0,Math.min(1,(s[5]-s[4])/Math.max(1e-12,s[5])));
  const gain=(1+(this.attackGain-1)*attack)*(1+(this.releaseGain-1)*release);
  for(let ch=0;ch<2;ch++){
   const input=ch?r:l,low=s[ch];let wet=(input-low)*gain;
   if(this.drive)wet=wet*(1-this.drive)+this.drive*Math.tanh(wet*this.driveGain)/this.driveGain;
   const y=this.enabled?(low*this.dry+wet*this.wet)*this.outputGain:input;
   if(!Number.isFinite(y))throw new RangeError('Nonfinite transient output');this.output[ch]=y;
  }
  for(let i=0;i<6;i++)if(Math.abs(s[i])<1e-30)s[i]=0;
  return this.output;
 }
 reset(){this.state.fill(0);this.output.fill(0);}
}
