// Shared parameter model for browser AudioWorklets and a future desktop host.
import {normalizeBlood,BLOOD_PARAMETERS} from './blood-dsp.js';
import {normalizeReverb,REVERB_PARAMETERS,reverbTailSeconds} from './reverb-dsp.js';
import {normalizeMaximus,maximusLatencySamples,maximusTailSeconds} from './maximus-dsp.js';
import {EXTRA_FX_CONTROLS,normalizeExtraEffect,luxeTailSeconds,HARMOR_CHORUS_MAX_DELAY} from './extra-effects.js';
export const NIGHT_FX_TYPES=new Set(['bloodOverdrive','reeverb2','maximus',...Object.keys(EXTRA_FX_CONTROLS)]);
export function normalizeNightEffect(effect){
  let value=EXTRA_FX_CONTROLS[effect.type]?normalizeExtraEffect(effect):effect.type==='bloodOverdrive'?normalizeBlood(effect):effect.type==='reeverb2'?normalizeReverb(effect):normalizeMaximus(effect);
  if(effect.type==='reeverb2'){
    const hasBeats=typeof effect.predelayBeats==='number'&&Number.isFinite(effect.predelayBeats);
    value={...value,predelayTempo:effect.predelayTempo===true&&hasBeats,predelayBeats:hasBeats?Math.max(0,Math.min(64,effect.predelayBeats)):0};
  }
  return {...effect,...value,enabled:effect.enabled!==false,wet:Number.isFinite(effect.wet)?Math.max(0,Math.min(1,effect.wet)):1,approximate:true};
}
export const MAXIMUS_PARAMETERS=['crossoverLowHz','crossoverHighHz','lowCutHz','bandMix'];
export const nightFxParameters=type=>EXTRA_FX_CONTROLS[type]?Object.keys(EXTRA_FX_CONTROLS[type]):type==='bloodOverdrive'?BLOOD_PARAMETERS:type==='reeverb2'?REVERB_PARAMETERS:MAXIMUS_PARAMETERS;
export const NIGHT_FX_CONTROLS={
  ...EXTRA_FX_CONTROLS,
  bloodOverdrive:{preBand:['Pre Band',0,1,.001],color:['Color',0,1,.001],preAmp:['Pre Amp',0,1,.001],x100:['×100',0,1,1],postFilter:['Post Filter',0,1,.001],postGain:['Post Gain',0,1,.001]},
  reeverb2:{decay:['Decay · s',.05,20,.01],predelay:['Predelay · s',0,2,.001],size:['Room size',0,1,.01],diffusion:['Diffusion',0,1,.01],
    damping:['Damping · Hz (0 = off)',0,22000,1],lowCut:['Low cut · Hz (0 = off)',0,20000,1],highCut:['High cut · Hz (0 = off)',0,22000,1],
    dry:['Dry',0,12,.01],early:['Early reflections',0,12,.01],wetLevel:['Reverb level',0,12,.01],stereo:['Stereo',-1,1,.01],
    bassMultiplier:['Bass decay multiplier',.2,3,.01],bassCrossover:['Bass crossover · Hz',20,20000,1],modulation:['Modulation',0,1,.01],modSpeed:['Mod speed',0,1,.001],side:['SIDE excitation',0,1,1]},
  maximus:{crossoverLowHz:['Low crossover · Hz',20,10000,1],crossoverHighHz:['High crossover · Hz',30,22000,1],lowCutHz:['Low cut · Hz',0,500,1],bandMix:['LMH mix',0,1,.01]},
};
// The host keeps automated bypass slots running and crossfades delayed dry/wet.
// Inclusion is decided by the caller; intrinsic kernel latency ignores bypass.
export const nightFxLatencySamples=(effect,rate)=>effect.type==='maximus'?maximusLatencySamples({...effect,enabled:true},rate):0;
export function reverbPredelaySeconds(effect,bpm=120){
  if(effect.predelayTempo!==true)return effect.predelay;
  const tempo=Number.isFinite(bpm)?Math.max(10,Math.min(999,bpm)):120;
  const beats=Number.isFinite(effect.predelayBeats)?Math.max(0,Math.min(64,effect.predelayBeats)):0;
  return Math.min(2,beats*60/tempo);
}
export const nightFxTailSeconds=effect=>effect.type==='frequencyShifter'?Math.min(8,.3/Math.max(.03,1-Math.abs(effect.shiftFeedback||0))):effect.type==='luxeVerb'?luxeTailSeconds(effect,10):effect.type==='reeverb2'?reverbTailSeconds({...effect,predelay:effect.predelayTempo?reverbPredelaySeconds(effect,10):effect.predelay}):effect.type==='maximus'?maximusTailSeconds(effect):effect.type==='harmorChorus'?HARMOR_CHORUS_MAX_DELAY:.02;
export function nightFxStructure(effect){return [effect.type,effect.slot,effect.enabled,effect.wet,
  ...(effect.type==='maximus'?[effect.lookaheadMs,effect.masterLookaheadMs,effect.linearPhase??effect.sourceLinearPhase,effect.oversampling??effect.sourceOversamplingIndex]:[])];}

// Separate processor classes keep unused AudioParam arrays out of each block.
// The generic legacy processor remains registered for saved test/host adapters.
export function nightFxProcessorName(type){
  if(!Object.hasOwn(NIGHT_FX_CONTROLS,type))throw new TypeError('Unknown effect processor type');
  return 'vital-night-effect-'+type;
}
