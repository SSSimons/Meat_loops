// Independent Web Audio effects. FL DLLs are never loaded by this module.
// Decoded state and approximation limits: research/razeb_20261017/effects.md.
import {hasDsp} from './dsp-context.js';
import {targetKey} from './automation.js';
import {normalizeDynamics,DYNAMICS_PARAMETERS,dynamicsLatencySamples} from './dynamics-dsp.js';
import {NIGHT_FX_TYPES,NIGHT_FX_CONTROLS,normalizeNightEffect,nightFxParameters,nightFxLatencySamples,nightFxTailSeconds,nightFxProcessorName} from './night-fx-model.js';
import {maximusMemoryBytes} from './maximus-dsp.js';
import {extraEffectMemoryBytes} from './extra-effects.js';
import {normalizePatcherGraph,planPatcherGraph,createPatcherGraph,preparePatcherControlledGraph} from './patcher-graph.js';
import {compilePatcherControls} from './patcher-control-graph.js';
import {normalizePatcherPrimitive,createPatcherPrimitive} from './patcher-primitives.js';
import {normalizePatcherModulation,createPatcherModulation,patcherModulationMemoryBytes,patcherModulationTailSeconds} from './patcher-modulation.js';
import {normalizeFlangus,flangusMemoryBytes,flangusTailSeconds} from './flangus-dsp.js';
import {createFlangus} from './flangus-voice.js';
import {normalizeWaveShaper,waveShaperMemoryBytes,waveShaperLatencySamples,waveShaperTailSeconds} from './waveshaper-dsp.js';
import {createWaveShaper} from './waveshaper-voice.js';
import {normalizeStrollEffect,strollEffectMemoryBytes,strollEffectTailSeconds} from './stroll-effects-dsp.js';
import {createStrollEffect} from './stroll-effects-voice.js';
import {DELAY3_CONTROLS} from './delay3-color.js';
import {XY_TYPES,XY_CONTROLS,normalizeXY,xyMemoryBytes,xyTailSeconds} from './effector-dsp.js';
import {normalizeConvolver,createConvolver,convolverMemoryBytes} from './convolver-voice.js';
import {normalizeSpreader,spreaderMemoryBytes,spreaderTailSeconds} from './spreader-dsp.js';
import {createSpreader} from './spreader-voice.js';
import {normalizePanomatic} from './panomatic-dsp.js';
import {createPanomatic} from './panomatic-voice.js';
import {normalizeHyperChorus,hyperChorusMemoryBytes,hyperChorusTailSeconds} from './hyperchorus-dsp.js';
import {createHyperChorus} from './hyperchorus-voice.js';
import {normalizeVintagePhaser,vintagePhaserMemoryBytes,vintagePhaserTailSeconds} from './vintage-phaser-dsp.js';
import {createVintagePhaser} from './vintage-phaser-voice.js';
import {normalizeStereoShaper,stereoShaperMemoryBytes,stereoShaperTailSeconds} from './stereo-shaper-dsp.js';
import {createStereoShaper} from './stereo-shaper-voice.js';
import {normalizeVintageChorus,vintageChorusMemoryBytes,vintageChorusTailSeconds} from './vintage-chorus-dsp.js';
import {createVintageChorus} from './vintage-chorus-voice.js';
import {normalizeDistructor,distructorMemoryBytes,distructorTailSeconds,distructorLatencySamples} from './distructor-dsp.js';
import {createDistructor} from './distructor-voice.js';
import {normalizePitchShifter,pitchShifterMemoryBytes,pitchShifterLatencySamples,pitchShifterTailSeconds} from './pitch-shifter-dsp.js';
import {createPitchShifter} from './pitch-shifter-voice.js';
import {normalizePitcher,pitcherMemoryBytes,pitcherLatencySamples,pitcherTailSeconds} from './pitcher-dsp.js';
import {createPitcher} from './pitcher-voice.js';
import {normalizeLovePhilter,lovePhilterMemoryBytes,lovePhilterLatencySamples,lovePhilterTailSeconds} from './love-philter-dsp.js';
import {createLovePhilter} from './love-philter-voice.js';
import {normalizePeakController,peakControllerMemoryBytes,peakControllerTailSeconds} from './peak-controller-dsp.js';
import {createPeakController} from './peak-controller-voice.js';
import {normalizeFastLP,fastLPMemoryBytes,fastLPLatencySamples,fastLPTailSeconds} from './fast-lp-dsp.js';
import {createFastLP} from './fast-lp-voice.js';
import {normalizeFastDist,FAST_DIST_RANGES} from './fast-dist-dsp.js';
import {createFastDist} from './fast-dist-voice.js';
import {normalizeFruityFilter,FRUITY_FILTER_RANGES,fruityFilterTailSeconds} from './fruity-filter-dsp.js';
import {createFruityFilter} from './fruity-filter-voice.js';
import {normalizeTransient,TRANSIENT_RANGES,transientTailSeconds} from './transient-dsp.js';
import {createTransient} from './transient-voice.js';
import {normalizeMultiband,multibandLatencySamples,multibandMemoryBytes,multibandTailSeconds} from './multiband-compressor-dsp.js';
import {createMultibandCompressor} from './multiband-compressor-voice.js';
import {normalizeDelay2,delay2MemoryBytes,delay2TailSeconds} from './delay2-dsp.js';
import {createDelay2} from './delay2-voice.js';
import {BANK_LEVELS,normalizeDelayBank,delayBankMemoryBytes,delayBankTailSeconds} from './delay-bank-dsp.js';
import {createDelayBank} from './delay-bank-voice.js';
import {normalizeEquo} from './equo-dsp.js';
import {normalizeSqueeze} from './squeeze-dsp.js';
import {normalizeEmphasis,emphasisLatencySamples,emphasisMemoryBytes} from './emphasis-dsp.js';
import {createNightClassic} from './night-classic-voice.js';
import {DELAY2_FIELDS,delay2ControlValue,delay2NormalizedValue,balanceVolume,normalizedBalanceVolume} from './classic-fx-controls.js';
const independentEffects={
  ...Object.fromEntries(XY_TYPES.map(type=>[type,{normalize:normalizeXY,controls:XY_CONTROLS,
    memory:xyMemoryBytes,tail:xyTailSeconds,create:createStrollEffect}])),
  equo:{normalize:normalizeEquo,memory:()=>4096,tail:()=>.5,create:createNightClassic},
  fruitySqueeze:{normalize:normalizeSqueeze,memory:()=>128,tail:()=>.5,create:createNightClassic},
  emphasis:{normalize:normalizeEmphasis,memory:emphasisMemoryBytes,latency:emphasisLatencySamples,create:createNightClassic},
  lovePhilter:{normalize:normalizeLovePhilter,memory:lovePhilterMemoryBytes,latency:lovePhilterLatencySamples,tail:lovePhilterTailSeconds,create:createLovePhilter,controls:{modX:[0,1],modY:[0,1],...Object.fromEntries(Array.from({length:8},(_,i)=>['Cutoff','Resonance','CutoffAmount'].map(field=>[`bank${i}${field}`,[0,field==='CutoffAmount'?2:1]])).flat())}},
  pitcher:{normalize:normalizePitcher,memory:pitcherMemoryBytes,latency:pitcherLatencySamples,tail:pitcherTailSeconds,create:createPitcher,controls:{speed:[0,1],fineCents:[-100,100],gender:[-100,100]}},
  multibandCompressor:{normalize:normalizeMultiband,memory:multibandMemoryBytes,tail:multibandTailSeconds,latency:multibandLatencySamples,create:createMultibandCompressor},
  transientProcessor:{normalize:normalizeTransient,memory:()=>64,tail:transientTailSeconds,create:createTransient,controls:Object.fromEntries(Object.entries(TRANSIENT_RANGES).map(([k,[lo,hi]])=>[k,[lo,hi]]))},
  fruityFilter:{normalize:normalizeFruityFilter,memory:()=>112,tail:fruityFilterTailSeconds,create:createFruityFilter,controls:Object.fromEntries(Object.entries(FRUITY_FILTER_RANGES).map(([k,[lo,hi]])=>[k,[lo,hi]]))},
  fastDist:{normalize:normalizeFastDist,memory:()=>16,tail:()=>0,create:createFastDist,controls:Object.fromEntries(Object.entries(FAST_DIST_RANGES).map(([k,[lo,hi]])=>[k,[lo,hi]]))},
  effectorTrans:{normalize:normalizeStrollEffect,memory:strollEffectMemoryBytes,tail:strollEffectTailSeconds,create:createStrollEffect},
  delay2:{normalize:normalizeDelay2,memory:delay2MemoryBytes,tail:delay2TailSeconds,create:createDelay2},
  delayBank:{normalize:normalizeDelayBank,memory:delayBankMemoryBytes,tail:delayBankTailSeconds,create:createDelayBank,
    controls:Object.fromEntries(BANK_LEVELS.map(name=>[name,[0,1]]))},
  fastLP:{normalize:normalizeFastLP,memory:fastLPMemoryBytes,latency:fastLPLatencySamples,tail:fastLPTailSeconds,create:createFastLP,controls:{cutoff:[0,1],resonance:[0,1]}},
  peakController:{normalize:normalizePeakController,memory:peakControllerMemoryBytes,tail:peakControllerTailSeconds,create:createPeakController},
  pitchShifter:{normalize:normalizePitchShifter,memory:pitchShifterMemoryBytes,latency:pitchShifterLatencySamples,tail:pitchShifterTailSeconds,create:createPitchShifter,controls:{pitchCents:[-1200,1200],formantCents:[-1200,1200],mix:[0,1]}},
  distructor:{normalize:normalizeDistructor,memory:distructorMemoryBytes,tail:distructorTailSeconds,latency:distructorLatencySamples,create:createDistructor},
  waveshaper:{controls:{preRaw:[64,192],mixRaw:[0,128],postRaw:[0,128]},normalize:normalizeWaveShaper,memory:waveShaperMemoryBytes,tail:waveShaperTailSeconds,latency:waveShaperLatencySamples,create:createWaveShaper},
  fruityCompressor:{normalize:normalizeStrollEffect,memory:strollEffectMemoryBytes,tail:strollEffectTailSeconds,create:createStrollEffect},
  delay3:{controls:DELAY3_CONTROLS,normalize:normalizeStrollEffect,memory:strollEffectMemoryBytes,tail:strollEffectTailSeconds,create:createStrollEffect},
  fruityPhaser:{normalize:normalizeStrollEffect,memory:strollEffectMemoryBytes,tail:strollEffectTailSeconds,create:createStrollEffect},
  convolver:{normalize:normalizeConvolver,memory:convolverMemoryBytes,tail:e=>e.impulseSeconds,create:createConvolver,worklet:false},
  spreader:{normalize:normalizeSpreader,memory:spreaderMemoryBytes,tail:spreaderTailSeconds,create:createSpreader},
  panomatic:{normalize:normalizePanomatic,create:createPanomatic},
  hyperchorus:{normalize:normalizeHyperChorus,memory:hyperChorusMemoryBytes,tail:hyperChorusTailSeconds,create:createHyperChorus},
  vintagephaser:{normalize:normalizeVintagePhaser,memory:vintagePhaserMemoryBytes,tail:vintagePhaserTailSeconds,create:createVintagePhaser},
  stereoShaper:{normalize:normalizeStereoShaper,memory:stereoShaperMemoryBytes,tail:stereoShaperTailSeconds,create:createStereoShaper},
  stereoEnhancer:{normalize:normalizeStereoShaper,memory:stereoShaperMemoryBytes,tail:stereoShaperTailSeconds,create:createStereoShaper},
  vintagechorus:{normalize:normalizeVintageChorus,memory:vintageChorusMemoryBytes,tail:vintageChorusTailSeconds,create:createVintageChorus},
};
const finite=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
const clip=(value,low,high)=>Math.min(high,Math.max(low,value));
const filterTypes=new Set(['lowpass','highpass','bandpass','notch','lowshelf','peaking','highshelf']);

