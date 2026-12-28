import {mobileTranspose,miniRelease} from './mobile-model.js';

import {createOfflineCapture} from './offline-capture.js';
import {clamp,ticksToSeconds,planProject,audibleChannels,audioMotion} from './music.js';
import {decodeSample,sampleSettings,sampleWindow,sampleReferences,sampleChannelAt,directWaveStereoBalance,prepareSample,scheduleEnvelope,scheduleClipEnvelope,CutGroups} from './sampler.js';
import {prepareDsp,hasDsp} from './dsp-context.js';
import {createSynthVoice,normalizeInstrument,instrumentTailSeconds} from './synth.js';
import {buildMixerGraph,describeMixer} from './mixer.js';
import {sendLevel} from './mixer-routing.js';
import {automationSegments,compileAutomation,tempoClock,scheduleAutomation,automationTargets,targetKey} from './automation.js';
import {scheduleExpression,pitchMotion,expressionForTempo} from './articulation.js';
import {recoverProjectSamples} from './sample-recovery.js';
import {fetchSampleBytes} from './sample-fetch.js';
import {NIGHT_FX_TYPES,nightFxStructure} from './night-fx-model.js';
import {flexTailSeconds} from './flex-model.js';
import {createFlexMaster,flexMasterSettings} from './flex-master.js';
import {harmorEffects} from './harmor-model.js';
import {createEffectChain,effectChainTail} from './master-effects.js';
import {sourceLatencyPlan} from './instrument-latency.js';
import {ClipPitchCache,clipPitchCents} from './clip-pitch.js';
import {createWaveTravellerVoice} from './wave-traveller-voice.js';
import {scratchDuration} from './wave-traveller-dsp.js';

export const PAUSE_FADE_SECONDS=2.5;
const pauseFade=Float32Array.from({length:65},(_,i)=>{const t=i/64;return 1-t*t*(3-2*t);});

function mobileReleaseAt(channel,timelines,endTick){
  if(channel.instrument?.mobilePatch?.type!==0)return;
  const lane=timelines?.get(targetKey({scope:'channel',id:channel.id,parameter:'mobileRelease'}));
  const value=lane?.evaluate(endTick,true);
  if(Number.isFinite(value))return miniRelease(clamp(value,0,1));
}

