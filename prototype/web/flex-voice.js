import {normalizeFlexPatch,flexSourceRecipe,flexVoiceSettings,flexHarmonics,flexRampHarmonics,flexEnvelopeAt} from './flex-model.js';

import {flexSourcePitchProfile,flexSourcePitchMultiplier} from './flex-source-pitch.js';

const finite=(v,d,a,b)=>typeof v==='number'&&Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
const waveCaches=new WeakMap(),driveCurves=new Map();
function wave(context,shape,brightness,harmonics,ramp,cycles){
  let cache=waveCaches.get(context);if(!cache){cache=new Map();waveCaches.set(context,cache);}
  const b=ramp?brightness:Math.round(brightness*32)/32;
  const key=`${shape}:${b}:${harmonics}`+(ramp?`:${ramp.linear}:${ramp.square}:${ramp.phase}:${cycles}`:'');
  if(!cache.has(key)){
    const c=ramp?flexRampHarmonics(ramp,cycles,harmonics,b):flexHarmonics(shape,b,harmonics);
    cache.set(key,ramp?context.createPeriodicWave(c.real,c.imag,{disableNormalization:true}):context.createPeriodicWave(c.real,c.imag));
    if(cache.size>64)cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
function driveCurve(amount){
  if(amount<=0)return null;
  const key=Math.round(amount*64);if(!driveCurves.has(key)){
    const c=new Float32Array(513),gain=1+key/64*8,normal=Math.tanh(gain);
    for(let i=0;i<c.length;i++)c[i]=Math.tanh((i*2/(c.length-1)-1)*gain)/normal;
    driveCurves.set(key,c);
  }
  return driveCurves.get(key);
}
/** Independent analytic instrument, not a FLEX bank player. Caller owns velocity,
 * expression and channel mix. cutoffSource carries a normalized 0..1 control. */
export function createFlexVoice(context,patchValue,event,when,gateDuration,destination,options={}){
  let patch=normalizeFlexPatch(patchValue),params={...options.params},settings=flexVoiceSettings(patch,params);
  const recipe=flexSourceRecipe(patch),nodes=[],sources=[],layers=[],connections=[];
  const own=n=>(nodes.push(n),n);
  when=Math.max(context.currentTime||0,finite(when,context.currentTime||0,0,1e8));
  const elapsed=finite(options.elapsed,0,0,7200),duration=finite(gateDuration,.25,.001,7200),gateAge=elapsed+duration;
  const gateEnd=when+duration,key=finite(event?.key,60,0,131),base=440*2**((key-69)/12);
  const fine=(finite(event?.finePitch,120,0,240)-120)*10+finite(options.pitchCents,0,-9600,9600);
  let disposed=false,stopped=false,initialized=false,started=false,remaining=0;
  const mix=own(context.createGain()),filter=own(context.createBiquadFilter()),shaper=own(context.createWaveShaper());
  const envelope=own(context.createGain()),pan=own(context.createStereoPanner());
  // The single ramp feeds a shared layer shaper at nominal level.
  mix.gain.value=recipe.layers.length===1&&recipe.layers[0].shape==='ramp'?1:.24;
  const filters=settings.cascade?[filter,own(context.createBiquadFilter())]:[filter];
  const cutoffScale=settings.cascade?127/120:1;
  shaper.oversample='none';
  let tail=mix;
  for(const stage of filters){stage.type='lowpass';tail=tail.connect(stage);}
  tail.connect(shaper).connect(envelope).connect(pan).connect(destination);
  if(options.cutoffSource){
    const modulation=own(context.createGain());modulation.gain.value=12000*cutoffScale;
    options.cutoffSource.connect(modulation);connections.push([options.cutoffSource,modulation]);
    for(const stage of filters)modulation.connect(stage.detune);
  }
  for(const definition of recipe.layers){
    const source=own(context.createOscillator()),gain=own(context.createGain()),stereo=own(context.createStereoPanner());
    // Compensate equal-power mono -> stereo conversion for per-side coefficients.
    gain.gain.value=definition.level*(settings.simpleRamp?Math.SQRT2:1);stereo.pan.value=definition.pan;
    source.connect(gain).connect(stereo).connect(mix);sources.push(source);layers.push({source,definition,cycles:0});
    if(options.pitchSource){options.pitchSource.connect(source.detune);connections.push([options.pitchSource,source.detune]);}
  }
  let vibrato,vibratoGain;
  if(settings.vibrato){
    vibrato=own(context.createOscillator());vibrato.type='sine';vibratoGain=own(context.createGain());vibrato.connect(vibratoGain);
    for(const {source} of layers)vibratoGain.connect(source.detune);
    sources.push(vibrato);
  }
  const set=(param,value,at)=>{if(initialized&&param.setTargetAtTime)param.setTargetAtTime(value,at,.008);else param.setValueAtTime(value,at);};
  const ageAt=at=>elapsed+Math.max(0,at-when);
  function schedule(param,config,start,scale,offset,oldConfig=config){
    const age=ageAt(start);
    param.cancelScheduledValues(start);
    param.setValueAtTime(offset+scale*flexEnvelopeAt(age,gateAge,oldConfig),start);
    for(const phaseAge of [config.attack,config.attack+(config.hold||0),config.attack+(config.hold||0)+config.decay,gateAge]){
      const at=when+phaseAge-elapsed;
      if(at>start&&phaseAge<=gateAge)param.linearRampToValueAtTime(offset+scale*flexEnvelopeAt(phaseAge,gateAge,config),at);
    }
    const end=when+gateAge+config.release-elapsed;
    if(end>start)param.linearRampToValueAtTime(offset,end);else param.setValueAtTime(offset,start);
  }
  function update(value={},at=context.currentTime||when){
    if(disposed||stopped)return;
    at=Math.max(when,finite(at,when,0,1e8));
    const old=settings;
    if(value.flexPatch)patch=normalizeFlexPatch(value.flexPatch);
    params={...params,...value};delete params.flexPatch;settings=flexVoiceSettings(patch,params);
    const pitch=fine+settings.pitchCents+settings.octave*1200;
    const sourcePitch=flexSourcePitchProfile(recipe.id),pitchRatio=flexSourcePitchMultiplier(sourcePitch,ageAt(at));
    for(const layer of layers){
      const {source,definition}=layer;
      const hz=Math.min(context.sampleRate*.45,base*definition.ratio);
      const startHz=Math.min(context.sampleRate*.45,hz*pitchRatio);
      const detune=pitch+definition.detune*settings.detune;
      // Prime the private carrier before start(). With a first automation
      // event mid-quantum, Blink can integrate the default 440 Hz for part
      // of the first block and shift every harmonic of an otherwise locked note.
      if(!initialized){
        source.frequency.value=startHz;
        source.detune.value=detune;
      }
      if(sourcePitch){
        // Resume note age on seek/update; scalar AudioParam scheduling adds no
        // per-sample JS work, timers, extra voices or native dependencies.
        source.frequency.cancelScheduledValues(at);
        source.frequency.setValueAtTime(startHz,at);
        source.frequency.setTargetAtTime(hz,at,sourcePitch.decaySeconds);
      }else set(source.frequency,hz,at);
      set(source.detune,detune,at);
      if(definition.shape==='sine')source.type='sine';
      else {
        const ramp=definition.shape==='ramp'&&settings.simpleRamp;
        const top=hz*pitchRatio*2**((pitch+Math.abs(settings.detune))/1200);
        const harmonics=Math.max(1,Math.min(ramp?1023:64,Math.floor(context.sampleRate*.45/top)));
        if(ramp&&!initialized)layer.cycles=(elapsed*hz*2**(pitch/1200))%1;
        source.setPeriodicWave(wave(context,definition.shape,settings.brightness,harmonics,ramp,layer.cycles));
      }
    }
    for(const stage of filters){
      set(stage.frequency,Math.min(context.sampleRate*.45,settings.cutoff),at);
      set(stage.Q,settings.stageQ??settings.resonance,at);
    }
    set(pan.pan,settings.pan,at);shaper.curve=driveCurve(settings.drive);
    if(vibrato){set(vibrato.frequency,settings.vibrato.hz,at);set(vibratoGain.gain,settings.vibrato.cents,at);}
    // The shared cutoff signal also carries the routed HighPass macro.
    const filterOffset=options.cutoffSource?settings.cutoffCents-((patch.controls.cutoff??.5)-.5)*12000-6000-
      (options.routedHighpass?settings.highpassCents||0:0):settings.cutoffCents;
    for(const stage of filters)
      schedule(stage.detune,settings.filterEnvelope,at,settings.filterEnvelope.octaves*1200,filterOffset*cutoffScale,old.filterEnvelope);
    schedule(envelope.gain,settings,at,settings.gain,0,old);
    if(started)for(const source of sources){try{source.stop(Math.max(at+.008,gateEnd+settings.release)+.015);}catch{}}
    initialized=true;
  }
  function dispose(){
    if(disposed)return;disposed=true;
    for(const [source,target] of connections){try{source.disconnect(target);}catch{}}
    for(const node of nodes){try{node.disconnect();}catch{}}
  }
  function stop(at=context.currentTime||when){
    if(disposed||stopped)return;stopped=true;at=Math.max(when,finite(at,when,0,1e8));
    if(envelope.gain.cancelAndHoldAtTime)envelope.gain.cancelAndHoldAtTime(at);
    else {envelope.gain.cancelScheduledValues(at);envelope.gain.setValueAtTime(settings.gain*flexEnvelopeAt(ageAt(at),gateAge,settings),at);}
    envelope.gain.linearRampToValueAtTime(0,at+.015);
    for(const source of sources){try{source.stop(at+.02);}catch{}}
  }
  remaining=sources.length;
  for(const source of sources)source.addEventListener('ended',()=>{if(--remaining===0){dispose();options.onEnded?.();}},{once:true});
  update({},when);
  for(const source of sources){source.start(when);source.stop(Math.max(when+.008,gateEnd+settings.release)+.015);}
  started=true;
  return {sources,carriers:layers.map(l=>l.source),update,stop,stopAt:stop,dispose};
}
