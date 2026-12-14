// Independent Delay3 diffusion and lo-fi processing; no native plugin dependency.
// Control laws are backed by static observations. PCM rounding/topology differ.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function delay3DiffusionFrames(p,sr,seconds){
 return p.diffusionAmount>0&&p.delayMode!==3?Math.max(1,Math.floor(Math.min(1,seconds/.015)*(sr/44100)*(65+590*p.diffusionSpread))):0;
}
export const DELAY3_CONTROLS={inputGain:[0,1],spread:[0,1],diffusionAmount:[0,1],diffusionSpread:[0,1],feedback:[0,1.25],cutoffControl:[0,1],resonance:[0,1],distortion:[0,1],rateReductionControl:[0,1],bitReductionControl:[0,1],wetGain:[0,1],tone:[-1,1],dryGain:[0,1]};
export function delay3ColorMemoryBytes(p,sr){return ((p.diffusionAmount>0||p.dynamicColor)&&p.delayMode!==3?2*(Math.ceil(sr*655/44100)+2)*4:0)+2*3*8+2*8;}
export function delay3HoldPeriod(rate,sr){
 const x=(1-clamp(rate,0,1))**3*127;
 return Math.max(1,(.0002*x*x*x-.0171*x*x+.7435*x+1)*sr/44100);
}
export class Delay3Color{
 constructor(p,sr,seconds){
  this.sr=sr;this.buffers=(p.diffusionAmount>0||p.dynamicColor)&&p.delayMode!==3?[new Float32Array(Math.ceil(sr*655/44100)+2),new Float32Array(Math.ceil(sr*655/44100)+2)]:null;
  this.state=new Float64Array(6);this.output=new Float64Array(2);this.pos=0;this.configure(p,seconds);
 }
 configure(p,seconds){
  const frames=delay3DiffusionFrames(p,this.sr,seconds);if(frames&&!this.buffers)return false;
  this.diffusionFrames=frames;this.g=p.diffusionAmount*.499;
  const rate=clamp(p.rateReductionControl,0,1),bits=clamp(p.bitReductionControl,0,1);
  this.rateActive=rate<1;this.period=delay3HoldPeriod(rate,this.sr);
  this.bitsActive=bits<1;this.steps=2**(2+14*(1-Math.sqrt(1-bits)));
  return true;
 }
 process(left,right){
  const out=this.output,s=this.state;
  for(let c=0;c<2;c++){
   let x=c?right:left;
   if(this.rateActive){s[c]++;if(s[c]>=this.period){s[c]%=this.period;s[c+2]=x;}else x=s[c+2];}
   if(this.bitsActive)x=Math.trunc(x*this.steps)/this.steps;
   if(this.diffusionFrames){const ring=this.buffers[c],at=(this.pos-this.diffusionFrames+ring.length)%ring.length,z=ring[at];ring[this.pos]=x-this.g*z;x=(1-this.g*this.g)*z+this.g*x;}
   out[c]=x;
  }
  if(this.buffers)this.pos=(this.pos+1)%this.buffers[0].length;
  return out;
 }
 advanceSilence(frames){if(this.rateActive){this.state[0]=(this.state[0]+frames)%this.period;this.state[1]=(this.state[1]+frames)%this.period;}if(this.buffers)this.pos=(this.pos+frames)%this.buffers[0].length;}
 reset(){this.state.fill(0);this.output.fill(0);for(const b of this.buffers||[])b.fill(0);this.pos=0;}
}