export class AudioEngine {
  constructor() {
    this.context=null;this.cache=new Map();this.sampleMetadata=new Map();this.clipPitches=new ClipPitchCache();this.buses=new Map();this.nodes=new Set();this.voices=new Set();this.playing=false;
    this.generation=0;this.previewGeneration=0;this.previewState=null;this.retiringBuses=new Set();this.masterLevel=.75;this.diagnostics={scheduled:0,late:0,peak:0,reschedules:0,stolen:0,seekRebuilds:0};
  }
  async ready() {
    if(!this.context){
      this.context=new AudioContext({latencyHint:'interactive'});
      this.master=this.context.createGain();this.master.gain.value=this.masterLevel;
      this.compressor=this.context.createDynamicsCompressor();this.compressor.threshold.value=-6;
      this.compressor.knee.value=10;this.compressor.ratio.value=8;this.compressor.attack.value=.003;
      this.analyser=this.context.createAnalyser();this.analyser.fftSize=512;
      this.master.connect(this.analyser).connect(this.context.destination);this.limiterEnabled=false;
    }
    await this.context.resume();await prepareDsp(this.context);return this.context;
  }
  async loadSamples(project,context=this.context,isCurrent=()=>true,retry=true) {
    if(retry)await recoverProjectSamples(project,{isCurrent});
    const failures=[],stale=new Set();
    for(const {owner,sample:c,name} of sampleReferences(project)){
      if(!isCurrent())break;
      const url=c.sampleData||c.sample?.url;
      if(!url){failures.push(name+': сэмпл не найден в библиотеке. Назначьте файл сэмпла каналу.');continue;}
      if(this.cache.has(url))continue;
      try{const bytes=await fetchSampleBytes(url,{isCurrent});
        const {buffer,metadata}=await decodeSample(bytes,context);
        if(!isCurrent())break;
        this.cache.set(url,buffer);this.sampleMetadata.set(url,metadata);
      }catch(ex){if(ex.status===404)stale.add(owner.id);failures.push(name+': '+ex.message);}
    }
    if(retry&&stale.size&&await recoverProjectSamples(project,{ids:stale,isCurrent}))return this.loadSamples(project,context,isCurrent,false);
    const pitchJobs=this.clipPitchJobs(project,context);
    this.clipPitches.prune(new Set(pitchJobs.map(job=>job.source)));
    for(const {channel,source} of pitchJobs){
      if(!isCurrent())break;
      try{await this.clipPitches.prepare(context,source,clipPitchCents(channel),isCurrent);}
      catch(error){failures.push(channel.name+': '+error.message);}
    }
    return failures;
  }
  buffer(c,key=60,velocity=100){c=sampleChannelAt(c,key,velocity);return c?this.cache.get(c.sampleData||c.sample?.url):undefined;}
  clipPitchJobs(project,context=this.context){
    const audioIds=new Set((project.clips||[]).filter(c=>c.kind==='audio').map(c=>c.ref)),jobs=[];
    for(const channel of project.channels||[])if(audioIds.has(channel.id)&&clipPitchCents(channel)){
      const source=this.buffer(channel);if(source)jobs.push({channel,source:prepareSample(context,source,sampleSettings(channel))});
    }
    return jobs;
  }
  pruneCache(project){
    const active=new Set(sampleReferences(project).map(({sample:c})=>c.sampleData||c.sample?.url).filter(Boolean));
    for(const key of this.cache.keys())if(!active.has(key)){this.cache.delete(key);this.sampleMetadata.delete(key);}
    this.clipPitches.prune(new Set(this.clipPitchJobs(project).map(job=>job.source)));
  }
  setLimiter(enabled){
    enabled=!!enabled;if(!this.context||this.limiterEnabled===enabled)return;
    this.master.disconnect();this.compressor.disconnect();
    if(enabled)this.master.connect(this.compressor).connect(this.analyser);else this.master.connect(this.analyser);
    this.limiterEnabled=enabled;
  }
  impulse(context){
    const buffer=context.createBuffer(2,Math.ceil(context.sampleRate*1.3),context.sampleRate);let seed=197831;
    for(let ch=0;ch<2;ch++){const data=buffer.getChannelData(ch);for(let i=0;i<data.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=(seed/2147483648-1)*Math.pow(1-i/data.length,3)*.45;
    }}return buffer;
  }
  buildBuses(context,project,master){
    const buses=new Map(),audible=audibleChannels(project),cutGroups=new CutGroups();
    const sourcePlan=sourceLatencyPlan(project,context.sampleRate);buses.sourcePlan=sourcePlan;
    const flexCount=project.channels.filter(c=>c.instrument?.engine==='flex'&&c.kind==='synth').length;
    if(flexCount&&!hasDsp(context))throw new Error('Limiter Spectra требует AudioWorklet через HTTPS или localhost.');
    if(flexCount*context.sampleRate*(8.01*8+16)>64*1024*1024)throw new Error('Буферы FX инструментов Spectra превышают бюджет 64 МБ.');
    const targets=automationTargets(project);let minBpm=project.bpm;
    const songClock=tempoClock(project,compileAutomation(automationSegments(project,'song')));
    for(const tick of songClock.changes)minBpm=Math.min(minBpm,songClock.bpmAt(tick));
    for(const p of project.patterns||[])for(const lane of p.automation||[])if(lane.enabled!==false&&lane.target?.scope==='tempo')for(const point of lane.points)minBpm=Math.min(minBpm,point.value);
    // Each transport/preview owns its output gate; retiring a graph cannot fade a new song.
    const output=context.createGain();output.connect(master);buses.outputNode=output;
    const sourceInserts=new Set(project.channels.filter(c=>!c.midiOut&&![3,5].includes(c.sourceType)).map(c=>c.mixerInsert??0));
    let graph;try{graph=buildMixerGraph(context,project.mixer,output,{targets,bpm:project.bpm,maxBufferSeconds:Math.min(48,480/Math.max(10,minBpm)),meters:context===this.context,sourceInserts});}
    catch(error){output.disconnect();throw error;}
    buses.mixerGraph=graph;buses.bindings=[...graph.bindings];
    const harmorMemory={used:0,limit:64*1024*1024};
    try{
    for(const c of project.channels){
      if(c.midiOut||[3,5].includes(c.sourceType))continue;
      const destination=graph.inputFor(c.mixerInsert??0);
      const input=context.createGain(),gain=context.createGain(),pan=context.createStereoPanner(),delay=context.createDelay(2),feedback=context.createGain(),wet=context.createGain();
      const nodes=[input,gain,pan,delay,feedback,wet];input.gain.value=audible.has(c.id)?1:0;gain.gain.value=c.volume;pan.pan.value=clamp(c.pan||0,-1,1);
      // Generator master processing sees the summed voices before host channel
      // volume/pan and channel echo. This matters for nonlinear limiter input.
      const padding=sourcePlan.padding(c.id);let alignment,afterInstrument;
      const installAlignment=()=>{if(!padding)return;if(alignment){afterInstrument.disconnect(alignment);alignment.disconnect();}
        alignment=context.createDelay((padding+1)/context.sampleRate);alignment.channelCount=2;alignment.channelCountMode='explicit';alignment.delayTime.value=padding/context.sampleRate;afterInstrument.connect(alignment).connect(gain);};
      const instrumentOutput=padding?context.createGain():gain;if(padding)nodes.push(instrumentOutput);
      const flexMaster=c.kind==='synth'&&c.instrument?.engine==='flex'?createFlexMaster(context,c.instrument.flexPatch,instrumentOutput,project.bpm):null;
      const internalFx=c.kind==='synth'&&c.instrument?.engine==='harmor'?harmorEffects(c.instrument.harmorPatch,project.bpm):[];
      let harmorFx=null;
      if(internalFx.length){
        if(!hasDsp(context))throw new Error('Внутренние эффекты Harmor требуют AudioWorklet.');
        // The reserved room buffers total less than four seconds of mono PCM.
        if(internalFx.some(effect=>effect.reverbTopology==='harmorRoom'))harmorMemory.used+=context.sampleRate*16;
        harmorFx=createEffectChain(context,internalFx,instrumentOutput,{bpm:project.bpm,
          maxBufferSeconds:480/minBpm,nightMemoryBudget:harmorMemory,patcherFixedMix:true});
        harmorFx.tailSeconds=effectChainTail(harmorEffects(c.instrument.harmorPatch,minBpm));
      }
      let generatorInput=input;
      if(typeof c.mobileEnabled==='boolean'){
        const gate=context.createGain();gate.gain.value=Number(c.mobileEnabled);
        input.connect(gate);nodes.push(gate);generatorInput=gate;
        buses.bindings.push({keys:[targetKey({scope:'channel',id:c.id,parameter:'mobileEnable'})],
          defaults:[gate.gain.value],param:gate.gain,convert:v=>Number(v[0]>=.5),atSource:true});
      }
      generatorInput.connect(flexMaster?.input||harmorFx?.input||instrumentOutput);afterInstrument=instrumentOutput;installAlignment();
      let toneTail=gain;
      const hpKey=targetKey({scope:'channel',id:c.id,parameter:'highpass'});
      const timbreKey=targetKey({scope:'channel',id:c.id,parameter:'timbre'});
      if(flexMaster?.highpass){
        const param=flexMaster.highpass.offset;
        buses.bindings.push({keys:[hpKey],defaults:[param.value],param,convert:v=>clamp(v[0],0,1)});
      }else if(c.tone||targets.has(hpKey)||targets.has(timbreKey)){
        const highpass=context.createBiquadFilter();highpass.type='highpass';highpass.frequency.value=c.tone?.highpass??20;highpass.Q.value=0;
        gain.connect(highpass);toneTail=highpass;nodes.push(highpass);
        buses.bindings.push({keys:[hpKey],defaults:[Math.log(highpass.frequency.value/20)/Math.log(1000)],param:highpass.frequency,convert:v=>Math.min(context.sampleRate*.499,20*1000**clamp(v[0],0,1))});
      }
      if(c.tone||targets.has(timbreKey)||(!flexMaster?.highpass&&targets.has(hpKey))){
        const timbre=context.createBiquadFilter();timbre.type='highshelf';timbre.frequency.value=2000;timbre.gain.value=((c.tone?.timbre??.5)-.5)*36;
        toneTail.connect(timbre);toneTail=timbre;nodes.push(timbre);
        buses.bindings.push({keys:[timbreKey],defaults:[c.tone?.timbre??.5],param:timbre.gain,convert:v=>(clamp(v[0],0,1)-.5)*36});
      }
      const channelDestination=destination;
      toneTail.connect(pan).connect(channelDestination);pan.connect(delay);delay.connect(feedback).connect(delay);delay.connect(wet).connect(channelDestination);
      const fx=c.effects||{};delay.delayTime.value=clamp(Number(fx.time??.25),.03,1.5);feedback.gain.value=clamp(Number(fx.feedback??.28),0,.7);wet.gain.value=clamp(Number(fx.delay)||0,0,.7);
      const bus={input,gain,pan,delay,feedback,wet,nodes,context,master:channelDestination,reverb:null,verbWet:null,cutGroups,flexMaster,harmorFx,
        resetAlignment:installAlignment,disconnectAlignment:()=>alignment?.disconnect()};buses.set(c.id,bus);
      const patch=c.instrument?.engine==='mobile'?c.instrument.mobilePatch:null;
      const type=patch?.type??(c.kind==='sample'&&Number.isFinite(c.mobileTuning)?1:null);
      if(type!==null){
        const bind=(parameter,initial,delta)=>{
          const key=targetKey({scope:'channel',id:c.id,parameter});
          if(!targets.has(key))return;
          const source=context.createConstantSource();source.offset.value=0;bus[parameter]=source;source.start();
          buses.bindings.push({keys:[key],defaults:[initial],param:source.offset,convert:v=>delta(clamp(v[0],0,1)),atSource:true});
        };
        const pitch=type===1?c.mobileTuning:patch.values[type===23?36:type===0?2:28];
        bind('mobilePitch',pitch,x=>100*(mobileTranspose(type,x)-mobileTranspose(type,pitch)));
        if(type===0||type===23){
          const cutoff=patch.values[type===0?9:19];
          bind('mobileCutoff',cutoff,x=>12360*(x-cutoff));
        }
      }
      if(flexMaster){
        const source=context.createConstantSource();source.offset.value=c.instrument.flexPatch.controls.cutoff??.5;source.start();bus.flexCutoff=source;
        if(flexMaster.highpass&&flexMaster.zoneDepth){
          const depth=context.createGain();depth.gain.value=flexMaster.zoneDepth;
          flexMaster.highpass.connect(depth).connect(source.offset);nodes.push(depth);
        }
        buses.bindings.push({keys:[targetKey({scope:'channel',id:c.id,parameter:'flexCutoff'})],defaults:[source.offset.value],param:source.offset,convert:v=>clamp(v[0],0,1)});
      }
      buses.bindings.push({keys:[targetKey({scope:'channel',id:c.id,parameter:'volume'})],defaults:[c.volume],param:gain.gain,convert:v=>clamp(v[0],0,1.5)},
        {keys:[targetKey({scope:'channel',id:c.id,parameter:'pan'})],defaults:[(pan.pan.value+1)/2],param:pan.pan,convert:v=>clamp(v[0]*2-1,-1,1)});
      this.setReverb(bus,Number(fx.reverb)||0);
    }
    }catch(error){this.disconnectBuses(buses);throw error;}
    const offset=sourcePlan.latencySamples/context.sampleRate;
    const sourceControls=new Set([...buses.values()].filter(b=>b.flexCutoff).map(b=>b.flexCutoff.offset));
    for(const bus of buses.values())if(bus.flexMaster?.highpass)sourceControls.add(bus.flexMaster.highpass.offset);
    for(const binding of graph.bindings||[])binding.latencySeconds=(binding.latencySeconds||0)+offset;
    for(const binding of buses.bindings)if(!graph.bindings?.includes(binding)&&!binding.atSource&&!sourceControls.has(binding.param))binding.latencySeconds=(binding.latencySeconds||0)+offset;
    graph.latencySamples+=sourcePlan.latencySamples;
    const transport=graph.scheduleTransport,reset=graph.resetState;
    graph.scheduleTransport=(clock,when,start,end,...rest)=>{
      transport?.(clock,when+offset,start,end,...rest);
      for(const b of buses.values()){
        b.flexMaster?.scheduleTransport(clock,when,start,end,...rest);
        for(const processor of b.harmorFx?.transports||[]){
          const bpm=processor.parameters.get('bpm');bpm.cancelScheduledValues(0);
          for(const tick of [start,...clock.changes.filter(t=>t>start&&t<end)])bpm.setValueAtTime(clock.bpmAt(tick),when+clock.between(start,tick));
        }
      }
    };
    graph.resetState=(...args)=>{reset?.(...args);for(const b of buses.values()){b.flexMaster?.resetState();b.harmorFx?.resetState();b.resetAlignment();}};
    return buses;
  }
  setReverb(bus,amount){
    amount=clamp(amount,0,.7);
    if(amount>0&&!bus.reverb){
      bus.reverb=bus.context.createConvolver();bus.reverb.buffer=this.impulse(bus.context);bus.verbWet=bus.context.createGain();
      bus.pan.connect(bus.reverb).connect(bus.verbWet).connect(bus.master);bus.nodes.push(bus.reverb,bus.verbWet);
    }
    if(bus.verbWet)bus.verbWet.gain.setTargetAtTime(amount,bus.context.currentTime,.015);
  }
  disconnectBuses(buses=this.buses){
    for(const b of buses.values()){
      for(const src of [b.mobilePitch,b.mobileCutoff,b.flexCutoff]){
        if(!src)continue;
        try{src.stop();}catch{}
        src.disconnect();
      }
      b.flexMaster?.disconnect();b.harmorFx?.disconnect();b.disconnectAlignment?.();
      for(const n of b.nodes)n.disconnect();
    }
    buses.mixerGraph?.disconnect();buses.outputNode?.disconnect();buses.clear();
    buses.mixerGraph=null;buses.outputNode=null;
  }
  updateMix(project){
    if(!this.context)return;this.setLimiter(project.masterLimiter);const audible=audibleChannels(project),now=this.context.currentTime;
    for(const c of project.channels){
      const b=this.buses.get(c.id);if(!b)continue;
      if(b.input)b.input.gain.setTargetAtTime(audible.has(c.id)?1:0,now,.01);
      if(!this.automationOwned?.has(targetKey({scope:'channel',id:c.id,parameter:'volume'})))b.gain.gain.setTargetAtTime(b.input?c.volume:audible.has(c.id)?c.volume:0,now,.01);
      if(!this.automationOwned?.has(targetKey({scope:'channel',id:c.id,parameter:'pan'})))b.pan.pan.setTargetAtTime(clamp(c.pan||0,-1,1),now,.01);
      const fx=c.effects||{};b.wet.gain.setTargetAtTime(clamp(Number(fx.delay)||0,0,.7),now,.015);
      b.delay.delayTime.setTargetAtTime(clamp(Number(fx.time)||.25,.03,1.5),now,.025);
      b.feedback.gain.setTargetAtTime(clamp(Number(fx.feedback??.28),0,.7),now,.015);this.setReverb(b,Number(fx.reverb)||0);
    }this.master.gain.setTargetAtTime(this.masterLevel,now,.01);
    const graph=this.buses.mixerGraph;
    for(const insert of project.mixer?.inserts||[]){
      const node=graph?.inserts.get(insert.id);if(!node)continue;
      node.eq?.update(insert.eq);
      node.chain?.updateDynamics(insert.effects);
      node.chain?.updateNightEffects(insert.effects,this.automationOwned);
      node.chain?.updatePatcherEffects(insert.effects,this.automationOwned);
      if(!node.controllerVolume&&!this.automationOwned?.has(targetKey({scope:'insert',id:insert.id,parameter:'volume'})))node.gain.gain.setTargetAtTime(clamp(insert.volume??1,0,1.5),now,.01);
      if(!this.automationOwned?.has(targetKey({scope:'insert',id:insert.id,parameter:'pan'})))node.pan.pan.setTargetAtTime(clamp(insert.pan??0,-1,1),now,.01);
      node.gate.gain.setTargetAtTime(insert.enabled===false||graph.audible&&!graph.audible.has(insert.id)&&insert.id!==0?0:1,now,.01);
      for(const route of insert.routes||[]){const key=targetKey({scope:'send',id:insert.id,to:route.to,parameter:'amount'}),send=graph.sends.get(`${insert.id}:${route.to}`);
        if(send&&!this.automationOwned?.has(key)){const spec=graph.routeSpecs.get(`${insert.id}:${route.to}`);send.gain.setTargetAtTime(spec.kind==='sidechain'?0:sendLevel(spec,route.amount??1),now,.01);}}
    }
  }
  updateInstrument(channel){
    const spec=normalizeInstrument(channel.instrument);
    const params=spec.engine==='sytrus'?{...spec.params,sytrusPatch:spec.sytrusPatch}:spec.engine==='flex'?{...spec.params,flexPatch:spec.flexPatch}:spec.params;
    const bus=this.buses.get(channel.id);
    if(spec.engine==='flex'){
      bus?.flexMaster?.update(spec.flexPatch,this.project?.bpm||120);
      if(bus?.flexCutoff&&!this.automationOwned?.has(targetKey({scope:'channel',id:channel.id,parameter:'flexCutoff'})))
        bus.flexCutoff.offset.setTargetAtTime(spec.flexPatch.controls.cutoff??.5,this.context.currentTime,.008);
      if(bus?.flexMaster?.highpass&&!this.automationOwned?.has(targetKey({scope:'channel',id:channel.id,parameter:'highpass'})))
        bus.flexMaster.highpass.offset.setTargetAtTime(spec.flexPatch.controls.macro1??spec.flexPatch.macros?.[0]??0,this.context.currentTime,.008);
    }
    for(const voice of this.voices)if(voice.channel===channel.id&&voice.engine===spec.engine)voice.control.update(params,this.context.currentTime);
  }
  voice(context,channel,event,when,duration,bus,project,offsetSeconds=0,track=false,clock=null,timelines=null){
    if(channel?.kind==='sample')channel=sampleChannelAt(channel,event.key,event.velocity);
    if(!channel||!bus||duration<=0||event.velocity<=0||channel.kind==='unsupported'||event.type==='audio'&&event.audioGain===0)return;
    if(track&&this.voices.size>=64){const oldest=this.voices.values().next().value;oldest?.control.stop();if(oldest){this.voices.delete(oldest);for(const source of oldest.control.sources)this.nodes.delete(source);}this.diagnostics.stolen++;}
    const gain=context.createGain(),expressionGain=context.createGain(),pan=context.createStereoPanner(),zonePan=clamp(Number(channel.samplePan)||0,-1,1);
    const baseExpression=expressionForTempo(event,clock),notePan=event.pan||0;
    const directWave=event.type==='note'&&channel.kind==='sample'?channel.directWaveVoice:null;
    const voicePan=clamp(notePan+zonePan,-1,1);
    const balance=directWave&&this.buffer(channel)?.numberOfChannels===2&&
      !baseExpression?.some(point=>(point.pan||0)!==notePan)?directWaveStereoBalance(directWave.pan,voicePan):null;
    gain.gain.value=channel.kind==='sample'&&Number.isFinite(channel.sampleGain)?clamp(channel.sampleGain,0,16):1;
    // The common expression lane uses velocity/100. DirectWave receives velocity/127.
    if(directWave)gain.gain.value*=directWave.gain*100/127;
    expressionGain.gain.value=clamp(event.velocity/100,0,1.28);
    const clipGain=event.type==='audio'&&((event.audioGain??1)!==1||event.fadeInSeconds||event.fadeOutSeconds)?context.createGain():null;
    const output=bus.input||bus.gain, balanceNodes=[];
    gain.connect(expressionGain);
    if(balance&&balance[0]!==balance[1]){
      const splitter=context.createChannelSplitter(2),merger=context.createChannelMerger(2);
      expressionGain.connect(splitter);merger.connect(output);balanceNodes.push(splitter,merger);
      for(const [side,level] of balance.entries()){
        const sideGain=context.createGain();sideGain.gain.value=level;
        splitter.connect(sideGain,side);sideGain.connect(merger,0,side);balanceNodes.push(sideGain);
      }
    }else{
      if(balance)gain.gain.value*=balance[0];
      pan.pan.value=balance?0:voicePan;
      if(clipGain)expressionGain.connect(clipGain).connect(pan);else expressionGain.connect(pan);
      pan.connect(output);
    }
    const timeTicks=ticks=>clock?clock.between(event.tick,event.tick+ticks):ticksToSeconds(ticks,project);
    const expression=zonePan&&baseExpression?baseExpression.map(p=>({...p,pan:clamp((p.pan||0)+zonePan,-1,1)})):baseExpression,pitchSource=expression?.length>1?context.createConstantSource():null;
    if(pitchSource){scheduleExpression(context,expression,event,when,offsetSeconds,duration,pitchSource.offset,expressionGain.gain,pan.pan,clock,project);pitchSource.start(when);}
    let entry,control;
    const ended=()=>{if(entry)this.voices.delete(entry);if(control)for(const s of control.sources)this.nodes.delete(s);if(pitchSource){try{pitchSource.stop();}catch{}pitchSource.disconnect();}gain.disconnect();expressionGain.disconnect();clipGain?.disconnect();pan.disconnect();for(const node of balanceNodes)node.disconnect();};
    if(channel.waveTraveller&&channel.kind==='sample'&&event.type!=='audio'){
      const original=this.buffer(channel),patch=channel.waveTraveller.patches[event.key];
      if(!original||!patch){ended();return;}
      const elapsed=offsetSeconds+(clock?clock.between(event.tick-(event.offsetTicks||0),event.tick):timeTicks(event.offsetTicks||0));
      const gate=Number.isFinite(event.clipEnd)?Math.min(duration,timeTicks(event.clipEnd-event.tick)-offsetSeconds):duration;
      if(gate<=0){ended();return;}
      control=createWaveTravellerVoice(context,original,patch,event,when,gate,gain,{elapsed,onEnded:ended,onError:message=>{(bus.scratchErrors||=[]).push(message);},pitchSource,pitchCents:channel.pitchCents||0,bpm:clock?.bpmAt(event.tick)??project.bpm});
    }else if(channel.kind==='sample'){
      const original=this.buffer(channel);if(!original){ended();return;}
      const settings=sampleSettings(channel),prepared=prepareSample(context,original,settings);
      const buffer=event.type==='audio'?this.clipPitches.get(prepared,clipPitchCents(channel)):prepared;
      const metadata=this.sampleMetadata.get(channel.sampleData||channel.sample?.url)||{};
      const source=context.createBufferSource();source.buffer=buffer;
      const cents=clamp(((event.finePitch??120)-120)*10+(Number(channel.pitchCents)||0),-10800,10800),rate=event.type==='audio'?1:2**((event.key-(channel.rootKey??60)+cents/100)/12);
      const {start:trimStart,end:trimEnd}=sampleWindow(buffer,settings,event);
      const elapsed=offsetSeconds+(clock?clock.between(event.tick-(event.offsetTicks||0),event.tick):timeTicks(event.offsetTicks||0)),origin=event.expressionOrigin??event.tick;
      const motionPoints=expression?.map(p=>({time:clock?clock.between(event.tick-(event.offsetTicks||0),event.tick-(event.offsetTicks||0)+p.tick-origin):(p.tick-origin)/project.ppq*60/project.bpm,pitch:p.pitch}));
      const motion=event.type==='audio'?audioMotion(event,elapsed,trimEnd-trimStart,project,clock):
        pitchMotion(motionPoints,event.key+((event.finePitch??120)-120)/10,channel.rootKey??60,clamp(Number(channel.pitchCents)||0,-9600,9600),elapsed,Math.max(0,trimEnd-trimStart),elapsed+duration);
      source.playbackRate.value=motion.rate??rate;
      if(event.sourceSecondsPerBeat&&clock){
        let low=0,high=clock.changes.length;
        while(low<high){const mid=(low+high)>>>1;if(clock.changes[mid]<=motion.tick)low=mid+1;else high=mid;}
        for(let i=low;i<clock.changes.length&&clock.changes[i]<event.clipEnd;i++){
          const tick=clock.changes[i];
          source.playbackRate.setValueAtTime(event.sourceSecondsPerBeat*clock.bpmAt(tick)/60,when+clock.between(motion.tick,tick));
        }
      }
      if(pitchSource)pitchSource.connect(source.detune);
      if(bus.mobilePitch){
        bus.mobilePitch.connect(source.detune);
        source.addEventListener('ended',()=>{try{bus.mobilePitch.disconnect(source.detune);}catch{}},{once:true});
      }
      let offset=trimStart+motion.consumed;
      const frames=settings.loopFrames||metadata.loop,rateHz=metadata.sampleRate||buffer.sampleRate;
      const loop=settings.loopRegion||(frames?{start:frames.start/rateHz,end:frames.end/rateHz}:null);
      if(settings.loop&&loop&&event.type!=='audio'){
        const start=settings.reverse?buffer.duration-loop.end:loop.start;
        const end=settings.reverse?buffer.duration-loop.start:loop.end;
        source.loopStart=Math.max(trimStart,start);source.loopEnd=Math.min(trimEnd,end);source.loop=source.loopEnd>source.loopStart;
        if(source.loop&&offset>=source.loopEnd)offset=source.loopStart+(offset-source.loopStart)%(source.loopEnd-source.loopStart);
      }
      if(offset>=trimEnd||trimEnd<=trimStart){ended();return;}
      const remaining=motion.remainingSeconds,env=settings.envelope;
      const gated=channel.oneShot===false||event.forcedGate||env.enabled||source.loop||event.type==='audio';
      const clipGate=Number.isFinite(event.clipEnd)?timeTicks(event.clipEnd-event.tick)-offsetSeconds:duration;
      const gate=Math.max(0,Math.min(duration,clipGate));
      const life=gated?Math.min(source.loop?Infinity:remaining,gate+(env.enabled&&event.type!=='audio'?env.release:0)):remaining;
      if(life<=0){ended();return;}
      if(clipGain)scheduleClipEnvelope(clipGain.gain,event,when,elapsed,life,elapsed+duration);
      const velocity=gain.gain.value;scheduleEnvelope(gain.gain,env,when,gate,elapsed,velocity);
      // Optional declick is explicit; unprocessed one-shots retain their attack.
      if(!env.enabled&&settings.declick){const edge=Math.min(settings.declick,life/2);
        gain.gain.setValueAtTime(0,when);gain.gain.linearRampToValueAtTime(velocity,when+edge);
        gain.gain.setValueAtTime(velocity,when+life-edge);gain.gain.linearRampToValueAtTime(0,when+life);
      }
      const lowpass=event.type==='note'&&channel.sampleLowpass?context.createBiquadFilter():null;
      if(lowpass){
        lowpass.type='lowpass';
        lowpass.frequency.value=Math.min(context.sampleRate*.49,channel.sampleLowpass.frequency);
        lowpass.Q.value=20*Math.log10(channel.sampleLowpass.q);
        source.connect(lowpass).connect(gain);
      }else source.connect(gain);
      source.start(when,offset);source.stop(when+life);
      let stopTime=when+life;
      control={sources:[source],stopAt:time=>{if(time<stopTime){stopTime=time;try{source.stop(time);}catch{}}},stop:()=>{try{source.stop();}catch{}},update:()=>{}};
      const remove=bus.cutGroups?.add(control,settings,when,when+life);
      source.addEventListener('ended',()=>{remove?.();source.disconnect();lowpass?.disconnect();ended();},{once:true});
    }else{
      const spec=channel.instrument,release=mobileReleaseAt(channel,timelines,event.tick+event.duration);
      const instrument=release===undefined?spec:{...spec,params:{...spec.params,release}};
      control=createSynthVoice(context,instrument,event,when,duration,gain,{
      mobilePitch:bus.mobilePitch,mobileCutoff:bus.mobileCutoff,
      noteStartSeconds:clock?clock.between(0,event.tick):ticksToSeconds(event.tick||0,project),
      elapsed:offsetSeconds,onEnded:ended,pitchSource,cutoffSource:bus.flexCutoff,routedHighpass:!!bus.flexMaster?.zoneDepth,pitchCents:channel.pitchCents||0,bpm:project.bpm});
    }
    if(pitchSource){const stop=control.stop;control.sources.push(pitchSource);control.stop=()=>{stop();try{pitchSource.stop();}catch{}};}
    if(track){entry={channel:channel.id,when,engine:normalizeInstrument(channel.instrument).engine,control};this.voices.add(entry);for(const s of control.sources)this.nodes.add(s);}
    if(event.live&&control&&!control.release){
      // Early key-up releases the held voice, preserving instrument/FX tails.
      const settings=channel.kind==='sample'?sampleSettings(channel):null,spec=channel.kind==='synth'?normalizeInstrument(channel.instrument):null;
      const release=settings?.envelope.enabled?settings.envelope.release:spec?instrumentTailSeconds(spec):.025;
      control.release=(at=context.currentTime)=>{
        if(settings&&channel.oneShot!==false&&!settings.envelope.enabled&&!settings.loop)return;
        const param=gain.gain,end=at+clamp(release,.008,60);
        if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(at);else{const value=param.value;param.cancelScheduledValues(at);param.setValueAtTime(value,at);}
        param.linearRampToValueAtTime(0,end);control.stopAt?.(end+.005);
      };
    }
    return control;
  }
  fingerprint(project,mode,patternId){
    const mixer=project.mixer?.inserts?.map(i=>[i.id,i.solo,i.effectsEnabled,i.effects?.map(e=>e.type==='sidechainCompressor'?[e.type,e.slot,e.enabled,e.wet,e.lookahead,e.detectorMode,e.sidechainFrom]:NIGHT_FX_TYPES.has(e.type)?nightFxStructure(e):e),i.routes?.map(r=>typeof r==='number'?r:[r.to,r.kind,r.feedback,r.feedbackDelayMs])]);
    return JSON.stringify([project.bpm,project.ppq,mode,patternId,project.patterns,project.clips,mixer,project.mixer?.pdc,project.automation,
      project.channels.map(c=>[c.id,c.kind,c.sampleData||c.sample?.url,c.sampleMap,c.waveTraveller,c.rootKey,c.oneShot,c.pitchCents,c.sampleSettings,c.sampler,c.polyphony,c.portamentoTicks,c.mixerInsert,c.instrument?.engine,c.instrument?.preset,c.instrument?.flexPatch?.limiter,c.instrument?.harmorPatch,c.instrument?.keplerPatch?.arpeggiator,c.midiOut,c.midiOut?c.muted:undefined])]);
  }
  syncProject(project,mode,patternId){
    if(!this.playing)return false;
    const signature=this.fingerprint(project,mode,patternId),changed=signature!==this.signature;
    this.channelsById=new Map(project.channels.map(channel=>[channel.id,channel]));
    if(changed){
      const tick=this.tick();for(const v of this.voices)v.control.stop();this.voices.clear();this.nodes.clear();
      this.disconnectBuses();this.buses=this.buildBuses(this.context,project,this.master);
      this.project=project;this.clockBpm=project.bpm;this.clockPpq=project.ppq;this.plan=planProject(project,mode,patternId);this.index=0;this.fromTick=Math.min(tick,this.plan.end);
      this.timelines=compileAutomation(automationSegments(project,mode,patternId));this.clock=tempoClock(project,this.timelines);
      this.startTime=this.context.currentTime+.015;this.signature=signature;this.diagnostics.reschedules++;
      this.scheduleProjectAutomation();
      this.buses.mixerGraph?.scheduleTransport?.(this.clock,this.startTime,this.fromTick,this.plan.end,project.ppq,this.plan.midiHarmony);
      this.pump?.();
    }else this.project=project;
    this.updateMix(project);for(const c of project.channels)if(c.kind==='synth')this.updateInstrument(c);
    return changed;
  }
  async play(project,mode,patternId,fromTick=0){
    this.stop();const generation=++this.generation,ctx=await this.ready(),failures=await this.loadSamples(project,ctx,()=>generation===this.generation);
    if(generation!==this.generation)return {failures,cancelled:true};
    this.diagnostics.sampleFailureCount=failures.length;this.diagnostics.sampleFailures=failures.slice(0,32);
    this.channelsById=new Map(project.channels.map(channel=>[channel.id,channel]));
    this.project=project;this.clockBpm=project.bpm;this.clockPpq=project.ppq;this.mode=mode;this.patternId=patternId;this.plan=planProject(project,mode,patternId);this.index=0;
    this.signature=this.fingerprint(project,mode,patternId);this.buses=this.buildBuses(ctx,project,this.master);this.updateMix(project);
    this.fromTick=fromTick>=this.plan.end?0:Math.max(0,fromTick);this.startTime=ctx.currentTime+.07;this.playing=true;
    this.playWallTime=performance.now();this.playAudioTime=ctx.currentTime;
    this.timelines=compileAutomation(automationSegments(project,mode,patternId));this.clock=tempoClock(project,this.timelines);
    this.scheduleProjectAutomation();
    this.buses.mixerGraph?.scheduleTransport?.(this.clock,this.startTime,this.fromTick,this.plan.end,project.ppq,this.plan.midiHarmony);
    this.diagnostics.scheduled=0;this.diagnostics.late=0;this.diagnostics.lastError=null;this.nextDspCheck=0;
    this.pump=()=>{
      if(!this.playing)return;const project=this.project;
      if(ctx.currentTime>=this.nextDspCheck){
        this.nextDspCheck=ctx.currentTime+.5;const error=this.processingError();
        if(error){this.diagnostics.lastError=error;this.stop();this.onError?.(new Error(error));return;}
      }
      if(project.loop&&this.tick()>=this.plan.end){
        this.startTime+=this.clock.between(this.fromTick,this.plan.end);this.fromTick=0;this.index=0;
        this.scheduleProjectAutomation();
        this.buses.mixerGraph?.scheduleTransport?.(this.clock,this.startTime,0,this.plan.end,project.ppq,this.plan.midiHarmony);
      }
      const until=ctx.currentTime+.1;
      while(this.index<this.plan.events.length){
        const event=this.plan.events[this.index],c=this.channelsById.get(event.channel),start=Math.max(event.tick,this.fromTick);
        if(!c||c.midiOut){this.index++;continue;}
        let end=event.tick+event.duration;
        if(c.kind==='sample'&&c.oneShot!==false&&event.type!=='audio'){
          const selected=sampleChannelAt(c,event.key,event.velocity)||c,s=sampleSettings(selected),buffer=this.buffer(c,event.key,event.velocity);
          if(buffer&&!s.envelope.enabled&&!s.loop){
            const cents=clamp(((event.finePitch??120)-120)*10+(Number(selected.pitchCents)||0),-10800,10800),rate=2**((event.key-(selected.rootKey??60)+cents/100)/12);
            const natural=((s.trimEnd>0?Math.min(s.trimEnd,buffer.duration):buffer.duration)-s.trimStart)/rate-ticksToSeconds(event.offsetTicks||0,project);
            end=Math.max(end,event.tick+natural*project.bpm/60*project.ppq);
          }
        }
        if(end<=this.fromTick){this.index++;continue;}
        const when=this.startTime+this.clock.between(this.fromTick,start);if(when>until)break;
        if(when<ctx.currentTime-.01)this.diagnostics.late++;
        this.voice(ctx,c,event,Math.max(ctx.currentTime+.002,when),this.clock.between(start,end),this.buses.get(c.id),project,this.clock.between(event.tick,start),true,this.clock,this.timelines);
        this.diagnostics.scheduled++;this.index++;
      }
      const tail=this.buses.mixerGraph;
      if(!project.loop&&ctx.currentTime>=this.startTime+this.clock.between(this.fromTick,this.plan.end)+(tail?.latencySamples||0)/ctx.sampleRate+(tail?.tailSeconds||0)+.02&&this.nodes.size===0){this.stop();this.onEnded?.();}
    };
    this.pump();this.timer=setInterval(this.pump,20);return {failures};
  }
  scheduleProjectAutomation(){
    const useCurves=this.automationUseCurves!==false&&typeof this.master?.gain?.cancelAndHoldAtTime==='function';
    this.automationOwned=scheduleAutomation(this.buses.bindings||[],this.timelines,this.clock,this.startTime,this.fromTick,this.plan.end,{useCurves});
    this.diagnostics.automationMode=useCurves?'curves':'ramps';
  }
  processingError(){
    for(const chain of this.buses.mixerGraph?.chains||[]){const error=chain.processorErrors?.[0];
      if(error)return `Аудиопроцессор Insert ${chain.insertId??'?'}: ${error.type||'DSP'} · ${error.message||String(error)}`;}
    for(const [id,bus] of this.buses){const error=bus.flexMaster?.errors?.[0]||bus.harmorFx?.processorErrors[0]?.message||bus.scratchErrors?.[0];if(error)return `Аудиопроцессор канала ${id}: ${error}`;}
    return null;
  }
  getDiagnostics(){
    const ctx=this.context,graph=this.buses.mixerGraph;
    const wall=this.playing&&Number.isFinite(this.playWallTime)?(performance.now()-this.playWallTime)/1000:null;
    const audio=wall!==null?(ctx?.currentTime??0)-this.playAudioTime:null;
    const peak=analyser=>{
      if(!analyser)return null;
      if(analyser.vitalData?.length!==analyser.fftSize)analyser.vitalData=new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(analyser.vitalData);let result=0;
      for(const value of analyser.vitalData)result=Math.max(result,Math.abs(value));return result;
    };
    return {playing:this.playing,state:ctx?.state??'not-created',sampleRate:ctx?.sampleRate??null,contextTime:ctx?.currentTime??null,
      renderQuantumSize:ctx?.renderQuantumSize??null,cachedSamples:this.cache.size,
      baseLatency:ctx?.baseLatency??null,outputLatency:ctx?.outputLatency??null,
      startLeadSeconds:this.playing?Math.max(0,(this.startTime||0)-(ctx?.currentTime||0)):null,
      graphLatencySeconds:ctx?(graph?.latencySamples||0)/ctx.sampleRate:null,
      masterGain:this.master?.gain?.value??null,masterPeak:this.level(),limiter:this.limiterEnabled??false,
      wallSeconds:wall,audioSeconds:audio,audioClockRatio:wall>0?audio/wall:null,
      tick:this.tick(),voices:this.voices.size,retiringGraphs:this.retiringBuses.size,diagnostics:{...this.diagnostics},
      error:this.processingError()||this.diagnostics.lastError||null,inserts:[...(graph?.inserts||[])].map(([id,n])=>({id,gain:n.gain?.gain?.value,gate:n.gate?.gain?.value,peak:peak(n.analyser),
        pan:n.pan?.pan?.value,controllerVolume:!!n.controllerVolume})),
      channels:[...this.buses].map(([id,b])=>({id,gain:b.gain?.gain?.value,input:b.input?.gain?.value}))};
  }
  async captureDiagnostics({durationMs=4000,intervalMs=100}={},
    {now=()=>performance.now(),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
    durationMs=Number.isFinite(durationMs)?clamp(durationMs,1000,10000):4000;
    intervalMs=Number.isFinite(intervalMs)?clamp(intervalMs,50,1000):100;
    const context=this.context,generation=this.generation,project=this.project,start=now();
    const first=this.getDiagnostics(),samples=[{elapsedMs:0,...first}];let interrupted=false;
    for(let count=0;first.playing&&now()-start<durationMs&&count<Math.ceil(durationMs/intervalMs)+2;count++){
      await wait(Math.min(intervalMs,durationMs-(now()-start)));
      samples.push({elapsedMs:now()-start,...this.getDiagnostics()});
      if(this.context!==context||this.generation!==generation||this.project!==project||!this.playing){interrupted=true;break;}
    }
    const last=samples.at(-1),elapsedMs=last.elapsedMs;
    const audioSeconds=context===this.context&&Number.isFinite(first.contextTime)&&Number.isFinite(last.contextTime)?last.contextTime-first.contextTime:null;
    const error=samples.find(sample=>sample.error)?.error||null;
    const maxMasterPeak=Math.max(...samples.map(sample=>sample.masterPeak||0));
    const insertPeaks=new Map();for(const sample of samples)for(const insert of sample.inserts)
      if(Number.isFinite(insert.peak))insertPeaks.set(insert.id,Math.max(insertPeaks.get(insert.id)||0,insert.peak));
    const status=error?'processor-error':!first.playing?'not-playing':interrupted?'interrupted':elapsedMs<1000?'too-short':
      audioSeconds===0?'clock-not-advancing':maxMasterPeak>1e-6?'signal-present':'master-silent';
    return {durationRequestedMs:durationMs,elapsedMs,interrupted,status,audioSeconds,
      audioClockRatio:elapsedMs>0&&audioSeconds!==null?audioSeconds/(elapsedMs/1000):null,
      maxMasterPeak,error,insertPeaks:[...insertPeaks].map(([id,peak])=>({id,peak})),samples};
  }
  seek(tick){
    if(!this.playing||!Number.isFinite(tick))return false;
    for(const voice of this.voices)voice.control.stop();this.voices.clear();this.nodes.clear();
    this.fromTick=clamp(tick,0,Math.max(0,this.plan.end-.0001));this.index=0;this.startTime=this.context.currentTime+.02;
    this.buses.mixerGraph?.resetState?.();
    try{this.scheduleProjectAutomation();}
    catch(error){
      if(!/curve.*(event|overlap)|setValueCurveAtTime/i.test(String(error?.message||error)))throw error;
      // Recover a retained legacy curve once; ordinary seeks keep their graph.
      this.automationUseCurves=false;this.disconnectBuses();this.buses=this.buildBuses(this.context,this.project,this.master);
      this.scheduleProjectAutomation();this.updateMix(this.project);this.diagnostics.seekRebuilds++;
    }
    this.buses.mixerGraph?.scheduleTransport?.(this.clock,this.startTime,this.fromTick,this.plan.end,this.project.ppq,this.plan.midiHarmony);
    this.pump?.();return true;
  }
  tick(){if(!this.playing||!this.context)return this.fromTick||0;return this.clock?this.clock.tickAt(this.clock.secondsAt(this.fromTick)+Math.max(0,this.context.currentTime-this.startTime)):this.fromTick+Math.max(0,this.context.currentTime-this.startTime)*this.clockBpm/60*this.clockPpq;}
  stop({allowTail=false,tailLimitSeconds=null}={}){
    // A second Stop (or play/import's ordinary Stop) also cancels the old tail.
    for(const state of this.retiringBuses)this.finishTail(state);
    const wasPlaying=this.playing;
    this.generation++;this.stopPreview();this.playing=false;clearInterval(this.timer);
    this.automationOwned=new Set();
    const voices=[...this.voices];this.voices.clear();this.nodes.clear();
    if(allowTail&&wasPlaying&&this.context&&this.buses.size){
      const buses=this.buses;this.buses=new Map();this.retireBuses(buses,voices,tailLimitSeconds);
    }else{for(const voice of voices){try{voice.control.stop();}catch{}}this.disconnectBuses();}
  }
  retireBuses(buses,voices,tailLimitSeconds=null){
    const context=this.context,now=context.currentTime,fade=.01,graph=buses.mixerGraph;
    const limited=Number.isFinite(tailLimitSeconds)&&tailLimitSeconds>0;
    // Freeze automation where playback stopped, including in browsers without cancelAndHold.
    for(const {param} of buses.bindings||[])if(param)holdParameter(param,now);
    for(const chain of graph?.chains||[])for(const transport of chain.transports||[])
      for(const name of ['beat','bpm']){const param=transport.parameters.get(name);if(param)holdParameter(param,now);}
    for(const chain of graph?.chains||[])for(const {params} of chain.midiReceivers||[])
      for(const param of params)holdParameter(param,now);
    let channelTail=0;
    for(const bus of buses.values()){
      bus.flexMaster?.hold(now);channelTail=Math.max(channelTail,bus.flexMaster?.tailSeconds||0,bus.harmorFx?.tailSeconds||0);
      for(const processor of bus.harmorFx?.transports||[]){
        const bpm=processor.parameters.get('bpm');if(bpm.cancelAndHoldAtTime)bpm.cancelAndHoldAtTime(now);else bpm.cancelScheduledValues(now);
      }
      if(bus.input){holdParameter(bus.input.gain,now);if(!limited)bus.input.gain.linearRampToValueAtTime(0,now+fade);}
      if(bus.verbWet?.gain.value>0)channelTail=Math.max(channelTail,1.3);
      if(bus.wet?.gain.value>0){
        const feedback=clamp(Number(bus.feedback?.gain.value)||0,0,.7),time=clamp(Number(bus.delay?.delayTime.value)||.25,.03,1.5);
        channelTail=Math.max(channelTail,time*(feedback>0?Math.ceil(Math.log(.001)/Math.log(feedback)):1));
      }
    }
    const naturalSeconds=Math.min(60,Math.max(.04,Math.max(0,Number(graph?.tailSeconds)||0)+channelTail+Math.max(0,Number(graph?.latencySamples)||0)/context.sampleRate+fade));
    const seconds=limited?clamp(tailLimitSeconds,.04,3):naturalSeconds;
    const state={buses,voices,stopped:false,closed:false};this.retiringBuses.add(state);
    if(buses.outputNode){const gain=buses.outputNode.gain;if(limited)gain.setValueCurveAtTime(pauseFade,now,seconds);else{gain.setValueAtTime(1,now);gain.setValueAtTime(1,now+seconds-.025);gain.linearRampToValueAtTime(0,now+seconds);}}
    for(const voice of voices){try{if(limited&&voice.when>now)voice.control.stop();else voice.control.stopAt?.(now+(limited?seconds:fade));}catch{}}
    if(!limited)state.sourceTimer=setTimeout(()=>this.stopTailVoices(state),fade*1000+2);
    let retries=0;
    const finish=()=>{
      // Preserve the full audio-time fade under load, with a bounded stalled-clock wait.
      if(limited&&!state.closed&&context.state==='running'&&context.currentTime+1/context.sampleRate<now+seconds&&retries++<Math.ceil(seconds*100)){state.timer=setTimeout(finish,10);return;}
      this.finishTail(state);
    };
    state.timer=setTimeout(finish,(seconds+.005)*1000);
    this.diagnostics.stopTailSeconds=seconds;
  }
  stopTailVoices(state){
    if(state.stopped)return;state.stopped=true;
    for(const voice of state.voices){try{voice.control.stop();}catch{}}
    state.voices.length=0;
  }
  finishTail(state){
    if(state.closed)return;state.closed=true;clearTimeout(state.sourceTimer);clearTimeout(state.timer);
    this.stopTailVoices(state);this.disconnectBuses(state.buses);this.retiringBuses.delete(state);
  }
  stopPreview(){
    this.previewGeneration++;
    const state=this.previewState;this.previewState=null;if(!state)return;
    clearTimeout(state.timer);
    const now=state.context.currentTime;
    state.output.gain.cancelScheduledValues(now);state.output.gain.setValueAtTime(state.output.gain.value,now);state.output.gain.linearRampToValueAtTime(0,now+.008);
    // Preview owns its sources and graph; it must never stop song voices.
    setTimeout(()=>{state.control?.stop();this.disconnectBuses(state.buses);state.output.disconnect();},12);
  }
  async preview(project,channel,key=60,note={}){
    this.stopPreview();const generation=this.previewGeneration;
    if(channel.kind==='unsupported')throw new Error('Назначьте этому каналу инструмент Meat Loops. Нативный FL-плагин не загружен.');
    const ctx=await this.ready();if(generation!==this.previewGeneration)return;
    const failures=await this.loadSamples({channels:[channel]},ctx,()=>generation===this.previewGeneration);if(generation!==this.previewGeneration)return;
    if(failures.length)throw new Error(failures.join('; '));
    this.setLimiter(project.masterLimiter);const output=ctx.createGain();output.connect(this.master);
    const previewBuses=this.buildBuses(ctx,{...project,channels:[{...channel,muted:false,solo:false}]},output),bus=previewBuses.get(channel.id);
    const selected=channel.kind==='sample'?sampleChannelAt(channel,key,note.velocity??95):channel;
    const duration=channel.kind==='sample'?(this.buffer(channel,key,note.velocity??95)?.duration||.3)/2**((key-(selected?.rootKey??60))/12):.65;
    const control=this.voice(ctx,channel,{type:'note',key,velocity:note.velocity??95,pan:note.pan??0,tick:0,clipEnd:project.ppq*32,finePitch:note.finePitch??120},ctx.currentTime+.005,duration,bus,project);
    const state={context:ctx,output,buses:previewBuses,control};this.previewState=state;
    const spec=normalizeInstrument(channel.instrument),tail=spec.engine==='flex'?flexTailSeconds(spec.flexPatch,spec.params)+(previewBuses.get(channel.id)?.flexMaster?.tailSeconds||0):instrumentTailSeconds(spec);
    state.timer=setTimeout(()=>{if(this.previewState===state)this.stopPreview();},(duration+tail+(bus?.harmorFx?.tailSeconds??0)+1.5)*1000);
  }
  level(){if(!this.analyser)return 0;const size=this.analyser.fftSize;
    if(this.meterData?.length!==size)this.meterData=new Float32Array(size);
    const p=this.meterData;this.analyser.getFloatTimeDomainData(p);let peak=0;
    for(let i=0;i<p.length;i++)peak=Math.max(peak,Math.abs(p[i]));return this.diagnostics.peak=peak;}
  async render(project,mode,patternId,options={}){
    const renderRate=offlineSampleRate(options?.sampleRate);
    if(options.tail!==undefined&&!['leave','cut'].includes(options.tail))throw new RangeError('Unsupported export tail mode');
    const renderer=new AudioEngine();
    return renderer.renderPrepared(project,mode,patternId,{...options,sampleRate:renderRate});
  }
  async renderToSink(project,mode,patternId,options,sink){
    const sampleRate=offlineSampleRate(options?.sampleRate);
    if(options?.tail!==undefined&&!['leave','cut'].includes(options.tail))throw new RangeError('Unsupported export tail mode');
    const renderer=new AudioEngine();
    try{return await renderer.renderPrepared(project,mode,patternId,{...options,sampleRate,sink});}
    catch(error){await sink.abort().catch(()=>{});throw error;}
  }
  async renderPrepared(project,mode,patternId,options){
    const renderRate=options.sampleRate;
    this.context=new OfflineAudioContext(2,1,renderRate);
    const failures=await this.loadSamples(project,this.context);if(failures.length)throw new Error('Не удалось прочитать сэмплы: '+failures.join('; '));
    const plan=planProject(project,mode,patternId),timelines=compileAutomation(automationSegments(project,mode,patternId)),clock=tempoClock(project,timelines);let seconds=clock.secondsAt(plan.end)+.4;
    const channelMap=new Map(project.channels.map(c=>[c.id,c]));
    for(const event of plan.events){
      const c=channelMap.get(event.channel);if(!c||c.midiOut)continue;
      let life=clock.between(event.tick,event.tick+event.duration);
      if(c.kind==='synth'){const spec=normalizeInstrument(c.instrument);life+=spec.engine==='flex'?flexTailSeconds(spec.flexPatch,spec.params):(mobileReleaseAt(c,timelines,event.tick+event.duration)??instrumentTailSeconds(spec));}
      if(c.kind==='sample'&&c.waveTraveller&&event.type!=='audio'){
        const buffer=this.buffer(c),patch=c.waveTraveller.patches[event.key];
        life=buffer&&patch?Math.min(life+patch.releaseMs/1000,scratchDuration(patch,buffer.length,buffer.sampleRate,clock.bpmAt(event.tick))+256/renderRate):0;
      }else if(c.kind==='sample'){
        const selected=sampleChannelAt(c,event.key,event.velocity)||c,s=sampleSettings(selected),buffer=this.buffer(c,event.key,event.velocity),rate=event.type==='audio'?1:2**((event.key-(selected.rootKey??60)+(((event.finePitch??120)-120)*10+(Number(selected.pitchCents)||0))/100)/12);
        const {start:sourceStart,end}=sampleWindow(buffer||{duration:0},s,event);
        const origin=event.expressionOrigin??event.tick,points=expressionForTempo(event,clock)?.map(p=>({time:clock.between(event.tick-(event.offsetTicks||0),event.tick-(event.offsetTicks||0)+p.tick-origin),pitch:p.pitch}));
        const motion=pitchMotion(points,event.key+((event.finePitch??120)-120)/10,selected.rootKey??60,clamp(Number(selected.pitchCents)||0,-9600,9600),clock.between(event.tick-(event.offsetTicks||0),event.tick),Math.max(0,end-sourceStart),life);
        const natural=event.type==='audio'?audioMotion(event,0,Math.max(0,end-sourceStart),project,clock).remainingSeconds:motion.remainingSeconds;
        life=c.oneShot!==false&&!s.envelope.enabled&&!s.loop&&event.type!=='audio'?natural:Math.min(s.loop?Infinity:natural,life+(s.envelope.enabled&&event.type!=='audio'?s.envelope.release:0));
      }
      seconds=Math.max(seconds,clock.secondsAt(event.tick)+life+.1);
    }
    if(options.tail==='cut')seconds=clock.secondsAt(plan.end);
    const layout=describeMixer(project.mixer,renderRate,{targets:automationTargets(project)});
    const stem=options.stem,comp=layout.compensation;
    const mixerDelay=stem?.kind==='channel'?0:stem?.kind==='insert'?(comp.enabled?comp.output.get(stem.id):0):comp.latencySamples;
    if(!Number.isInteger(mixerDelay))throw new Error('WAV · Insert');
    const latencySamples=mixerDelay+sourceLatencyPlan(project,renderRate).latencySamples;
    if(options.tail!=='cut'){
      const minBpm=Math.min(project.bpm,...clock.changes.map(t=>clock.bpmAt(t)));
      const instrumentTail=Math.max(0,...project.channels.filter(c=>c.kind==='synth').map(c=>{
        const spec=c.instrument;
        if(spec?.engine==='flex')return flexMasterSettings(spec.flexPatch,minBpm).tailSeconds;
        return spec?.engine==='harmor'?effectChainTail(harmorEffects(spec.harmorPatch,minBpm)):0;
      }));
      seconds+=layout.tailSeconds+instrumentTail;
    }
    const outputFrames=Math.max(1,Math.ceil(seconds*renderRate)),renderFrames=outputFrames+latencySamples;
    if(!Number.isSafeInteger(renderFrames)||renderFrames>0xffffffff)throw new Error('Длина рендера превышает технический предел Web Audio.');
    const streamed=!!options.sink&&typeof OfflineAudioContext.prototype.suspend==='function'&&typeof AudioWorkletNode==='function';
    await options.sink?.begin({frames:outputFrames,sampleRate:renderRate,channels:2});
    // The export uses the project's Master insert. Monitor gain belongs to live playback.
    const context=new OfflineAudioContext(streamed?1:2,renderFrames,renderRate),master=context.createGain();

    await prepareDsp(context);
    const capture=streamed?await createOfflineCapture(context,options.sink,{frames:outputFrames,skipFrames:latencySamples}):null,destination=capture?.input||context.destination;
    let buses;try{
    if(!stem&&project.masterLimiter){const compressor=context.createDynamicsCompressor();compressor.threshold.value=-6;compressor.knee.value=10;compressor.ratio.value=8;compressor.attack.value=.003;master.connect(compressor).connect(destination);}else if(!stem)master.connect(destination);
    buses=this.buildBuses(context,project,master);
    // Keep the entire performance and clock alive. Tap the selected output
    // before Master so group processing and sidechain keys remain connected.
    if(stem?.kind==='insert'){
      const tap=buses.mixerGraph.inserts.get(stem.id);
      if(!tap||!stem.id)throw new Error('WAV · Insert');
      tap.output.connect(destination);
    }else if(stem?.kind==='channel'){
      const tap=buses.get(stem.id);
      if(!tap)throw new Error('WAV · Channel');
      tap.pan.connect(destination);tap.wet.connect(destination);tap.verbWet?.connect(destination);
    }else if(stem)throw new Error('WAV · Stem');
    scheduleAutomation(buses.bindings||[],timelines,clock,0,0,plan.end);
    buses.mixerGraph?.scheduleTransport?.(clock,0,0,plan.end,project.ppq,plan.midiHarmony);
    const timed=[];
    for(const event of plan.events)if(!channelMap.get(event.channel)?.midiOut)timed.push({event,time:clock.secondsAt(event.tick)});
    const rendered=await renderOfflineEvents(context,timed,({event,time})=>this.voice(context,channelMap.get(event.channel),event,time,clock.between(event.tick,event.tick+event.duration),buses.get(event.channel),project,0,false,clock,timelines),{...options,onBoundary:capture?()=>capture.checkpoint():options.onBoundary});
      const errors=[...buses.values()].flatMap(b=>[...(b.flexMaster?.errors||[]),...(b.harmorFx?.processorErrors.map(e=>e.message)||[]),...(b.scratchErrors||[])]);if(errors.length)throw new Error('Instrument DSP: '+errors.join('; '));
      if(options.sink){
        if(capture)await capture.finish();
        else for(let at=latencySamples;at<rendered.length;at+=16384){const end=Math.min(rendered.length,at+16384);await options.sink.append([rendered.getChannelData(0).subarray(at,end),rendered.getChannelData(1).subarray(at,end)]);}
        const result=await options.sink.finish();return {...result,renderStrategy:streamed?'continuous-mono-tap':'continuous-stereo-buffer',internalBufferBytes:renderFrames*(streamed?1:2)*4};
      }
      if(!latencySamples)return rendered;
      const trimmed=this.context.createBuffer(2,rendered.length-latencySamples,rendered.sampleRate);
      for(let c=0;c<2;c++)trimmed.copyToChannel(rendered.getChannelData(c).subarray(latencySamples),c);return trimmed;
    }finally{if(buses)this.disconnectBuses(buses);capture?.disconnect();if(context.state==='suspended')context.resume().catch(()=>{});}
  }
}

// Chromium processes future oscillator/filter graphs even before their notes
// start. Bound the live export graph while preserving exact absolute timing.
// Firefox lacks offline suspend and retains the single-pass path.
export async function renderOfflineEvents(context,events,schedule,{chunkSeconds=4,onBoundary}={}){
  const duration=context.length/context.sampleRate;
  if(typeof context.suspend!=='function'||!Number.isFinite(duration)||chunkSeconds<=0){for(const event of events)schedule(event);return context.startRendering();}
  const step=Math.max(.05,Math.min(30,Number(chunkSeconds)||4));let index=0,boundary=Math.min(step,duration);
  // suspend() is quantized to render quanta. Schedule through the quantum
  // containing the boundary before pausing, so notes on it cannot start late.
  const fill=()=>{const until=Math.min(duration,boundary+128/context.sampleRate);while(index<events.length&&events[index].time<until)schedule(events[index++]);};fill();
  if(boundary>=duration||index===events.length&&!onBoundary)return context.startRendering();
  let paused=context.suspend(boundary);const done=context.startRendering();let renderError;done.catch(error=>{renderError=error;});
  while(boundary<duration){
    await Promise.race([paused,done.then(()=>{throw new Error('Offline render ended before its scheduled pause.');})]);
    if(renderError)throw renderError;await onBoundary?.(context.currentTime);
    boundary=Math.min(duration,boundary+step);fill();
    const again=boundary<duration&&(index<events.length||!!onBoundary);
    if(again)paused=context.suspend(boundary);await context.resume();if(!again)break;
  }
  return done;
}

function holdParameter(param,now){
  try{if(typeof param.cancelAndHoldAtTime==='function'){param.cancelAndHoldAtTime(now);return;}}catch{}
  const value=param.value;param.cancelScheduledValues(0);param.setValueAtTime(value,now);
}

// Explicit host export rate; browser exports retain their original 44.1 kHz default.
export function offlineSampleRate(value){
  if(value===undefined||value===null)return 44100;
  if(!Number.isInteger(value)||value<8000||value>192000)throw new RangeError('Offline sample rate must be an integer from 8000 to 192000 Hz.');
  return value;
}