export function flPostGain(raw=128){return Math.expm1(Math.log(11)*clip(finite(raw,128),0,160)/128)/10;}

export function softClipSample(value,knee=100/128,postGain=1){
  if(!Number.isFinite(value))return 0;
  knee=clip(finite(knee,100/128),0,127/128);
  const magnitude=Math.abs(value),range=1-knee;
  const shaped=magnitude<=knee?magnitude:knee-range*Math.expm1((knee-magnitude)/range);
  return Math.sign(value)*shaped*clip(finite(postGain,1),0,8);
}

export function normalizeMasterEffects(raw,depth=0,budget={nodes:0}){
  if(!Array.isArray(raw))return [];
  return raw.slice(0,32).filter(effect=>effect&&typeof effect==='object').map(effect=>{
    const common={...effect,enabled:effect.enabled!==false,wet:clip(finite(effect.wet,1),0,1),approximate:true};
    if(['patcherGain','stereoMatrix'].includes(effect.type))return normalizePatcherPrimitive(common)||{...common,type:'unsupported',enabled:false};
    if(effect.type==='patcherModulation')return normalizePatcherModulation(common)||{...common,type:'unsupported',enabled:false};
    if(effect.type==='flangus')return normalizeFlangus(common);
    if(Object.hasOwn(independentEffects,effect.type))return independentEffects[effect.type].normalize(common)||{...common,type:'unsupported',enabled:false};
    if(effect.type==='patcher'){
      if(depth>=3||(budget.nodes+=effect.graph?.nodes?.length||0)>384)return {...common,type:'unsupported',enabled:false,fidelity:'patcher-recursion-budget'};
      const normalized=normalizePatcherGraph(effect.graph,e=>normalizeMasterEffects([e],depth+1,budget)[0]);
      if(!normalized.valid)return {...common,type:'unsupported',enabled:false,implementationStatus:'partial',patcherDiagnostics:normalized.diagnostics};
      const controls=compilePatcherControls(normalized.graph),controlled=preparePatcherControlledGraph(normalized.graph,controls);
      const plan=planPatcherGraph(controlled),dynamic=controls.macros.length>0&&plan.executable;
      return {...common,graph:normalized.graph,controllerExecution:dynamic,implementationStatus:'partial',
        snapshotExecutable:plan.executable,patcherDiagnostics:[...plan.diagnostics.filter(d=>!(dynamic&&d.code==='static-controls')),...controls.diagnostics],
        fidelity:dynamic?'dynamic-macros-independent-dsp':'static-snapshot-independent-dsp-no-controller-execution'};
    }
    if(NIGHT_FX_TYPES.has(effect.type))return normalizeNightEffect(common);
    if(effect.type==='sidechainCompressor')return normalizeDynamics(common);
    if(effect.type==='grossMotion'){
      const envelope=e=>{
        if(!e||!Array.isArray(e.points)||!e.points.length||e.points.length>4096)return null;let previous=-1;
        const points=[];for(const p of e.points){if(!p||!Number.isFinite(p.tick)||p.tick<previous||p.tick>64||p.tick<0||!Number.isFinite(p.value)||p.value<0||p.value>1)return null;
          points.push({...p,tension:clip(finite(p.tension,0),-1,1),curve:['hold','linear','curve'].includes(p.curve)?p.curve:'linear'});previous=p.tick;}
        return {name:String(e.name||'Envelope').slice(0,150),points};
      };
      const timeEnvelope=envelope(effect.timeEnvelope),volumeEnvelope=envelope(effect.volumeEnvelope);
      if(timeEnvelope&&volumeEnvelope)return {...common,timeEnvelope,volumeEnvelope,timeMix:clip(finite(effect.timeMix,1),0,1),
        volumeMix:clip(finite(effect.volumeMix,1),0,1),cycleBeats:4,bufferBeats:8,
        attackMs:clip(finite(effect.attackMs,0),0,500),releaseMs:clip(finite(effect.releaseMs,0),0,1000),
        clickReductionMs:clip(finite(effect.clickReductionMs,0),0,35)};
      return {...common,type:'unsupported',enabled:false,fidelity:'invalid-envelope-banks'};
    }
    if(effect.type==='softClipper'){
      const thresholdRaw=clip(finite(effect.thresholdRaw,100),0,127),postRaw=clip(finite(effect.postRaw,128),0,160);
      return {...common,type:'softClipper',thresholdRaw,postRaw,
        knee:clip(finite(effect.knee,thresholdRaw/128),0,127/128),
        postGain:clip(finite(effect.postGain,flPostGain(postRaw)),0,8),
        implementation:'independent-exponential-knee',fidelity:'independent-transfer-not-null-tested-against-fl'};
    }
    if(effect.type==='parametricEQ')return {...common,type:'parametricEQ',outputGainDb:clip(finite(effect.outputGainDb,0),-36,36),
      outputMuted:effect.outputMuted===true,
      bands:(Array.isArray(effect.bands)?effect.bands:[]).slice(0,7).map(band=>({
        ...band,enabled:band.enabled!==false&&filterTypes.has(band.type),
        type:filterTypes.has(band.type)?band.type:'peaking',
        frequency:clip(finite(band.frequency,1000),10,22000),
        gainDb:clip(finite(band.gainDb,0),-36,36),q:clip(finite(band.q,Math.SQRT1_2),.05,40),
        order:clip(Math.round(finite(band.order,2)/2)*2,2,8)
      })),implementation:'independent-biquad-cascade',fidelity:'approximate-filter-shape-and-q'};
    return {...common,type:'unsupported',enabled:false,fidelity:'not-implemented'};
  });
}

