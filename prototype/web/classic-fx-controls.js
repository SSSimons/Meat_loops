// Normalized saved control carriers -> independent physical controls.
export const DELAY2_FIELDS=Object.freeze(['inputPan','inputGain','dryGain','feedback','delayBeats','stereoOffset','delayMode','cutoff']);
export const DELAY2_RAW_RANGES=Object.freeze([[-128,128],[0,160],[0,160],[0,128],[0,768],[-512,512],[0,2],[0,128]]);
const clamp=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
const round=x=>{const n=Math.floor(x);return x-n===.5?n+(n%2):Math.round(x);};
export const balanceVolume=x=>Math.expm1(Math.log(11)*1.25*clamp(x))/10;
export const normalizedBalanceVolume=gain=>clamp(Math.log1p(Math.max(0,gain)*10)/Math.log(11)/1.25);
export function delay2ControlValue(name,value){
  const x=clamp(value);
  if(name==='inputPan')return x*2-1;
  if(name==='inputGain'||name==='dryGain')return balanceVolume(x);
  if(name==='delayBeats')return x*4;
  if(name==='stereoOffset'){const raw=round(x*1024-512);return Math.sign(raw)*Math.expm1(Math.log(1001)*Math.abs(raw)/512)*.0005;}
  if(name==='delayMode')return round(x*2);
  return x;
}
export function delay2NormalizedValue(name,effect){
  const value=effect[name];
  if(name==='inputPan')return (value+1)/2;
  if(name==='inputGain'||name==='dryGain')return normalizedBalanceVolume(value);
  if(name==='delayBeats')return value/4;
  if(name==='stereoOffset')return (1+Math.sign(value)*Math.log1p(Math.abs(value)/.0005)/Math.log(1001))/2;
  if(name==='delayMode')return value/2;
  return value;
}
