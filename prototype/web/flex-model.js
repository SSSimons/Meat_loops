/* Independent FLEX control adapter and analytic source recipes. Recovered
 * numeric controls are separate from the analytic source; no bank/waves/DLL. */
const bound=(v,d,a,b)=>typeof v==='number'&&Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
const text=v=>typeof v==='string'?v.slice(0,1024):'';
import {FLEX_808_SOURCE_PITCH} from './flex-source-pitch.js';
import {FLEX_PROGRAMS} from './flex-programs.js';
import {CRUSHSPEAK_PROGRAM,FLATTENED_LIMITER} from './flex-night-programs.js';
import {FLATTENED_PROFILE} from './flex-flattened-profile.js';
import {normalizeMaximus} from './maximus-dsp.js';
import {flexDecodedEnvelopeSettings} from './flex-control-laws.js';
const recipe=(identity,id,layers,params,filterEnvelope)=>Object.freeze({identity:Object.freeze(identity),id,layers:Object.freeze(layers.map(Object.freeze)),params:Object.freeze(params),filterEnvelope:Object.freeze(filterEnvelope)});
const common={resonance:.7,hold:0,detune:3,drive:0,brightness:.6,blend:.5,octave:0,gain:1,pan:0};
const strollProgram=FLEX_PROGRAMS.find(p=>p.bank==='Arksun Cityscape'&&p.preset==='Just Strollin');
const crushZone=CRUSHSPEAK_PROGRAM.source.zoneControls;
export const FLEX_SOURCE_RECIPES=Object.freeze([
  recipe(['Mobile Tuned 808 Bass','808 Clean'],'808-clean',[
    {shape:'sine',level:.9,ratio:FLEX_808_SOURCE_PITCH.carrierRatio,detune:0,pan:0},{shape:'rounded',level:.1,ratio:FLEX_808_SOURCE_PITCH.carrierRatio,detune:0,pan:0}],
    {...common,cutoff:5000,attack:.003,decay:.7,sustain:.68,release:.12,detune:0,brightness:.1},
    {attack:.001,hold:0,decay:.16,sustain:0,release:.07,octaves:.35}),
  recipe(['Olbaid Compendium','Driving Through'],'driving-through',[
    {shape:'string',level:.44,ratio:1,detune:-1,pan:-.3},{shape:'string',level:.44,ratio:1,detune:1,pan:.3},{shape:'sine',level:.12,ratio:1,detune:0,pan:0}],
    {...common,cutoff:3600,attack:.004,decay:.28,sustain:.3,release:.2,detune:4,brightness:.72},
    {attack:.002,hold:0,decay:.2,sustain:.05,release:.12,octaves:1.7}),
  recipe(['Arksun Cityscape','Creeper Drone'],'creeper-drone',[
    {shape:'reed',level:.42,ratio:1,detune:-1,pan:-.5},{shape:'reed',level:.42,ratio:1,detune:1,pan:.5},{shape:'sine',level:.16,ratio:1,detune:0,pan:0}],
    {...common,cutoff:1900,attack:.12,decay:.7,sustain:.78,release:.65,detune:7,brightness:.5,resonance:1.7},
    {attack:.3,hold:0,decay:.9,sustain:.55,release:.4,octaves:1.4}),
  recipe(['Arksun Cityscape','Just Strollin'],'just-strollin',
    [-.5,-1/6,1/6,.5].map(detune=>({shape:'hollow',level:.25,ratio:1,detune,pan:0})),
    {...common,cutoff:4600,...strollProgram.source.envelope,attack:.001,detune:10,brightness:.65,resonance:1.2},
    {...strollProgram.source.filterEnvelope,attack:.001,octaves:1.2}),
  recipe(['Mobile Synth Pluck','Synpluck Plectrum'],'synpluck-plectrum',[
    {shape:'string',level:.7,ratio:1,detune:-1,pan:-.25},{shape:'rounded',level:.3,ratio:1,detune:1,pan:.25}],
    {...common,cutoff:6200,attack:.002,decay:.36,sustain:.08,release:.2,detune:2,brightness:.8},
    {attack:.001,hold:0,decay:.22,sustain:0,release:.12,octaves:1.5}),
  recipe(['Mobile Tuned 808 Bass','808 Flattened'],'808-flattened',[
    {shape:'flattened',level:1,ratio:FLATTENED_PROFILE.carrierRatio,detune:0,pan:0}],
    {...common,cutoff:20000,attack:.001,decay:.181,sustain:1,release:.01345,detune:0,brightness:1},
    {attack:.001,hold:0,decay:1.176,sustain:.5,release:.00283,octaves:0}),
  recipe(['Olbaid Compendium','Crushspeak Now'],'crushspeak-now',[
    {shape:'ramp',level:1,ratio:1,detune:0,pan:0}],
    // Mode 3 uses a 127-semitone cutoff range and two resonant LP stages.
    {...common,cutoff:14.35*2**(127*crushZone[3]/12),resonance:18*crushZone[4],
      attack:.008,decay:.3,sustain:.6,release:.25,brightness:.98,detune:0},
    {attack:.005,hold:0,decay:.3,sustain:.2,release:.2,octaves:0}),
  recipe(['General Midi Library','Harp'],'gm-harp',[
    {shape:'harp',level:.8,ratio:1,detune:0,pan:0},{shape:'sine',level:.2,ratio:1,detune:0,pan:0}],
    {...common,cutoff:4800,attack:.002,decay:.43,sustain:.035,release:.18,detune:0,brightness:.78},
    {attack:.002,hold:0,decay:.17,sustain:0,release:.12,octaves:1.3}),
]);
const generic=recipe(['',''],'generic', [{shape:'rounded',level:.6,ratio:1,detune:-1,pan:-.2},{shape:'reed',level:.4,ratio:1,detune:1,pan:.2}],
  {...common,cutoff:5000,attack:.008,decay:.3,sustain:.6,release:.25},{attack:.005,hold:0,decay:.3,sustain:.2,release:.2,octaves:.8});
