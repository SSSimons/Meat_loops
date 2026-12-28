// Independent Peak and sine envelope/controller; explicit clock, no host or devices.
const finite=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function normalizePeakController(effect){
  if(!effect||!finite(effect.peakBase,0,1)||!finite(effect.peakAmount,-2.000001,2.000001)||
    !Number.isInteger(effect.peakDecayRaw)||!finite(effect.peakDecayRaw,5,128)||!finite(effect.peakTension,-1,1)||
    typeof effect.muteOutput!=='boolean'||typeof effect.lfoEnabled!=='boolean'||effect.rampControllers!==false)return null;
  if(effect.lfoEnabled&&(!finite(effect.lfoBase,0,1)||!finite(effect.lfoAmount,-1.000001,1.000001)||
    !finite(effect.lfoSpeed,200/65536,1)||!finite(effect.lfoPhase,0,1)))return null;
  const links=effect.controllerLinks??[],ppq=effect.controllerPpq??96;
  if(!Array.isArray(links)||links.length>32||!Number.isInteger(ppq)||!finite(ppq,4,32767))return null;
  const seen=new Set();
  for(const link of links){
    const t=link?.target;
    if(!t||!Number.isInteger(t.id)||!finite(t.id,0,500))return null;
    if(t.scope==='insert'){
      if(link.output!==1||link.formula!=='1-Input'||t.parameter!=='volume')return null;
    }else{
      if(t.scope!=='effect'||!Number.isInteger(t.slot)||!finite(t.slot,0,9)||
        !(link.output===1||link.output===2&&effect.lfoEnabled))return null;
      if(t.parameter==='wet'){
        if(link.formula!=='1-Input*1.6'||link.output!==1)return null;
      }else if(!['Input','1-Input'].includes(link.formula)||!['volume','splitLowDb','frequency','gainDb'].includes(t.parameter))return null;
      if(['frequency','gainDb'].includes(t.parameter)&&(!Number.isInteger(t.band)||!finite(t.band,0,6)))return null;
    }
    const key=[t.scope,t.id,t.slot,t.parameter,t.band].join('/');
    if(seen.has(key))return null;
    seen.add(key);
  }
  return {...effect,controllerLinks:links.map(link=>({...link,target:{...link.target}})),type:'peakController',implementationStatus:'partial',approximate:true};
}
export const peakControllerMemoryBytes=()=>16;
export const peakControllerTailSeconds=()=>0; // Audio path is muted or exact passthrough.
export const invertedPeakMixerGain=peak=>Math.expm1(Math.log(11)*clamp(1-peak,0,1.25))/10;
export class PeakControllerKernel{
  constructor(effect,sampleRate=48000,bpm=120){
    this.p=normalizePeakController(effect);if(!this.p)throw new TypeError('Unsupported Peak Controller profile');
    if(!finite(sampleRate,8000,384000))throw new RangeError('Invalid Peak Controller sample rate');
    this.curve=.1*Math.expm1(Math.log(1001)*Math.abs(this.p.peakTension));
    this.logCurve=Math.log1p(this.curve);
    if(this.p.lfoEnabled){
      const ppq=this.p.controllerPpq??96;
      const ticks=Math.max(3,Math.round(Math.expm1(Math.log(1001)*this.p.lfoSpeed)*Math.floor(ppq/4)*24.576/48));
      this.cyclesPerBeat=ppq/ticks;
    }
    this.sampleRate=sampleRate;this.output=new Float64Array(2);this.bpm=NaN;this.setTempo(bpm);this.reset();
  }
  setTempo(bpm){
    if(!finite(bpm,10,999))throw new RangeError('Invalid Peak Controller tempo');
    this.bpm=bpm;
    // Statically recovered native decrement per host tick is
    // .0192 * (10001^(raw/128)-1) / PPQ. Use a continuous equivalent at
    // PPQ*BPM/60 ticks/sec, not a wall-clock timer or per-render-block falloff.
    this.releasePerSample=.0192*Math.expm1(Math.log(10001)*this.p.peakDecayRaw/128)*bpm/(60*this.sampleRate);
  }
  reset(){this.envelope=0;this.peak=this.p.peakBase;this.controllerGain=invertedPeakMixerGain(this.peak);this.output.fill(0);}
  lfoAt(beat){
    if(!this.p.lfoEnabled)return 0;
    const wave=.5+.5*Math.sin(2*Math.PI*(this.p.lfoPhase+beat*this.cyclesPerBeat));
    return clamp(this.p.lfoBase+this.p.lfoAmount*wave,0,1);
  }
  process(left,right=left){
    const l=Number.isFinite(left)?left:0,r=Number.isFinite(right)?right:0;
    const level=Math.max(Math.abs(l),Math.abs(r));
    this.envelope=Math.max(0,this.envelope-this.releasePerSample,level>=10**(-50/20)?level:0);
    let value=this.envelope;
    if(this.curve){
      value=Math.min(value,1);
      value=this.p.peakTension<0?Math.expm1(this.logCurve*value)/this.curve:
        1-Math.expm1(this.logCurve*(1-value))/this.curve;
    }
    const peak=clamp(this.p.peakBase+this.p.peakAmount*value,0,1);
    if(peak!==this.peak){this.peak=peak;this.controllerGain=invertedPeakMixerGain(peak);}
    this.output[0]=this.p.muteOutput?0:l;this.output[1]=this.p.muteOutput?0:r;return this.output;
  }
}