// Return coefficients so independent frequency-response tests cover actual DSP.
export function biquadCoefficients(type,frequency,q,gainDb,sampleRate){
  frequency=clip(frequency,1,sampleRate*.499);q=Math.max(.001,q);
  const w=2*Math.PI*frequency/sampleRate,c=Math.cos(w),s=Math.sin(w),alpha=s/(2*q),A=10**(gainDb/40);
  let b0,b1,b2,a0,a1,a2;
  if(type==='lowpass'){b0=(1-c)/2;b1=1-c;b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;}
  else if(type==='highpass'){b0=(1+c)/2;b1=-(1+c);b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;}
  else if(type==='bandpass'){b0=alpha;b1=0;b2=-alpha;a0=1+alpha;a1=-2*c;a2=1-alpha;}
  else if(type==='notch'){b0=1;b1=-2*c;b2=1;a0=1+alpha;a1=-2*c;a2=1-alpha;}
  else if(type==='lowshelf'||type==='highshelf'){
    const root=2*Math.sqrt(A)*alpha;
    if(type==='lowshelf'){
      b0=A*((A+1)-(A-1)*c+root);b1=2*A*((A-1)-(A+1)*c);b2=A*((A+1)-(A-1)*c-root);
      a0=(A+1)+(A-1)*c+root;a1=-2*((A-1)+(A+1)*c);a2=(A+1)+(A-1)*c-root;
    }else{
      b0=A*((A+1)+(A-1)*c+root);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-root);
      a0=(A+1)-(A-1)*c+root;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-root;
    }
  }else{b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a1=-2*c;a2=1-alpha/A;}
  return {feedforward:[b0/a0,b1/a0,b2/a0],feedback:[1,a1/a0,a2/a0]};
}