export function flexSourceRecipe(patch={}){
  return FLEX_SOURCE_RECIPES.find(p=>p.identity[0]===patch?.bank&&p.identity[1]===patch?.preset)||generic;
}
const flattenedProgram={bank:'Mobile Tuned 808 Bass',preset:'808 Flattened',limiter:FLATTENED_LIMITER,source:{
  envelopeControls:FLATTENED_PROFILE.envelopeControls,filterEnvelopeControls:FLATTENED_PROFILE.filterEnvelopeControls}};
const nightPrograms=[flattenedProgram,CRUSHSPEAK_PROGRAM];
// One contract for complete and partially recovered programs. Missing routing
// means no recovered routes, not an exceptional master/voice creation path.
export function normalizeFlexProgram(program){
  if(!program||typeof program!=='object'||typeof program.bank!=='string'||typeof program.preset!=='string')return null;
  const list=value=>Array.isArray(value)?value:[];
  const macro=r=>r&&Number.isInteger(r.macro)&&r.macro>=1&&r.macro<=8&&Number.isFinite(r.amount)&&Math.abs(r.amount)<=1;
  return {...program,source:program.source&&typeof program.source==='object'&&!Array.isArray(program.source)?program.source:{},
    macroNames:list(program.macroNames).slice(0,8),
    macroRoutes:list(program.macroRoutes).filter(r=>macro(r)&&Number.isInteger(r.zoneParameter)&&r.zoneParameter>=0&&r.zoneParameter<4096),
    fxMacroRoutes:list(program.fxMacroRoutes).filter(r=>macro(r)&&Number.isInteger(r.effect)&&r.effect>=0&&r.effect<256&&Number.isInteger(r.parameter)&&r.parameter>=0&&r.parameter<4096)};
}
export const flexProgram=patch=>{
  const matches=p=>p.bank===patch?.bank&&p.preset===patch?.preset;
  const program=FLEX_PROGRAMS.find(matches)||nightPrograms.find(matches);
  return normalizeFlexProgram(program)||undefined;
};
export function flexMacroValues(patch={}){return Array.from({length:8},(_,i)=>bound(patch.controls?.['macro'+(i+1)],bound(patch.macros?.[i],0,0,1),0,1));}
export function flexProgramValues(patch={}){
  const program=flexProgram(patch);if(!program)return null;
  const macros=flexMacroValues(patch),zone={...program.source?.zoneControls};
  for(const r of program.macroRoutes||[]){
    if(!Number.isInteger(r.macro)||r.macro<1||r.macro>8||!Number.isFinite(r.amount)||!Number.isFinite(zone[r.zoneParameter]))continue;
    zone[r.zoneParameter]=bound(zone[r.zoneParameter]+macros[r.macro-1]*r.amount,0,0,1);
  }
  return {program,macros,zone};
}
// Names/units are decoded by the importer. Unknown fields stay opaque instead of
// inventing macro assignments from a preset or channel name.
export const FLEX_CONTROL_NAMES=Object.freeze(['pitch','finePitch','pan','gain','cutoff','resonance',
  'ampAttack','ampHold','ampDecay','ampSustain','ampRelease','filterAttack','filterHold','filterDecay','filterSustain','filterRelease',
  'macro1','macro2','macro3','macro4','macro5','macro6','macro7','macro8','filterEnvAmount',
  'postCutoff','postResonance','postFilterType','delayType','delayMix','delayTime','delayFeedback','delayModulation','delayColor',
  'reverbMix','reverbDecay','reverbSize','reverbModulation','reverbColor','limiterPreGain','delayEnabled','reverbEnabled',
  'postFilterEnabled','limiterEnabled','limiterMix','limiterType','reverbModSpeed']);
