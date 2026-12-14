// FLEX control routing observed statically; signal processing remains Meat Loops's
// independent Maximus model. No native plugin is loaded.
import {FLEX_LIMITER_PRESETS} from './flex-limiter-presets.js';
import {normalizeMaximus,maximusLatencySamples,maximusMemoryBytes,MaximusKernel} from './maximus-dsp.js';
const unit=(v,d)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(1,v)):d;
const clean=v=>Number.isFinite(v)?Math.max(-64,Math.min(64,v)):0;
export const FLEX_LIMITER_NAMES=Object.freeze(['Custom','Limiter','Warming','Heating','Distortion']);
export function flexOutputGain(value=1){const n=unit(value,1);return n===1?1:(.98435*n-.231573)*n*n+.247223*n;}
export function flexLimiterModel(patch={},mode=0){
  const raw=mode===0?patch?.limiter?.profile==='flex-custom-maximus-v1'?patch.limiter.state:null:FLEX_LIMITER_PRESETS[mode];
  return raw&&typeof raw==='object'?normalizeMaximus({...raw,enabled:true,wet:1}):null;
}
export function flexLimiterSettings(patch={},rate=48000){
  const c=patch?.controls||{},mode=Math.round(unit(c.limiterType,0)*15),model=flexLimiterModel(patch,mode);
  const models=[0,1,2,3,4].map(n=>flexLimiterModel(patch,n)).filter(Boolean);
  const latencySamples=Math.max(0,...models.map(m=>maximusLatencySamples(m,rate)));
  const memoryBytes=2*Math.max(0,...models.map(m=>maximusMemoryBytes(m,rate)))+32*(latencySamples+1);
  return {mode,supported:!!model,enabled:unit(c.limiterEnabled,0)>=.5&&!!model,
    preGain:10**(2.4*unit(c.limiterPreGain,.5)-1.2),bandMix:unit(c.limiterMix,1),
    model,latencySamples,memoryBytes,status:model?'decoded-state-independent-dsp':mode===0?'custom-state-unavailable':'unknown-mode'};
}
export class FlexLimiterKernel{
  constructor(patch={},rate=48000){
    this.rate=rate;this.settings=flexLimiterSettings(patch,rate);this.latencySamples=this.settings.latencySamples;
    this.length=this.latencySamples+1;this.dry=[new Float64Array(this.length),new Float64Array(this.length)];
    this.wet=[new Float64Array(this.length),new Float64Array(this.length)];this.position=0;this.output=[0,0];this.signature='';
    this.smoothing=1-Math.exp(-1/(rate*.008));this.preGain=this.settings.preGain;this.bandMix=this.settings.bandMix;this.activeMix=this.settings.enabled?1:0;this.setPatch(patch);
  }
  setPatch(patch){
    const next=flexLimiterSettings(patch,this.rate);
    if(next.latencySamples!==this.latencySamples)throw new Error('Spectra limiter latency changed; rebuild the audio graph.');
    const model=next.model?{...next.model,bandMix:next.bandMix,enabled:true}:null;
    // Pre/Mix edits retain detector history. A different factory/custom model
    // intentionally starts its own detector while keeping constant host delay.
    const signature=JSON.stringify(next.model);
    if(signature!==this.signature){this.kernel=model?new MaximusKernel(model,this.rate):null;this.wet[0].fill(0);this.wet[1].fill(0);this.signature=signature;}
    this.settings=next;this.pad=this.latencySamples-(this.kernel?.latencySamples||0);
  }
  reset(){this.kernel?.reset();for(const ring of [...this.dry,...this.wet])ring.fill(0);this.position=0;this.output.fill(0);this.preGain=this.settings.preGain;this.bandMix=this.settings.bandMix;this.activeMix=this.settings.enabled?1:0;}
  process(left,right=left){
    left=clean(left);right=clean(right);const pos=this.position,read=pos+1===this.length?0:pos+1;
    this.dry[0][pos]=left;this.dry[1][pos]=right;
    this.preGain+=(this.settings.preGain-this.preGain)*this.smoothing;
    this.bandMix+=(this.settings.bandMix-this.bandMix)*this.smoothing;
    this.activeMix+=((this.settings.enabled?1:0)-this.activeMix)*this.smoothing;
    if(this.kernel){
      if(this.kernel.params.bandMix!==this.bandMix)this.kernel.setBandMix(this.bandMix);
      const pair=this.kernel.process(left*this.preGain,right*this.preGain);
      this.wet[0][pos]=pair[0];this.wet[1][pos]=pair[1];
      const offset=pos-this.pad,at=offset<0?offset+this.length:offset;
      this.output[0]=this.wet[0][at]*this.activeMix+this.dry[0][read]*(1-this.activeMix);
      this.output[1]=this.wet[1][at]*this.activeMix+this.dry[1][read]*(1-this.activeMix);
    }else{this.output[0]=this.dry[0][read];this.output[1]=this.dry[1][read];}
    this.position=read;return this.output;
  }
}