const octaveBell=band=>band.type==='peaking'&&band.qMode==='octave';
const peq2Shelf=band=>band.qMode==='peq2Shelf'&&band.order===2&&
  ['lowshelf','highshelf'].includes(band.type)&&Number.isFinite(band.bandwidth);
export function peq2ShelfQ(bandwidth,gainDb){
  const slope=(1-clip(bandwidth,0,1))*(98/57)+1/3;
  const amplitude=10**(clip(gainDb,-18,18)/40);
  return 1/Math.sqrt((amplitude+1/amplitude)*(1/slope-1)+2);
}
function eqBandFrequency(band,frequency,rate){
  return Math.min(frequency,rate*(octaveBell(band)?.35:.499));
}
function eqBandQ(band,frequency,rate,stage,stages){
  if(octaveBell(band)){
    const w=2*Math.PI*frequency/rate;
    return .5/Math.sinh(Math.asinh(.5/band.q)*w/Math.sin(w));
  }
  if(peq2Shelf(band))return peq2ShelfQ(band.bandwidth,band.gainDb);
  if(band.qMode==='butterworth'&&stages>1){
    return Math.pow(band.q,1/stages)/(2*Math.cos((2*stage+1)*Math.PI/(2*band.order)));
  }
  return band.q;
}

export function eqCoefficients(effect,sampleRate){
  const filters=[];
  for(const band of effect.bands){
    if(!band.enabled)continue;
    const stages=['highpass','lowpass'].includes(band.type)?band.order/2:1;
    const frequency=eqBandFrequency(band,band.frequency,sampleRate);
    for(let stage=0;stage<stages;stage++){
      const q=eqBandQ(band,frequency,sampleRate,stage,stages);
      filters.push(biquadCoefficients(band.type,frequency,q,band.gainDb,sampleRate));
    }
  }
  return filters;
}

// Complex response includes the phase-sensitive wet/dry sum used by the graph.
export function eqResponse(raw,frequency,sampleRate=48000){
  const effect=normalizeMasterEffects([raw])[0];if(!effect||!effect.enabled)return 1;
  const w=2*Math.PI*frequency/sampleRate;
  let re=effect.outputMuted?0:10**(effect.outputGainDb/20),im=0;
  for(const filter of eqCoefficients(effect,sampleRate)){
    const response=a=>[a[0]+a[1]*Math.cos(w)+a[2]*Math.cos(2*w),-a[1]*Math.sin(w)-a[2]*Math.sin(2*w)];
    const [br,bi]=response(filter.feedforward),[ar,ai]=response(filter.feedback),d=ar*ar+ai*ai;
    const r=(br*ar+bi*ai)/d,i=(bi*ar-br*ai)/d;
    [re,im]=[re*r-im*i,re*i+im*r];
  }
  return Math.hypot(1-effect.wet+effect.wet*re,effect.wet*im);
}