export function normalizeFlexPatch(value={}){
  if(!value||typeof value!=='object')value={};
  const controls={};for(const key of FLEX_CONTROL_NAMES)if(typeof value.controls?.[key]==='number'&&Number.isFinite(value.controls[key]))controls[key]=bound(value.controls[key],.5,0,1);
  const patch={version:1,profile:text(value.profile)||'flex-independent',bank:text(value.bank),preset:text(value.preset),controls};
  patch.sourceProfile=flexSourceRecipe(patch).id;
  const program=flexProgram(patch);
  const limiter=value.limiter||program?.limiter;
  if(limiter?.profile==='flex-custom-maximus-v1'&&limiter.state&&typeof limiter.state==='object'&&!Array.isArray(limiter.state)){
    const state=normalizeMaximus(limiter.state),factory=program?.limiter?.state;
    // Earlier factory snapshots stored the Hz and slopes, but omitted the
    // original selectors. Restore only missing metadata, never edited values.
    if(factory?.version===10&&state.version===10&&factory.sourceCrossoverLowSlope===0&&
       factory.sourceCrossoverHighSlope===0&&factory.sourceFirFilter===false&&
       ['schema','sourceCrossoverLowSlope','sourceCrossoverHighSlope','sourceFirFilter'].every(k=>state[k]===undefined)&&
       ['crossoverLowHz','crossoverHighHz','crossoverLowSlopeDb','crossoverHighSlopeDb','lookaheadMs',
        'masterLookaheadMs','lowCutHz','oversampling'].every(k=>limiter.state[k]===factory[k])){
      Object.assign(state,{schema:factory.schema,sourceCrossoverLowSlope:0,sourceCrossoverHighSlope:0,sourceFirFilter:false});
    }
    patch.limiter={profile:'flex-custom-maximus-v1',state};
  }
  if(program)patch.macroNames=(program.macroNames||[]).slice(0,8);
  if(Array.isArray(value.macros))patch.macros=value.macros.slice(0,8).map(v=>bound(v,0,0,1));
  if(Array.isArray(value.raw?.parameters))patch.raw={parameters:value.raw.parameters.slice(0,128).map(v=>bound(v,0,0,1)),
    parameterVersion:Math.round(bound(value.raw.parameterVersion,2,0,65535)),tailVersion:Math.round(bound(value.raw.tailVersion,65537,0,0xffffffff)),
    opaqueRecords:Array.isArray(value.raw.opaqueRecords)?value.raw.opaqueRecords.slice(0,8).map(r=>({kind:Math.round(bound(r?.kind,0,0,65535)),bytes:Math.round(bound(r?.bytes,0,0,65536)),sha256:/^[a-f0-9]{64}$/.test(r?.sha256)?r.sha256:''})):[]};
  patch.fidelity={nativeDSP:false,bankDecoded:false,sourceBankDecoded:false,sourceBasis:'independent-analytic',controlLaw:'independent-approximation',
    presetProgramDecoded:program?'partial':false,macroRoutingDecoded:!!((program?.macroRoutes?.length||0)+(program?.fxMacroRoutes?.length||0)),limiterStateDecoded:!!patch.limiter,
    parametersDecoded:value.fidelity?.parametersDecoded==='partial'?'partial':false,controlRevision:Math.round(bound(value.fidelity?.controlRevision,1,1,255))};
  return patch;
}
const envelopePhases=Object.freeze(['attack','hold','decay','sustain','release']);
/** Compiled physical envelopes affect new defaults for the exact bank/preset.
 * A normalized program base, when present, is authoritative. Existing explicit
 * instrument params are still merged by normalizeFlexParams after defaults. */
