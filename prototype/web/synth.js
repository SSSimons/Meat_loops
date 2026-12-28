import {gmsLevelAt,mobileDefaults,mobileVoice,normalizeMobilePatch} from './mobile-model.js';
/* Independent instruments; imported parameter data never loads a plugin binary. */
import {normalizeSytrusPatch,sytrusTailSeconds} from './sytrus-dsp.js';
import {createSytrusVoice} from './sytrus-voice.js';
import {normalizeFlexPatch,normalizeFlexParams} from './flex-model.js';
import {createFlexVoice} from './flex-voice.js';
import {normalizeHarmorPatch,harmorPlaybackPatch} from './harmor-model.js';
import {keplerPlaybackPatch,normalizeKeplerPatch} from './kepler-model.js';
import {createVintageChorus} from './vintage-chorus-voice.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const number=(x,fallback,a,b)=>Number.isFinite(Number(x))?clamp(Number(x),a,b):fallback;
export const INSTRUMENTS=Object.freeze([
  {id:'analog',name:'ML Analog · 3 OSC'},
  {id:'fm',name:'ML FM · 4 operators'},
  {id:'additive',name:'ML Harmonics'},
  {id:'wavetable',name:'ML Crosswave'},
].map(Object.freeze));
export const IMPORTED_INSTRUMENTS=Object.freeze([
  Object.freeze({id:'sytrus',name:'ML FM6 · импорт Sytrus'}),
  Object.freeze({id:'flex',name:'ML Spectra · данные FLEX'}),
  Object.freeze({id:'harmor',name:'ML Harmonics · импорт Harmor'}),
  Object.freeze({id:'threeOsc',name:'ML Oscillators · импорт 3x Osc'}),
  Object.freeze({id:'mobile',name:'ML Mobile · FLM'}),
  Object.freeze({id:'kepler',name:'ML Analog · импорт Kepler'}),
]);
const defaults=Object.freeze({cutoff:7000,resonance:.8,attack:.012,decay:.25,sustain:.65,release:.25,
  detune:9,modIndex:2.4,ratio:2,drive:0,brightness:.55,blend:.5,octave:0,waveform:'sawtooth'});
export const PRESETS=Object.freeze([
  {id:'init',name:'Init analog',engine:'analog',params:{...defaults}},
  {id:'night-bass',name:'Night bass',engine:'analog',params:{...defaults,cutoff:1100,resonance:3.5,attack:.004,decay:.16,sustain:.48,release:.12,detune:15,drive:.42,octave:-1,blend:.35}},
  {id:'glass-fm',name:'Glass FM',engine:'fm',params:{...defaults,cutoff:12500,attack:.004,decay:1.1,sustain:.12,release:1.2,modIndex:2.8,ratio:2,brightness:.66}},
  {id:'metal-fm',name:'Metallic FM',engine:'fm',params:{...defaults,cutoff:10000,attack:.003,decay:.44,sustain:.22,release:.65,modIndex:5.5,ratio:2.73,brightness:.85,drive:.12}},
  {id:'air-pad',name:'Air pad',engine:'wavetable',params:{...defaults,cutoff:6200,attack:.65,decay:1.4,sustain:.75,release:1.5,detune:12,brightness:.58,blend:.62}},
  {id:'harmonic-pluck',name:'Harmonic pluck',engine:'additive',params:{...defaults,cutoff:8500,attack:.004,decay:.5,sustain:.08,release:.35,brightness:.75,blend:.3}},
].map(p=>Object.freeze({...p,params:Object.freeze(p.params)})));