export function createEffectChain(context,raw,destination,options={}){
  const effects=normalizeMasterEffects(Array.isArray(raw)?raw.map(e=>['delay2','delay3','delayBank','effectorTrans',...XY_TYPES].includes(e?.type)&&Number.isFinite(options.bpm)?{...e,bpm:options.bpm}:e):raw),nodes=[],bindings=[],detectors=[],transports=[],midiReceivers=[],controllerOutputs=[],resets=[],dynamicsControls=[],nightControls=[],processorErrors=[],patcherChains=[],patcherParameters=[],patcherControls=[];
  const memoryBudget=options.nightMemoryBudget||{used:0,limit:64*1024*1024};
  let ownMemoryBytes=0,ownImpulseBytes=0,disposed=false;
  const dispose=()=>{
    if(disposed)return;disposed=true;
    for(const graph of patcherChains)graph.disconnect();
    memoryBudget.used-=ownMemoryBytes;ownMemoryBytes=0;
    if(ownImpulseBytes){options.convolutionBudget.used-=ownImpulseBytes;ownImpulseBytes=0;}
    for(const node of nodes){node.port?.postMessage({type:'dispose'});node.disconnect();}
  };
  const reserveMemory=(effect,previous={bytes:0,windows:[]})=>{
    if(effect.type==='convolver'&&options.convolutionBudget){
      const budget=options.convolutionBudget,bytes=convolverMemoryBytes(effect,context.sampleRate);
      if(budget.used+bytes>budget.limit)throw new Error('Импульсы Convolver превышают бюджет памяти микшера.');
      budget.used+=bytes;ownImpulseBytes+=bytes;return {bytes,windows:[]};
    }
    const windows=[...previous.windows],bytes=effect.type==='maximus'?Math.max(previous.bytes,maximusMemoryBytes(effect,context.sampleRate,windows)):effect.type==='patcherModulation'?patcherModulationMemoryBytes(effect,context.sampleRate):effect.type==='flangus'?flangusMemoryBytes(effect,context.sampleRate):Object.hasOwn(independentEffects,effect.type)?(independentEffects[effect.type].memory?.(effect,context.sampleRate)||0):extraEffectMemoryBytes(effect,context.sampleRate);
    if(memoryBudget.used+bytes-previous.bytes>memoryBudget.limit)throw new Error('Эффекты превышают бюджет памяти микшера. Уменьшите число FX или окна Maximus.');
    memoryBudget.used+=bytes-previous.bytes;ownMemoryBytes+=bytes-previous.bytes;return {bytes,windows};
  };
  const gain=value=>{const node=context.createGain();node.gain.value=value;nodes.push(node);return node;};
  const input=gain(1);let tail=input,latencySamples=0;
  try{
  for(const [effectIndex,effect] of effects.entries()){
    effect.slot??=effectIndex;
    const key=(parameter,band)=>targetKey({scope:'effect',id:options.insert,slot:effect.slot,band,parameter});
    const mixAutomated=options.targets?.has(key('wet'))||options.targets?.has(key('enabled'));
    if((!effect.enabled||effect.wet===0)&&!mixAutomated||effect.type==='unsupported')continue;
    const before=latencySamples,stageLatency=effectLatencySamples(effect,context.sampleRate),bindingStart=bindings.length;
    // Nested Patcher slot mixes have no exposed mix controls or mix automation.
    // A full-wet fixed slot needs neither a dry branch nor three mixing gains.
    const fixedWet=options.patcherFixedMix===true&&effect.enabled&&effect.wet===1&&!mixAutomated;
    const mixBindingCount=fixedWet?0:2;
    const sum=fixedWet?null:gain(1),dry=fixedWet?null:gain(1-effect.wet),wet=fixedWet?null:gain(effect.wet);
    if(!effect.enabled){dry.gain.value=1;wet.gain.value=0;}
    const mixKeys=[key('wet'),key('enabled')],mixDefaults=[effect.wet,effect.enabled?1:0];
    if(!fixedWet)bindings.push({keys:mixKeys,defaults:mixDefaults,param:wet.gain,convert:v=>clip(v[0],0,1)*(v[1]>=.5?1:0)},
      {keys:mixKeys,defaults:mixDefaults,param:dry.gain,convert:v=>1-clip(v[0],0,1)*(v[1]>=.5?1:0)});
    if(!fixedWet){
      if(stageLatency){const source=tail,index=nodes.length;let delay;const install=()=>{if(delay){source.disconnect(delay);delay.disconnect();}delay=context.createDelay((stageLatency+1)/context.sampleRate);delay.delayTime.value=stageLatency/context.sampleRate;nodes[index]=delay;source.connect(delay).connect(dry);};install();resets.push(install);dry.connect(sum);}
      else tail.connect(dry).connect(sum);
    }
    let processed=tail;
    if(effect.type==='patcher'){
      const controlProgram=compilePatcherControls(effect.graph);
      const graph=createPatcherGraph(context,effect.graph,{createChain:createEffectChain,
        latencyOf:e=>effectChainLatency([e],context.sampleRate),chainOptions:{...options,nightMemoryBudget:memoryBudget},controlProgram,macroKey:macro=>key(macro.key)});
      patcherChains.push(graph);processed.connect(graph.input);processed=graph.output;
      for(const d of graph.detectors)detectors.push({...d,slot:effect.slot,offsetSamples:before+(d.offsetSamples||0)});
      bindings.push(...graph.bindings);patcherControls.push({slot:effect.slot,graph,program:controlProgram});
      for(const transport of graph.transports){transport.vitalOffsetSamples=(transport.vitalOffsetSamples||0)+before;transports.push(transport);}
      resets.push(()=>graph.resetState());effect.patcherDiagnostics=graph.diagnostics;effect.snapshotExecutable=graph.plan.executable;
    }else if(['patcherGain','stereoMatrix'].includes(effect.type)){
      const primitive=createPatcherPrimitive(context,effect,{dynamic:options.patcherDynamic,dynamicParameters:options.patcherDynamicParameters});nodes.push(...primitive.nodes);processed.connect(primitive.input);processed=primitive.output;
      if(options.patcherDynamic)patcherParameters.push(...primitive.patcherParameters);
      if(effect.type==='patcherGain'&&(effect.sourcePlugin||effect.name)==='Fruity Balance')bindings.push({keys:[key('volume')],defaults:[normalizedBalanceVolume(effect.gain)],param:primitive.output.gain,convert:v=>balanceVolume(v[0])});
    }else if(Object.hasOwn(independentEffects,effect.type)){
      const adapter=independentEffects[effect.type];
      if(effect.type==='delay3'){
        effect.dynamicDelayControls=Object.keys(DELAY3_CONTROLS).filter(name=>options.targets?.has(key(name))||options.patcherDynamic===true);
        if(effect.dynamicDelayControls.some(name=>['diffusionAmount','diffusionSpread','rateReductionControl','bitReductionControl'].includes(name)))effect.dynamicColor=true;
      }
      if(adapter.worklet!==false&&!hasDsp(context))throw new Error('Эффект требует AudioWorklet через HTTPS или localhost.');
      if(effect.type==='delayBank'){
        const slowest=480/(options.maxBufferSeconds||8);
        effect.minBpm=Math.max(10,Math.min(effect.bpm,slowest)-.001);
      }
      if(effect.type==='delay2'){
        const timeDynamic=options.patcherDynamic||options.targets?.has(key('delayBeats')),offsetDynamic=options.patcherDynamic||options.targets?.has(key('stereoOffset'));
        effect.capacitySeconds=Math.max(effect.delayBeats*60/effect.bpm+Math.abs(effect.stereoOffset),
          (timeDynamic?4:effect.delayBeats)*(options.maxBufferSeconds||480/effect.bpm)/8+(offsetDynamic ? .5 : Math.abs(effect.stereoOffset)));
      }
      reserveMemory(effect);
      const stage=adapter.create(context,effect);
      for(const control of stage.patcherParameters||[]){
        if(options.patcherDynamic)patcherParameters.push(control);
        const limits=adapter.controls?.[control.name];
        if(limits){const [min,max]=limits,value=control.read(effect);bindings.push({keys:[key(control.name)],defaults:[(value-min)/(max-min)],param:control.param,convert:v=>min+(max-min)*clip(v[0],0,1)});}
        if(effect.type==='delay2'&&DELAY2_FIELDS.includes(control.name))bindings.push({keys:[key(control.name)],defaults:[delay2NormalizedValue(control.name,effect)],param:control.param,convert:v=>delay2ControlValue(control.name,v[0])});
      }
      controllerOutputs.push(...(stage.controllerOutputs||[]));
      for(const receiver of stage.midiReceivers||[])midiReceivers.push({...receiver,offsetSamples:before});
      for(const transport of stage.transports||[]){const bpm=transport.parameters?.get('bpm');if(bpm)bpm.value=clip(finite(options.bpm,effect.type==='delayBank'?effect.bpm:120),10,999);transport.vitalOffsetSamples=(transport.vitalOffsetSamples||0)+before;transports.push(transport);}
      patcherChains.push(stage);processed.connect(stage.input);processed=stage.output;resets.push(()=>stage.resetState());
    }else if(effect.type==='flangus'){
      if(!hasDsp(context))throw new Error('Flangus требует AudioWorklet через HTTPS или localhost.');
      reserveMemory(effect);const flangus=createFlangus(context,effect,{dynamic:options.patcherDynamic});patcherChains.push(flangus);
      if(options.patcherDynamic)patcherParameters.push(...flangus.patcherParameters);
      processed.connect(flangus.input);processed=flangus.output;resets.push(()=>flangus.resetState());
    }else if(effect.type==='patcherModulation'){
      if(!hasDsp(context))throw new Error('Patcher Chorus/Flanger требуют AudioWorklet через HTTPS или localhost.');
      reserveMemory(effect);
      const modulation=createPatcherModulation(context,effect,{dynamic:options.patcherDynamic});patcherChains.push(modulation);
      if(options.patcherDynamic)patcherParameters.push(...modulation.patcherParameters);
      processed.connect(modulation.input);processed=modulation.output;resets.push(()=>modulation.resetState());
    }else if(effect.type==='softClipper'){
      if(hasDsp(context)){
        const shaper=new AudioWorkletNode(context,'vital-soft-clipper',{processorOptions:{knee:effect.knee,postGain:effect.postGain,dynamicControls:options.patcherDynamic===true}});
        nodes.push(shaper);
        if(options.patcherDynamic)for(const name of ['knee','postGain']){const param=shaper.parameters.get(name);param.value=effect[name];patcherParameters.push({name,param,read:e=>e[name]});}
        processed.connect(shaper);processed=shaper;effect.runtime='audio-worklet-analytic';
      }else{
      if(options.patcherDynamic)throw new Error('Dynamic Patcher Soft Clipper requires AudioWorklet.');
      // WaveShaper clamps its input to [-1,1]. Pre-scale to preserve float WAV
      // transients above full scale, including the user's >2 FS 808 sounds.
      const headroom=16,pre=gain(1/headroom),shaper=context.createWaveShaper();nodes.push(shaper);
      const curve=new Float32Array(131073);
      for(let i=0;i<curve.length;i++)curve[i]=softClipSample((i/(curve.length-1)*2-1)*headroom,effect.knee,effect.postGain);
      shaper.curve=curve;shaper.oversample='none';processed.connect(pre).connect(shaper);processed=shaper;
      effect.runtime='waveshaper-interpolated-fallback';
      }
    }else if(NIGHT_FX_TYPES.has(effect.type)){
      if(!hasDsp(context))throw new Error('Multiband, Overdrive и Reverb требуют AudioWorklet через HTTPS или localhost.');
      const reservedMemory=reserveMemory(effect);
      const processor=new AudioWorkletNode(context,nightFxProcessorName(effect.type),{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{effect}});
      processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({slot:effect.slot,type:effect.type,message:data.message});};
      processor.addEventListener('processorerror',event=>processorErrors.push({slot:effect.slot,type:effect.type,message:event.message||'AudioWorklet processorerror'}));
      nodes.push(processor);processed.connect(processor);processed=processor;
      resets.push(()=>processor.port.postMessage({type:'seek'}));
      for(const name of nightFxParameters(effect.type)){
        const value=Number(effect[name]);processor.parameters.get(name).value=value;
        // Original Reeverb stores linear 0..1 levels. Reeverb 2 has a wider gain range.
        const legacyLevel=effect.type==='reeverb2'&&effect.name==='Fruity Reeverb'&&['dry','wetLevel'].includes(name);
        const [,min,max]=legacyLevel?[null,0,1]:NIGHT_FX_CONTROLS[effect.type][name];
        bindings.push({keys:[key(name)],defaults:[(value-min)/(max-min)],param:processor.parameters.get(name),convert:v=>min+(max-min)*clip(v[0],0,1)});
      }
      nightControls.push({slot:effect.slot,processor,signature:JSON.stringify(effect),type:effect.type,reservedMemory});
      // Register even in seconds mode: a live tempo-sync switch needs the
      // current project BPM immediately, including previously scheduled changes.
      if(effect.type==='reeverb2'||effect.type==='luxeVerb'){processor.parameters.get('bpm').value=clip(finite(options.bpm,120),10,999);processor.vitalOffsetSamples=before;transports.push(processor);}
    }else if(effect.type==='sidechainCompressor'||effect.type==='grossMotion'){
      if(!hasDsp(context))throw new Error('Sidechain и Time/Volume FX требуют AudioWorklet в современном браузере через localhost или HTTPS.');
      const dynamics=effect.type==='sidechainCompressor',processor=new AudioWorkletNode(context,dynamics?'vital-sidechain-compressor':'vital-gross-motion',{
        numberOfInputs:dynamics?2:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:dynamics?{lookahead:effect.lookahead||0,detectorMode:effect.detectorMode}:{timeEnvelope:effect.timeEnvelope,volumeEnvelope:effect.volumeEnvelope,timeMix:effect.timeMix,volumeMix:effect.volumeMix,cycleBeats:4,bufferBeats:8,maxSeconds:options.maxBufferSeconds||8,
          attackMs:effect.attackMs,releaseMs:effect.releaseMs,clickReductionMs:effect.clickReductionMs}});
      nodes.push(processor);processed.connect(processor);
      if(dynamics){for(const k of DYNAMICS_PARAMETERS)processor.parameters.get(k).value=effect[k];
        if(options.patcherDynamic)for(const name of DYNAMICS_PARAMETERS)patcherParameters.push({name,param:processor.parameters.get(name),read:e=>e[name]});
        dynamicsControls.push({slot:effect.slot,processor});
        if(effect.sidechainFrom==null)processed.connect(processor,0,1);else detectors.push({from:effect.sidechainFrom,processor,slot:effect.slot,offsetSamples:before});
      }else {
        processor.addEventListener('processorerror',event=>processorErrors.push({slot:effect.slot,type:effect.type,message:event.message||'AudioWorklet processorerror'}));
        processor.vitalOffsetSamples=before;transports.push(processor);
      }
      processed=processor;
    }else {
      for(const [index,band] of effect.bands.entries()){
        if(!band.enabled)continue;
        const gainDynamic=options.patcherDynamic&&(!options.patcherDynamicParameters||options.patcherDynamicParameters.has(`band${index}.gainDb`));
        // Fixed nested zero-dB bells/shelves remain identity at any cutoff/Q.
        if(options.patcherFixedMix&&band.gainDb===0&&['peaking','lowshelf','highshelf'].includes(band.type)&&!gainDynamic&&!options.targets?.has(key('gainDb',index)))continue;
        const stages=['highpass','lowpass'].includes(band.type)?band.order/2:1;
        const dynamic=options.patcherDynamic||options.targets?.has(key('frequency',index))||options.targets?.has(key('gainDb',index));
        const rate=context.sampleRate,frequency=eqBandFrequency(band,band.frequency,rate);
        for(let stage=0;stage<stages;stage++){
          const q=eqBandQ(band,frequency,rate,stage,stages);
          let filter;
          if(dynamic){
            let frequencyParam,gainParam;
            if(peq2Shelf(band)&&hasDsp(context)){
              // Web Audio shelves have a fixed slope. Keep the saved slope
              // available during frequency and gain automation.
              filter=new AudioWorkletNode(context,'vital-peq2-shelf',{numberOfInputs:1,numberOfOutputs:1,
                outputChannelCount:[2],processorOptions:{type:band.type,bandwidth:band.bandwidth}});
              frequencyParam=filter.parameters.get('frequency');
              gainParam=filter.parameters.get('gainDb');
              filter.addEventListener('processorerror',event=>processorErrors.push({
                slot:effect.slot,type:effect.type,message:event.message||'Shelf AudioWorklet processorerror'}));
              resets.push(()=>filter.port.postMessage({type:'seek'}));
            }else{
              filter=context.createBiquadFilter();filter.type=band.type;
              filter.Q.value=['highpass','lowpass'].includes(band.type)?20*Math.log10(q):q;
              frequencyParam=filter.frequency;gainParam=filter.gain;
            }
            frequencyParam.value=frequency;gainParam.value=band.gainDb;
            const frequencyName=`band${index}.frequency`;
            const frequencyKeys=[key('frequency',index)],frequencyDefaults=[Math.log(band.frequency/20)/Math.log(1000)];
            const fromControl=v=>eqBandFrequency(band,20*1000**clip(v[0],0,1),rate);
            if(options.patcherDynamic){
              patcherParameters.push({name:frequencyName,param:frequencyParam,read:e=>eqBandFrequency(e.bands[index],e.bands[index].frequency,rate)},
                {name:`band${index}.gainDb`,param:gainParam,read:e=>e.bands[index].gainDb});
              if(octaveBell(band))patcherParameters.push({name:frequencyName,param:filter.Q,read:e=>{
                const b=e.bands[index];return eqBandQ(b,eqBandFrequency(b,b.frequency,rate),rate,stage,stages);
              }});
            }
            bindings.push({keys:frequencyKeys,defaults:frequencyDefaults,param:frequencyParam,convert:fromControl},
              {keys:[key('gainDb',index)],defaults:[(band.gainDb+18)/36],param:gainParam,convert:v=>(clip(v[0],0,1)-.5)*36});
            if(octaveBell(band))bindings.push({keys:frequencyKeys,defaults:frequencyDefaults,param:filter.Q,convert:v=>eqBandQ(band,fromControl(v),rate,stage,stages)});
          }else{const c=biquadCoefficients(band.type,frequency,q,band.gainDb,rate);filter=context.createIIRFilter(c.feedforward,c.feedback);}
          nodes.push(filter);processed.connect(filter);processed=filter;
        }
      }
      const output=gain(effect.outputMuted?0:10**(effect.outputGainDb/20));processed.connect(output);processed=output;
      if(options.patcherDynamic)patcherParameters.push({name:'outputGainDb',param:output.gain,read:e=>e.outputMuted?0:10**(e.outputGainDb/20)});
    }
    for(let b=bindingStart;b<bindings.length;b++)bindings[b].offsetSamples=before+(b<bindingStart+mixBindingCount?stageLatency:(bindings[b].offsetSamples||0));
    latencySamples+=stageLatency;
    if(fixedWet)tail=processed;else{processed.connect(wet).connect(sum);tail=sum;}
  }
  if(destination)tail.connect(destination);
  }catch(error){dispose();throw error;}
  return {input,output:tail,nodes,effects,bindings,patcherParameters,detectors,transports,midiReceivers,controllerOutputs,latencySamples,
    get processorErrors(){return [...processorErrors,...patcherChains.flatMap(graph=>graph.processorErrors)];},
    updateNightEffects(raw,owned=new Set()){
      for(const c of nightControls){
        const source=raw?.find((f,i)=>(f.slot??i)===c.slot);if(!source||source.type!==c.type)continue;
        const effect=normalizeNightEffect(source),signature=JSON.stringify(effect);
        if(signature===c.signature)continue;c.reservedMemory=reserveMemory(effect,c.reservedMemory);c.signature=signature;
        c.processor.port.postMessage({type:'patch',effect});
        for(const name of nightFxParameters(effect.type))if(!owned.has(targetKey({scope:'effect',id:options.insert,slot:c.slot,parameter:name})))
          c.processor.parameters.get(name).setTargetAtTime(Number(effect[name]),context.currentTime,.008);
      }
    },
    updateDynamics(raw){for(const d of dynamicsControls){const value=raw?.find((f,i)=>(f.slot??i)===d.slot);if(!value)continue;const normalized=normalizeDynamics(value);for(const name of DYNAMICS_PARAMETERS){const param=d.processor.parameters.get(name);if(param.value!==normalized[name])param.setTargetAtTime(normalized[name],context.currentTime,.005);}}},
    updatePatcherEffects(raw,owned=new Set()){
      for(const c of patcherControls){const effect=raw?.find((f,i)=>(f.slot??i)===c.slot);if(effect?.type==='patcher')c.graph.updateControls(c.program.withValues?c.program.withValues(effect.graph):compilePatcherControls(effect.graph),owned);}
    },
    resetState(){if(!disposed)for(const reset of resets)reset();},disconnect:dispose};
}