export function flexEnvelopeDefaults(patch,prefix='amp'){
  const recipe=flexSourceRecipe(patch),source=flexProgram(patch)?.source;
  const result={...(prefix==='amp'?Object.fromEntries(envelopePhases.map(key=>[key,recipe.params[key]])):recipe.filterEnvelope)};
  const compiled=flexDecodedEnvelopeSettings(prefix==='amp'?source?.envelopeControls:source?.filterEnvelopeControls)
    ||(prefix==='amp'?source?.envelope:source?.filterEnvelope);
  for(const key of envelopePhases){
    if(!Number.isFinite(compiled?.[key]))continue;
    result[key]=bound(compiled[key],result[key],key==='attack'?.001:0,key==='sustain'?1:key==='hold'?10:32.768);
  }
  return result;
}
export function flexInstrumentDefaults(patch){return {...flexSourceRecipe(patch).params,...flexEnvelopeDefaults(patch)};}
// Fallback for programs without decoded normalized envelope bases, and for
// explicitly edited Meat Loops envelope values. This multiplier belongs to Meat Loops.
const multiplier=v=>2**((bound(v,.5,0,1)-.5)*8);
export function normalizeFlexParams(patch,params={}){
  const defaults=flexInstrumentDefaults(patch),p={...defaults,...params};
  const output={...defaults};
  for(const [key,min,max] of [['cutoff',30,20000],['resonance',.1,18],['attack',.001,4],['hold',0,4],['decay',.004,6],['sustain',0,1],['release',.008,6],['detune',0,45],['drive',0,1],['brightness',0,1],['blend',0,1],['octave',-3,3],['gain',0,4],['pan',-1,1]]){
    const isEnvelope=envelopePhases.includes(key);
    output[key]=bound(p[key],defaults[key]??0,isEnvelope?Math.min(min,defaults[key]):min,isEnvelope?Math.max(max,defaults[key]):max);
  }
  output.octave=Math.round(output.octave);
  output.waveform=['sine','triangle','square','sawtooth'].includes(p.waveform)?p.waveform:'sawtooth';
  return output;
}
export function flexVoiceSettings(patchValue,params={}){
  const patch=normalizeFlexPatch(patchValue),c=patch.controls,output=normalizeFlexParams(patch,params);
  const program=flexProgram(patch),defaults=flexInstrumentDefaults(patch),decodedAmp=flexDecodedEnvelopeSettings(program?.source?.envelopeControls,c),
    decodedFilter=flexDecodedEnvelopeSettings(program?.source?.filterEnvelopeControls,c,'filter');
  for(const key of ['attack','hold','decay','sustain','release']){
    const control=c[`amp${key[0].toUpperCase()+key.slice(1)}`];
    // Saved explicit edits remain physical Meat Loops settings. Applying a decoded
    // factory base over them would discard the user's envelope changes.
    if(decodedAmp&&output[key]===defaults[key])output[key]=key==='attack'?Math.max(.001,decodedAmp[key]):decodedAmp[key];
    else if(control!==undefined)output[key]=Math.min(key==='sustain'?1:key==='hold'?4:6,output[key]*multiplier(control));
  }
  output.filterEnvelope=flexEnvelopeDefaults(patch,'filter');
  for(const key of ['attack','hold','decay','sustain','release']){
    const v=c[`filter${key[0].toUpperCase()+key.slice(1)}`];
    if(decodedFilter)output.filterEnvelope[key]=key==='attack'?Math.max(.001,decodedFilter[key]):decodedFilter[key];
    else if(v!==undefined)output.filterEnvelope[key]=Math.min(key==='sustain'?1:6,output.filterEnvelope[key]*multiplier(v));
  }
  if(c.filterEnvAmount!==undefined)output.filterEnvelope.octaves*=multiplier(c.filterEnvAmount);
  output.cutoffCents=c.cutoff===undefined?0:(c.cutoff-.5)*12000;
  if(c.resonance!==undefined)output.resonance=bound(output.resonance*multiplier(c.resonance),output.resonance,.1,18);
  output.pitchCents=(c.pitch===undefined?0:(c.pitch-.5)*4800)+(c.finePitch===undefined?0:(c.finePitch-.5)*200);
  if(c.pan!==undefined)output.pan=bound(output.pan+(c.pan-.5)*2,0,-1,1);
  const recovered=flexProgramValues(patch);
  if(recovered){
    const {zone,program}=recovered,baseline=program.source?.zoneControls||{};
    // Destinations/depths come from the program. The target filter/spectrum
    // transfer laws remain the independent Spectra approximation.
    const known=key=>Number.isFinite(baseline[key])&&Number.isFinite(zone[key]);
    if(zone[33]===1&&Math.round(zone[34]*127)===5&&zone[46]===0&&zone[41]===1&&
       zone[36]===0&&zone[669]===.5&&[35,38,40,665,673].every(known))
      output.simpleRamp=flexSimpleRamp(zone);
    if(output.simpleRamp&&Math.round(zone[2]*127)===3){
      output.cascade=true;
      // Web Audio lowpass Q is expressed in dB. Each stage has Q=1/(2√(1-.99r)).
      output.stageQ=-10*Math.log10(4*(1-.99*output.resonance/18));
    }
    if(known(3)){
      const cents=(zone[3]-baseline[3])*12000;
      output.cutoffCents+=cents;
      if(program.fxMacroRoutes.some(r=>r.effect===9&&r.mode===1&&r.macro===1))
        output.highpassCents=cents;
    }
    if(known(36)&&baseline[36]>0)output.detune=bound(output.detune*zone[36]/baseline[36],output.detune,0,45);
    if(known(49))output.brightness=bound(output.brightness+(zone[49]-baseline[49]),output.brightness,0,1);
    const lfo=program.source?.pitchLfoControls;
    if(Number.isInteger(lfo?.rateParameter)&&Number.isInteger(lfo?.depthParameter)&&known(lfo.rateParameter)&&known(lfo.depthParameter)){
      const periods=[318.0710144,13.3640003,4.4829998,1.92700005,.87699997,.444000006,.201000005,.074000001,.01];
      const t=bound(zone[lfo.rateParameter],0,0,1)*7.99999,i=Math.floor(t),f=t-i;
      output.vibrato={hz:1/(periods[i]*(1-f)+periods[i+1]*f),cents:(bound(zone[lfo.depthParameter],.5,0,1)-.5)*9600};
    }
  }
  // Decoded FLEX output gain belongs after its shared master FX/limiter.
  // params.gain still controls the independent source, before shared processing.
  return output;
}
export function flexEnvelopeLevel(age,settings){
  const t=Math.max(0,age),a=Math.max(.00001,settings.attack),h=Math.max(0,settings.hold||0),d=Math.max(.00001,settings.decay),s=bound(settings.sustain,1,0,1);
  if(t<a)return t/a;if(t<a+h)return 1;if(t<a+h+d)return 1-(1-s)*(t-a-h)/d;return s;
}
export function flexEnvelopeAt(age,gate,settings){
  if(age<=gate)return flexEnvelopeLevel(age,settings);
  return flexEnvelopeLevel(gate,settings)*Math.max(0,1-(age-gate)/Math.max(.00001,settings.release));
}
export function flexTailSeconds(patch,params={}){return flexVoiceSettings(patch,params).release;}
// Phase-locked, undetuned unison with symmetric panorama. Both sides sum to
// the same waveform, so one oscillator suffices. AM squares that sum, not
// the individual voices. Keep the oscillator volume off the AM branch.
function flexSimpleRamp(zone){
  const voices=Math.trunc(1+7*zone[35]),spread=zone[38];
  const trim=10**(-.3*(1-2**(1-voices)));
  let sum=0;
  for(let i=0;i<voices;i++){
    const pan=voices===1?.5:.5+spread*(i/(voices-1)-.5);
    sum+=pan*(2.5855727-1.1711457*pan)*trim;
  }
  const level=x=>x*(.247223+x*(.98435*x-.231573));
  const center=.5*(1.828-.5*.828)*1.4144272;
  return {voices,phase:zone[40]*.999,linear:sum*center*level(zone[665]),square:sum*sum*level(zone[673])};
}