export function normalizeInstrument(value={}) {
  if(typeof value==='string')value={preset:value};
  if(!value||typeof value!=='object')value={};
  if(value.engine==='flex'){
    if(!value.flexPatch||typeof value.flexPatch!=='object'||Array.isArray(value.flexPatch))throw new Error('Для Spectra требуется прочитанное состояние FLEX.');
    const patch=normalizeFlexPatch(value.flexPatch);
    return {engine:'flex',preset:'imported-flex',flexPatch:patch,params:normalizeFlexParams(patch,value.params)};
  }
  const preset=PRESETS.find(p=>p.id===value.preset)||PRESETS[0];
  const mobile=value.engine==='mobile'?normalizeMobilePatch(value.mobilePatch):null;
  const sytrus=value.engine==='sytrus',harmor=value.engine==='harmor',threeOsc=value.engine==='threeOsc',kepler=value.engine==='kepler',imported=!!mobile||sytrus||harmor||threeOsc||kepler;
  if(sytrus&&(!value.sytrusPatch||!Array.isArray(value.sytrusPatch.operators)||value.sytrusPatch.operators.length!==6))throw new Error('Для FM6 требуется прочитанный пресет с шестью операторами.');
  if(threeOsc&&(!Array.isArray(value.threeOscPatch?.operators)||value.threeOscPatch.operators.length<1||value.threeOscPatch.operators.length>6))throw new Error('Для 3x Osc требуется прочитанный пресет осцилляторов.');
  const engine=imported||INSTRUMENTS.some(e=>e.id===value.engine)?value.engine:preset.engine;
  const input={...(imported?{...defaults,cutoff:20000,resonance:.1,drive:0,octave:0,detune:0,...(mobile?mobileDefaults(mobile):{})}:preset.params),...(value.params&&typeof value.params==='object'?value.params:{})};
  const params={
    cutoff:number(input.cutoff,defaults.cutoff,30,20000),resonance:number(input.resonance,defaults.resonance,.1,18),
    attack:number(input.attack,defaults.attack,.002,4),decay:number(input.decay,defaults.decay,.004,mobile?.type===2?114:6),
    sustain:number(input.sustain,defaults.sustain,0,1),release:number(input.release,defaults.release,.008,6),
    detune:number(input.detune,defaults.detune,0,45),modIndex:number(input.modIndex,defaults.modIndex,0,12),
    ratio:number(input.ratio,defaults.ratio,.25,12),drive:number(input.drive,defaults.drive,0,1),
    brightness:number(input.brightness,defaults.brightness,0,1),blend:number(input.blend,defaults.blend,0,1),
    octave:Math.round(number(input.octave,defaults.octave,-3,3)),
    waveform:['sine','triangle','square','sawtooth'].includes(input.waveform)?input.waveform:defaults.waveform,
  };
  if(imported)params.gain=number(input.gain,1,0,4);
  if(sytrus)return {engine,preset:'imported-sytrus',params,sytrusPatch:normalizeSytrusPatch(value.sytrusPatch)};
  if(harmor)return {engine,preset:'imported-harmor',params,harmorPatch:normalizeHarmorPatch(value.harmorPatch)};
  if(threeOsc)return {engine,preset:'imported-threeOsc',params,threeOscPatch:normalizeSytrusPatch(value.threeOscPatch)};
  if(mobile)return {engine,preset:'imported-mobile',params,mobilePatch:mobile};
  if(kepler)return {engine,preset:'imported-kepler',params,keplerPatch:normalizeKeplerPatch(value.keplerPatch)};
  return {engine,preset:preset.id,params};
}

function additivePlayback(spec,key){
  if(spec.engine==='sytrus')return spec.sytrusPatch;
  if(spec.engine==='harmor')return harmorPlaybackPatch(spec.harmorPatch,key);
  if(spec.engine==='threeOsc')return spec.threeOscPatch;
  if(spec.engine==='kepler')return keplerPlaybackPatch(spec.keplerPatch);
  return null;
}

export function instrumentTailSeconds(spec){
  const patch=additivePlayback(spec);
  return patch?sytrusTailSeconds(patch):spec.params.release;
}

// Fourier coefficients are generated here, never imported from another instrument.
export function harmonicCoefficients(brightness=.5,blend=.5,variant=0,maxHarmonics=64) {
  const count=Math.round(number(maxHarmonics,64,1,64));
  const real=new Float32Array(count+1),imag=new Float32Array(count+1);
  brightness=number(brightness,.5,0,1);blend=number(blend,.5,0,1);
  for(let h=1;h<=count;h++) {
    const rolloff=1.05+(1-brightness)*2.7;
    const odd=h%2?1:blend;
    const formant=variant?(.3+.7*Math.exp(-(((h-(3+brightness*9))/4)**2))):1;
    imag[h]=odd*formant/Math.pow(h,rolloff);
  }
  imag[1]=Math.max(imag[1],.25);
  return {real,imag};
}

function distortion(amount) {
  const curve=new Float32Array(1025),k=1+amount*14,norm=Math.tanh(k);
  for(let i=0;i<curve.length;i++){const x=i*2/(curve.length-1)-1;curve[i]=amount>0?Math.tanh(k*x)/norm:x;}
  return curve;
}