export function effectLatencySamples(effect,rate){return effect.type==='patcher'?planPatcherGraph(preparePatcherControlledGraph(effect.graph,compilePatcherControls(effect.graph)),e=>effectChainLatency([e],rate)).latencySamples:Object.hasOwn(independentEffects,effect.type)?(independentEffects[effect.type].latency?.(effect,rate)||0):effect.type==='sidechainCompressor'?dynamicsLatencySamples(effect,rate):NIGHT_FX_TYPES.has(effect.type)?nightFxLatencySamples(effect,rate):0;}
function effectTail(effect,insert,targets){
  if(effect.type==='effectorReverb'&&(effect.modX!==.5||targets?.has(targetKey({scope:'effect',id:insert,slot:effect.slot,parameter:'x'}))))return xyTailSeconds({...effect,x:1});
  if(effect.type==='delayBank'&&(targets?.has(targetKey({scope:'tempo',parameter:'bpm'}))||
    targets?.has(targetKey({scope:'effect',id:insert,slot:effect.slot,parameter:'feedbackLevel'}))))return 60;
  if(effect.type==='delay2'&&(['feedback','delayBeats','stereoOffset'].some(parameter=>targets?.has(targetKey({scope:'effect',id:insert,slot:effect.slot,parameter})))||targets?.has(targetKey({scope:'tempo',parameter:'bpm'}))))return 60;
  if(['fastLP','fruityFilter'].includes(effect.type)&&['cutoff','resonance'].some(parameter=>targets?.has(targetKey({scope:'effect',id:insert,slot:effect.slot,parameter}))))return 8;
  if(effect.type==='transientProcessor'&&targets?.has(targetKey({scope:'effect',id:insert,slot:effect.slot,parameter:'splitRaw'})))return Math.log(1e5)/(2*Math.PI*5);
  if(Object.hasOwn(independentEffects,effect.type))return independentEffects[effect.type].tail?.(effect)||0;
  if(effect.type==='flangus')return flangusTailSeconds(effect);
  if(effect.type==='patcherModulation')return patcherModulationTailSeconds(effect);
  if(NIGHT_FX_TYPES.has(effect.type))return nightFxTailSeconds(effect);
  if(effect.type!=='patcher')return 0;
  const controls=compilePatcherControls(effect.graph),plan=planPatcherGraph(preparePatcherControlledGraph(effect.graph,controls));if(!plan.executable)return 0;
  const ends=new Map([['input',0]]);
  for(const id of plan.order){
    if(id==='input')continue;
    const incoming=Math.max(0,...plan.routes.filter(r=>r.to===id).map(r=>ends.get(r.from)||0));
    const node=plan.activeNodes.find(n=>n.id===id);
    const automatedModulation=node?.effect.type==='patcherModulation'&&[...(controls.dependencies.get(id)||[])].some(index=>
      targets?.has(targetKey({scope:'effect',id:insert,slot:effect.slot,parameter:controls.macros[index].key})));
    ends.set(id,incoming+(node?(automatedModulation?30:effectTail(node.effect,insert,targets)):0));
  }
  return ends.get('output')||0;
}
export function effectChainTail(raw,insert,targets){return normalizeMasterEffects(raw).reduce((sum,e,i)=>sum+(
  (e.enabled&&e.wet>0||['wet','enabled'].some(parameter=>targets?.has(targetKey({scope:'effect',id:insert,slot:e.slot??i,parameter}))))?effectTail({...e,slot:e.slot??i},insert,targets):0),0);}
export function effectChainLatency(raw,rate,insert,targets){
  return normalizeMasterEffects(raw).reduce((sum,e,i)=>{
    const automated=['wet','enabled'].some(parameter=>targets?.has(targetKey({scope:'effect',id:insert,slot:e.slot??i,parameter})));
    return sum+((e.enabled&&e.wet>0||automated)?effectLatencySamples(e,rate):0);
  },0);
}

export const createMasterEffects=createEffectChain;
