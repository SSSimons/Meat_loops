// Independent Peak-only envelope/controller; explicit clock, no host or devices.
const finite=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function normalizePeakController(effect){
  if(!effect||!finite(effect.peakBase,0,1)||!finite(effect.peakAmount,-2.000001,2.000001)||
    !Number.isInteger(effect.peakDecayRaw)||!finite(effect.peakDecayRaw,5,128)||effect.peakTension!==0||
    typeof effect.muteOutput!=='boolean'||effect.lfoEnabled!==false||effect.rampControllers!==false)return null;
  const links=effect.controllerLinks??[];
  if(!Array.isArray(links)||links.length>32)return null;
  const seen=new Set();
  for(const link of links){
    if(!link||link.output!==1||link.formula!=='1-Input'||link.target?.scope!=='insert'||link.target.parameter!=='volume'||
      !Number.isInteger(link.target.id)||!finite(link.target.id,0,500)||seen.has(link.target.id))return null;
    seen.add(link.target.id);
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
  process(left,right=left){
    const l=Number.isFinite(left)?left:0,r=Number.isFinite(right)?right:0;
    const level=Math.max(Math.abs(l),Math.abs(r));
    this.envelope=Math.max(0,this.envelope-this.releasePerSample,level>=10**(-50/20)?level:0);
    const peak=clamp(this.p.peakBase+this.p.peakAmount*this.envelope,0,1);
    if(peak!==this.peak){this.peak=peak;this.controllerGain=invertedPeakMixerGain(peak);}
    this.output[0]=this.p.muteOutput?0:l;this.output[1]=this.p.muteOutput?0:r;return this.output;
  }
}