/** Caller supplies note velocity/pan and channel volume in destination. */
// Generated white noise shared by voices in a context. The phase is note-relative.
const noiseBuffers=new WeakMap();
function noiseBuffer(ctx){
  if(!noiseBuffers.has(ctx)){
    const buffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate),data=buffer.getChannelData(0);
    let state=109;
    for(let i=0;i<data.length;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;data[i]=state/2147483648-1;}
    noiseBuffers.set(ctx,buffer);
  }
  return noiseBuffers.get(ctx);
}

function mobileFilter(param,voice,when,elapsed,gate){
  const {attack,decay,sustain,release,depth}=voice.env;
  const level=t=>t<attack?t/attack:t<attack+decay?1+(sustain-1)*(t-attack)/decay:sustain;
  const cents=g=>1200*Math.max(-12,Math.min(12,voice.tracking+depth*g));
  param.setValueAtTime(cents(level(elapsed)),when);
  for(const t of [attack,attack+decay])if(t>elapsed&&t<elapsed+gate)
    param.linearRampToValueAtTime(cents(level(t)),when+t-elapsed);
  param.linearRampToValueAtTime(cents(level(elapsed+gate)),when+gate);
  param.linearRampToValueAtTime(cents(0),when+gate+release);
}

export function createSynthVoice(context,instrument,event,when,gateDuration,destination,options={}) {
  let spec=normalizeInstrument(instrument),p=spec.params;
  const spectralKey=number(event?.key,60,0,131)+(number(event?.finePitch,120,0,240)-120)/10+
    number(options.pitchCents,0,-9600,9600)/100;
  const patch=additivePlayback(spec,spectralKey);
  if(spec.engine==='kepler'){
    const {chorusMode,velocityAmount}=spec.keplerPatch;
    const velocity=number(event?.velocity,100,1,128);
    const velocityCorrection=(1-velocityAmount+velocityAmount*velocity/128)/(velocity/100);
    const scaleParams=params=>params.gain===undefined?params:{...params,gain:params.gain*velocityCorrection};
    // Reuse the independent BBD chorus approximation with the selected mode.
    const rate=chorusMode===3?8:chorusMode===2?.6:.4;
    const chorus=chorusMode?createVintageChorus(context,{profile:'vintage-chorus-v1',mode:chorusMode===2?1:0,
      waveform:0,speed:0,phaseDifference:.5,time1:0,time2:0,mix:.5,feedback:0,highPass:0,gain:0,noise:0,
      startPhase:Math.max(0,when*rate)%1,linked:chorusMode===3,mono:false,invertWet:false,noiseGate:false,tempoSync:false}):null;
    chorus?.output.connect(destination);
    try{
      const voice=createSytrusVoice(context,patch,event,when,gateDuration,chorus?.input||destination,{...options,
        params:scaleParams(p),onEnded:()=>{chorus?.disconnect();options.onEnded?.();}});
      return {...voice,update:(params,at)=>voice.update(scaleParams(params),at),
        dispose:()=>{voice.dispose();chorus?.disconnect();}};
    }catch(error){chorus?.disconnect();throw error;}
  }
  if(patch)return createSytrusVoice(context,patch,event,when,gateDuration,destination,{...options,params:p});
  if(spec.engine==='flex')return createFlexVoice(context,spec.flexPatch,event,when,gateDuration,destination,{...options,params:p});
  when=Math.max(context.currentTime||0,Number.isFinite(when)?when:context.currentTime||0);
  gateDuration=number(gateDuration,.25,.002,600);
  const elapsed=number(options.elapsed,0,0,600),gateEnd=when+gateDuration;
  const nodes=[],sources=[],tunings=[],fmDepths=[],crossfades=[];
  let disposed=false,stopped=false,remaining=0,initialized=false;
  const own=node=>(nodes.push(node),node);
  const output=own(context.createGain()),filter=own(context.createBiquadFilter());
  const shaper=own(context.createWaveShaper()),envelope=own(context.createGain());
  filter.type='lowpass';shaper.oversample='2x';output.gain.value=.22;
  output.connect(filter).connect(shaper).connect(envelope).connect(destination);
  const key=number(event?.key,60,0,131),fine=(number(event?.finePitch,120,0,240)-120)*10;
  const base=440*2**((key-69)/12);
  const set=(param,value,now)=>{if(!initialized&&param.setValueAtTime)param.setValueAtTime(value,now);else if(param.setTargetAtTime)param.setTargetAtTime(value,now,.012);else param.value=value;};
  function osc(wave,gain,octave=0,detuneFactor=0,ratio=1) {
    const source=own(context.createOscillator()),level=own(context.createGain());
    source.type=wave;level.gain.value=gain;source.connect(level);sources.push(source);
    options.pitchSource?.connect(source.detune);
    tunings.push({source,octave,detuneFactor,ratio});return {source,level};
  }
  function periodic(source,variant=0) {
    const limit=Math.max(1,Math.min(64,Math.floor(context.sampleRate/(2*base*2**p.octave))));
    const c=harmonicCoefficients(p.brightness,p.blend,variant,limit);
    source.setPeriodicWave(context.createPeriodicWave(c.real,c.imag));
  }
  if(spec.engine==='mobile'){
    const model=mobileVoice(spec.mobilePatch,key,number(event.velocity,100,0,128));
    filter.type=model.filter;
    mobileFilter(filter.detune,model,when,elapsed,gateDuration);
    options.mobileCutoff?.connect(filter.detune);
    let pulseWave,carrier;
    for(const [i,t] of model.voices.entries()){
      const v=osc(t.wave,t.level,0,i%2?1:-1,t.ratio);
      options.mobilePitch?.connect(v.source.detune);
      if(t.pulse){
        if(!pulseWave){
          const real=new Float32Array(65),imag=new Float32Array(65);
          for(let h=1;h<65;h++)real[h]=Math.sin(Math.PI*h*t.pulse)/h;
          pulseWave=context.createPeriodicWave(real,imag);
        }
        v.source.setPeriodicWave(pulseWave);
      }
      if(model.fm&&i%2){
        const depth=own(context.createGain());depth.gain.value=base*model.fm;
        v.source.connect(depth).connect(carrier.frequency);
      }else carrier=v.source;
      if(t.pan){
        const pan=own(context.createStereoPanner());pan.pan.value=t.pan;v.level.connect(pan).connect(output);
      }else v.level.connect(output);
    }
    if(model.noise){
      const noise=own(context.createBufferSource()),mix=own(context.createGain());
      noise.buffer=noiseBuffer(context);noise.loop=true;mix.gain.value=.5*model.noise;
      noise.connect(mix).connect(output);sources.push(noise);
    }
  }else if(spec.engine==='analog') {
    // Three oscillator layers, each with three slightly detuned stereo subvoices.
    for(let layer=0;layer<3;layer++)for(let u=-1;u<=1;u++) {
      const v=osc(layer===2?'sine':p.waveform,layer===2?.095:.125,layer===2?-1:0,u+(layer===1?.24:0));
      const pan=own(context.createStereoPanner());pan.pan.value=u*.55;
      v.level.connect(pan).connect(output);
    }
  } else if(spec.engine==='fm') {
    const carrier=osc('sine',.8),mod1=osc('sine',1,0,0,'ratio'),mod2=osc('sine',1,0,0,'ratio2'),mod3=osc('sine',1,0,0,'ratio3');
    carrier.level.connect(output);
    mod1.level.connect(carrier.source.frequency);mod2.level.connect(mod1.source.frequency);mod3.level.connect(mod2.source.frequency);
    fmDepths.push({gain:mod1.level,factor:1},{gain:mod2.level,factor:.32},{gain:mod3.level,factor:.12});
  } else if(spec.engine==='additive') {
    for(const sign of [-1,1]) {
      const v=osc('sine',.45,0,sign*.35);periodic(v.source,0);
      const pan=own(context.createStereoPanner());pan.pan.value=sign*.25;v.level.connect(pan).connect(output);
    }
  } else {
    // Crossfade two independently built harmonic spectra; editable in real time.
    for(let table=0;table<2;table++)for(const sign of [-1,1]) {
      const v=osc('sine',.4,0,sign);periodic(v.source,table);
      const pan=own(context.createStereoPanner());pan.pan.value=sign*.55;v.level.connect(pan).connect(output);
      crossfades.push({gain:v.level,table,source:v.source});
    }
  }
  function levelAt(time,params) {
    const t=Math.max(0,time-when+elapsed);
    if(spec.mobilePatch?.type===2)return gmsLevelAt(t,params);
    if(t<params.attack)return t/params.attack;
    if(t<params.attack+params.decay)return 1-(1-params.sustain)*(t-params.attack)/params.decay;
    return params.sustain;
  }
  function scheduleEnvelope(now,old=p) {
    const gain=envelope.gain,start=Math.max(when,now),atGate=levelAt(gateEnd,p);
    gain.cancelScheduledValues(start);
    if(spec.mobilePatch?.type===2){
      const attackEnd=when+p.attack-elapsed;
      const releaseStart=Math.max(start,gateEnd);
      if(start<gateEnd){
        gain.setValueAtTime(levelAt(start,old),start);
        if(start<attackEnd)gain.setTargetAtTime(5,start,p.attack/Math.log(1.25));
        if(attackEnd<gateEnd)gain.setTargetAtTime(p.sustain,Math.max(start,attackEnd),p.decay/5);
      }
      gain.setValueAtTime(atGate*Math.exp(-6*(releaseStart-gateEnd)/p.release),releaseStart);
      gain.setTargetAtTime(0,releaseStart,p.release/6);
      const end=Math.max(start+.008,gateEnd+p.release);
      for(const source of sources)source.stop(end+.015);
      return;
    }
    gain.setValueAtTime(now>gateEnd?atGate*Math.max(0,1-(now-gateEnd)/p.release):levelAt(start,old),start);
    const attackEnd=when+p.attack-elapsed,decayEnd=attackEnd+p.decay;
    if(attackEnd>start&&attackEnd<gateEnd)gain.linearRampToValueAtTime(1,attackEnd);
    if(decayEnd>start&&decayEnd<gateEnd)gain.linearRampToValueAtTime(p.sustain,decayEnd);
    if(gateEnd>=start)gain.linearRampToValueAtTime(atGate,gateEnd);
    const end=Math.max(start+.008,gateEnd+p.release);
    gain.linearRampToValueAtTime(0,end);
    for(const source of sources)source.stop(end+.015);
  }
  function update(params,now=context.currentTime||when) {
    if(disposed||stopped)return;
    const old=p;p=normalizeInstrument({...spec,params:{...p,...params}}).params;spec={...spec,params:p};
    now=Math.max(when,Number.isFinite(now)?now:when);
    if(spec.engine==='mobile')set(output.gain,.22*p.gain,now);
    set(filter.frequency,Math.min(p.cutoff,context.sampleRate*.45),now);set(filter.Q,p.resonance,now);
    shaper.curve=distortion(p.drive);
    const f=base*2**p.octave;
    for(const t of tunings) {
      const ratio=t.ratio==='ratio'?p.ratio:t.ratio==='ratio2'?p.ratio*1.5:t.ratio==='ratio3'?p.ratio*2.01:t.ratio;
      set(t.source.frequency,Math.min(context.sampleRate*.45,f*2**t.octave*ratio),now);
      set(t.source.detune,fine+(spec.engine==='mobile'?number(options.pitchCents,0,-9600,9600):0)+t.detuneFactor*p.detune,now);
      if(spec.engine==='analog'&&t.octave===0)t.source.type=p.waveform;
      if(spec.engine==='additive')periodic(t.source,0);
    }
    for(const m of fmDepths)set(m.gain.gain,f*p.modIndex*m.factor,now);
    for(const cross of crossfades){set(cross.gain.gain,.45*(cross.table?p.blend:1-p.blend),now);periodic(cross.source,cross.table);}
    scheduleEnvelope(now,old);
    initialized=true;
  }
  function dispose() {
    if(disposed)return;disposed=true;
    try{options.mobileCutoff?.disconnect(filter.detune);}catch{}
    for(const t of tunings)try{options.mobilePitch?.disconnect(t.source.detune);}catch{}
    for(const node of nodes){try{node.disconnect();}catch{}}
  }
  function stop(at=context.currentTime||when) {
    if(disposed||stopped)return;stopped=true;at=Math.max(when,Number.isFinite(at)?at:when);
    const gain=envelope.gain;
    if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(at);
    else {gain.cancelScheduledValues(at);gain.setValueAtTime(levelAt(at,p),at);}
    gain.linearRampToValueAtTime(0,at+.015);
    for(const source of sources){try{source.stop(at+.02);}catch{}}
  }
  remaining=sources.length;
  for(const source of sources)source.addEventListener('ended',()=>{if(--remaining===0){dispose();options.onEnded?.();}},{once:true});
  for(const source of sources)source.start(when);
  update(p,when);
  return {sources,stop,update,dispose};
}