// Fourier series of x=2*phase-1 and x²-1/3. DC is excluded from PeriodicWave.
// The original 2048-point rising ramp has its discontinuity half a sample
// before index zero. Rotate sine and cosine together on a mid-note seek.
export function flexRampHarmonics(ramp,cycles,count,brightness=.98){
  const real=new Float32Array(count+1),imag=new Float32Array(count+1);
  const phase=2*Math.PI*(ramp.phase+cycles+1/4096);
  for(let h=1;h<=count;h++){
    const k=2/(Math.PI*h),c=Math.cos(phase*h),s=Math.sin(phase*h);
    const tilt=h**(brightness-.98);
    real[h]=tilt*(ramp.square*k*k*c-ramp.linear*k*s);
    imag[h]=tilt*(-ramp.linear*k*c-ramp.square*k*k*s);
  }
  return {real,imag};
}
export function flexHarmonics(shape,brightness=.5,maxHarmonics=64){
  const count=Math.round(bound(maxHarmonics,64,1,64)),real=new Float32Array(count+1),imag=new Float32Array(count+1),b=bound(brightness,.5,0,1);
  for(let h=1;h<=count;h++){
    if(shape==='flattened'){real[h]=FLATTENED_PROFILE.real[h];imag[h]=FLATTENED_PROFILE.imag[h];continue;}
    let value=0;
    if(shape==='sine')value=h===1?1:0;
    else if(shape==='ramp')value=1/h**(2-b);
    else if(shape==='rounded')value=h%2?(h%4===1?1:-1)/h**(2.5-b):0;
    else if(shape==='hollow')value=(h%2?1:.08)/h**(1.2+(1-b)*1.8);
    else if(shape==='reed')value=(h%2?1:.35)*(.65+.35*Math.exp(-(((h-5)/3)**2)))/h**(1.1+(1-b)*1.5);
    else if(shape==='harp')value=(h===1?1:(1-Math.cos(h*Math.PI*.32))/h**(1.65+(1-b)*1.3));
    else value=(.72+.28*Math.cos(h*.7))/h**(1.1+(1-b)*1.7);
    imag[h]=value;
  }
  return {real,imag};
}
