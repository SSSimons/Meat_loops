import {createEffectChain,normalizeMasterEffects,effectChainLatency,effectLatencySamples,effectChainTail} from './master-effects.js';
import {mixerRouting,compensationPlan,sendLevel} from './mixer-routing.js';
import {hasDsp} from './dsp-context.js';
import {createInsertEQChain} from './insert-eq.js';
import {targetKey,normalizedFromGain,gainFromNormalized} from './automation.js';
import {maximusMemoryBytes} from './maximus-dsp.js';

export function describeMixer(mixer,rate,options={}){
  const seen=new Set(),specs=(Array.isArray(mixer?.inserts)?mixer.inserts:[]).slice(0,501).filter(s=>s&&Number.isInteger(s.id)&&s.id>=0&&s.id<=500&&!seen.has(s.id)&&seen.add(s.id));
  if(!specs.some(s=>s.id===0))specs.unshift({id:0});
  const routing=mixerRouting(specs),latencies=new Map(specs.map(s=>[s.id,effectChainLatency(s.effectsEnabled===false?[]:s.effects,rate,s.id,options.targets)]));
  const compensation=compensationPlan(specs,routing,latencies,{enabled:mixer?.pdc!==false,maxSamples:rate*2});
  let delaySamples=specs.reduce((sum,s)=>sum+compensation.localDelay(s.id)+2*latencies.get(s.id),0),feedbackCount=0;
  for(const edge of routing.edges){if(edge.kind==='audio')delaySamples+=edge.feedback?Math.max(128,Math.ceil(edge.feedbackDelayMs*rate/1000)):compensation.sendDelay(edge);if(edge.feedback)feedbackCount++;}
  for(const spec of specs){let prefix=0;
    for(const [i,e] of normalizeMasterEffects(spec.effectsEnabled===false?[]:spec.effects).entries()){
      const automated=['wet','enabled'].some(parameter=>options.targets?.has(targetKey({scope:'effect',id:spec.id,slot:e.slot??i,parameter})));
      if((!e.enabled||e.wet===0)&&!automated)continue;
      if(e.type==='sidechainCompressor'&&e.sidechainFrom!=null){const edge=routing.edges.find(r=>r.from===e.sidechainFrom&&r.to===spec.id);
        if(edge)delaySamples+=(edge.feedback?Math.max(128,Math.ceil(edge.feedbackDelayMs*rate/1000)):compensation.sendDelay(edge))+prefix;
      }prefix+=effectLatencySamples(e,rate);
    }
  }
  if(routing.edges.length>4096||feedbackCount>128||delaySamples*8>64*1024*1024)throw new Error('Маршруты/задержки микшера превышают бюджет браузера.');
  // Include the entire return path, not only the explicit delayed edge.
  // Output-arrival is exact for a compensated DAG; without PDC the sum of
  // declared latencies is a conservative upper bound for a simple return path.
  const totalLatency=[...latencies.values()].reduce((a,b)=>a+b,0);
  const feedbackTail=Math.min(8,Math.max(0,...routing.edges.filter(e=>e.feedback&&e.kind==='audio').map(e=>{
    const path=compensation.enabled?Math.max(0,compensation.output.get(e.from)-compensation.arrival.get(e.to)):totalLatency;
    return (e.feedbackDelayMs/1000+(128+path)/rate)*Math.max(1,Math.log(.001)/Math.log(Math.max(.001,e.amount)));
  })));
  const tails=new Map();
  for(const id of compensation.order){const spec=specs.find(s=>s.id===id),incoming=routing.edges.filter(e=>e.to===id&&!e.feedback&&e.kind==='audio');
    const effects=spec.effectsEnabled===false?[]:spec.effects?.map(e=>['delay3','delayBank'].includes(e?.type)&&Number.isFinite(options.bpm)?{...e,bpm:options.bpm}:e);
    tails.set(id,Math.max(0,...incoming.map(e=>tails.get(e.from)||0))+effectChainTail(effects,id,options.targets));}
  const tailSeconds=Math.min(60,(tails.get(0)||0)+feedbackTail);
  return {specs,routing,latencies,compensation,delaySamples,tailSeconds};
}

// Retain the full project/PDC plan, but allocate only potentially audible paths.
// Without an explicit source list external hosts retain the complete graph.
export function activeMixerInsertIds(specs,edges,sourceInserts){
  if(sourceInserts==null)return new Set(specs.map(s=>s.id));
  const active=new Set([0,...sourceInserts]);
  const controls=(effect,depth=0)=>{
    if(Number.isInteger(effect?.sidechainFrom))active.add(effect.sidechainFrom);
    for(const link of effect?.controllerLinks||[])if(link.target?.scope==='insert')active.add(link.target.id);
    if(depth<3)for(const node of effect?.graph?.nodes||[])controls(node.effect,depth+1);
  };
  for(const spec of specs)if(spec.effects?.length){active.add(spec.id);for(const effect of spec.effects)controls(effect);}
  for(const edge of edges)if(edge.kind==='sidechain')active.add(edge.from);
  let changed=true;
  while(changed){changed=false;for(const edge of edges)if(active.has(edge.from)&&!active.has(edge.to)){active.add(edge.to);changed=true;}}
  return active;
}

export function buildMixerGraph(context,mixer,destination,options={}){
  const nodes=[],chains=[],inserts=new Map(),bindings=[],sends=new Map(),resets=[];
  // Build dynamic EQ and wet controls even when there are no automation clips.
  const targets=new Set(options.targets);
  for(const insert of mixer?.inserts||[])for(const effect of insert.effects||[]){
    if(effect.type==='peakController'&&Array.isArray(effect.controllerLinks))
      for(const link of effect.controllerLinks)if(link?.target?.scope==='effect')targets.add(targetKey(link.target));
  }
  options={...options,targets};
  const {specs,routing,compensation,tailSeconds}=describeMixer(mixer,context.sampleRate,options);
  const activeInserts=activeMixerInsertIds(specs,routing.edges,options.sourceInserts);
  let motionCount=0,dynamicsCount=0,reverbCount=0,maximusBytes=0;
  for(const s of specs)for(const [index,f] of (s.effects||[]).entries()){
    if(s.effectsEnabled===false)continue;
    if(f.type==='grossMotion')motionCount++;if(f.type==='sidechainCompressor')dynamicsCount++;if(f.type==='maximus')maximusBytes+=maximusMemoryBytes(f,context.sampleRate);
    const mixAutomated=['wet','enabled'].some(parameter=>options.targets?.has(targetKey({scope:'effect',id:s.id,slot:f.slot??index,parameter})));
    if(f.type==='reeverb2'&&(f.enabled!==false&&f.wet!==0||mixAutomated))reverbCount++;
  }
  const maxBufferSeconds=bounded(options.maxBufferSeconds,.1,48,8);
  if(motionCount*2*4*context.sampleRate*maxBufferSeconds>64*1024*1024||dynamicsCount>128||dynamicsCount*context.sampleRate*21+maximusBytes>64*1024*1024||reverbCount*context.sampleRate*16>64*1024*1024)throw new Error('Слишком много буферных/динамических FX для браузерного графа. Уменьшите число активных эффектов.');
  const nightMemoryBudget={used:dynamicsCount*context.sampleRate*21,limit:64*1024*1024};
  // The host's convolution partitions scale with sample rate. Bound the
  // whole mixer, including nested Patcher graphs, separately from worklets.
  const convolutionBudget={used:0,limit:Math.min(256,Math.max(64,128*context.sampleRate/48000))*1024*1024};
  if(routing.edges.some(e=>e.feedback)&&!hasDsp(context))throw new Error('Обратные связи требуют AudioWorklet через HTTPS или localhost.');
  const wireDelay=(from,to,frames)=>{
    if(!frames){from.connect(to);return;}
    const slot=nodes.length;let delay;
    const install=()=>{if(delay){from.disconnect(delay);delay.disconnect();}delay=context.createDelay((frames+1)/context.sampleRate);delay.delayTime.value=frames/context.sampleRate;nodes[slot]=delay;from.connect(delay).connect(to);};
    install();resets.push(install);
  };
  // Allocate all inputs first so sends may address a later insert.
  for(const spec of specs){
    if(!activeInserts.has(spec.id))continue;
    if(!Number.isInteger(spec.id)||spec.id<0||spec.id>500||inserts.has(spec.id))continue;
    const input=context.createGain(),localInput=context.createGain(),gain=context.createGain(),pan=context.createStereoPanner(),gate=context.createGain();nodes.push(input,localInput,gain,pan,gate);
    wireDelay(localInput,input,compensation.localDelay(spec.id));
    gain.gain.value=bounded(spec.volume,0,1.5,1);pan.pan.value=bounded(spec.pan,-1,1,0);
    gate.gain.value=spec.enabled===false||routing.audible&&!routing.audible.has(spec.id)&&spec.id!==0?0:1;
    const eq=createInsertEQChain(context,spec.eq,gain);
    const effects=normalizeMasterEffects(spec.effectsEnabled===false?[]:spec.effects||[]),chain=createEffectChain(context,effects,eq.input,{insert:spec.id,targets:options.targets,bpm:options.bpm,maxBufferSeconds,nightMemoryBudget,convolutionBudget});chains.push(chain);
    for(const binding of chain.bindings||[])binding.latencySeconds=((compensation.enabled?compensation.arrival.get(spec.id):0)+(binding.offsetSamples||0))/context.sampleRate;
    bindings.push(...(chain.bindings||[]));
    chain.insertId=spec.id;
    input.connect(chain.input);gain.connect(pan).connect(gate);
    let output=gate,analyser;
    if(options.meters&&context.createAnalyser){analyser=context.createAnalyser();analyser.fftSize=128;nodes.push(analyser);gate.connect(analyser);output=analyser;}
    inserts.set(spec.id,{input,localInput,gain,pan,gate,output,analyser,spec,effects,eq,chain});
    const latencySeconds=(compensation.enabled?compensation.output.get(spec.id):chain.latencySamples)/context.sampleRate;
    bindings.push({keys:[targetKey({scope:'insert',id:spec.id,parameter:'volume'})],defaults:[normalizedFromGain(gain.gain.value)],param:gain.gain,latencySeconds,convert:v=>gainFromNormalized(v[0])},
      {keys:[targetKey({scope:'insert',id:spec.id,parameter:'pan'})],defaults:[(pan.pan.value+1)/2],param:pan.pan,latencySeconds,convert:v=>Math.max(-1,Math.min(1,v[0]*2-1))});
  }
  // Legacy insert output already uses the fader law. Effect outputs are normalized.
  // AudioParams sum connected signals with their intrinsic value: zero the
  // intrinsic fader and remove its scheduler binding to avoid double gain.
  const controllerBindings=[];
  for(const chain of chains)for(const link of chain.controllerOutputs||[]){
    const target=inserts.get(link.target?.id);
    const key=targetKey(link.target);
    if(link.target.scope==='effect'){
      // Map the normalized control through the same law as automation clips.
      // A frequency link can also drive the corresponding biquad Q.
      const matches=bindings.filter(b=>b.keys[0]===key);
      if(!target||!matches.length)continue;
      for(const b of matches){
        const map=context.createWaveShaper(),values=b.defaults.slice();
        map.curve=Float32Array.from({length:4097},(_,i)=>{
          const x=Math.max(0,i/2048-1);
          values[0]=link.formula==='Input'?x:Math.max(0,1-x*(link.formula==='1-Input*1.6'?1.6:1));
          return b.convert(values);
        });
        nodes.push(map);
        b.param.value=0;
        link.node.connect(map,link.output);
        map.connect(b.param);
        bindings.splice(bindings.indexOf(b),1);
      }
    }else{
      if(!target||link.target.scope!=='insert'||link.target.parameter!=='volume')throw new Error('Unknown controller target');
      if(target.controllerVolume)throw new Error('Multiple controllers target one mixer volume');
      target.controllerVolume=true;target.gain.gain.value=0;link.node.connect(target.gain.gain,link.output);
      for(let i=bindings.length-1;i>=0;i--)if(bindings[i].keys.includes(key))bindings.splice(i,1);
    }
    controllerBindings.push({sourceInsert:chain.insertId,target:link.target,formula:link.formula});
  }
  const master=inserts.get(0);
  master.output.connect(destination);
  for(const route of routing.edges){
    const from=inserts.get(route.from),to=inserts.get(route.to);if(!from||!to)continue;
    const send=context.createGain();send.gain.value=route.kind==='sidechain'?0:route.amount;nodes.push(send);from.output.connect(send);
    if(route.kind!=='sidechain'){
      if(route.feedback){const guard=new AudioWorkletNode(context,'vital-feedback-guard',{outputChannelCount:[2]});nodes.push(guard);send.connect(guard);wireDelay(guard,to.input,Math.max(128,Math.ceil(route.feedbackDelayMs*context.sampleRate/1000)));}
      else wireDelay(send,to.input,compensation.sendDelay(route));
    }
    sends.set(`${route.from}:${route.to}`,send);
    if(route.kind!=='sidechain')bindings.push({keys:[targetKey({scope:'send',id:route.from,to:route.to,parameter:'amount'})],defaults:[normalizedFromGain(route.amount)],param:send.gain,latencySeconds:(compensation.enabled?compensation.output.get(route.from):0)/context.sampleRate,convert:v=>sendLevel(route,gainFromNormalized(v[0]))});
  }
  for(const chain of chains)for(const d of chain.detectors||[]){
    const edge=routing.edges.find(e=>e.from===d.from&&e.to===chain.insertId);
    if(edge){const input=context.createGain();nodes.push(input);input.connect(d.processor,0,1);
      const frames=(edge.feedback?Math.max(128,Math.ceil(edge.feedbackDelayMs*context.sampleRate/1000)):compensation.sendDelay(edge))+(d.offsetSamples||0);
      wireDelay(inserts.get(d.from).output,input,frames);
    }
    else routing.warnings.push(`Insert ${chain.insertId}: sidechain ${d.from} не подключён (нет маршрута, solo или цикл).`);
  }
  const scheduleTransport=(clock,when,start,end,ppq,midiHarmony)=>{
    const marks=[start,...clock.changes.filter(t=>t>start&&t<end),end];
    for(const chain of chains)for(const processor of chain.transports||[]){const beat=processor.parameters.get('beat'),bpm=processor.parameters.get('bpm'),at=when+((compensation.enabled?compensation.arrival.get(chain.insertId):0)+(processor.vitalOffsetSamples||0))/context.sampleRate;beat?.cancelScheduledValues(0);bpm?.cancelScheduledValues(0);
      beat?.setValueAtTime(start/ppq,at);
      for(let i=0;i<marks.length-1;i++){const a=marks[i],b=marks[i+1];bpm?.setValueAtTime(clock.bpmAt(a),at+clock.between(start,a));beat?.linearRampToValueAtTime(b/ppq,at+clock.between(start,b));}
    }
    for(const chain of chains)for(const {port,params,offsetSamples} of chain.midiReceivers||[]){
      const arrival=compensation.enabled?compensation.arrival.get(chain.insertId):0;
      const at=when+(arrival+offsetSamples)/context.sampleRate;
      scheduleMidiHarmony(params,midiHarmony?.get(port)||[],clock,at,start,end);
    }
  };
  const resetState=()=>{for(const reset of resets)reset();for(const n of inserts.values())n.eq.processor?.port?.postMessage({type:'seek'});for(const c of chains){c.resetState?.();for(const n of c.nodes)n.port?.postMessage({type:'seek'});}};
  return {inserts,nodes,chains,bindings,controllerBindings,sends,scheduleTransport,resetState,compensation,tailSeconds,latencySamples:compensation.latencySamples,routeSpecs:new Map(routing.edges.map(e=>[`${e.from}:${e.to}`,e])),audible:routing.audible,warnings:routing.warnings,inputFor:id=>(inserts.get(id)||master).localInput,
    disconnect(){for(const n of nodes){n.port?.postMessage({type:'dispose'});n.disconnect();}for(const n of inserts.values())n.eq.disconnect();for(const c of chains)c.disconnect();}};
}

export function scheduleMidiHarmony(params,timeline,clock,at,start,end){
  let first=0,last=timeline.length;
  while(first<last){
    const middle=(first+last)>>>1;
    if(timeline[middle].tick<=start)first=middle+1;
    else last=middle;
  }
  let held=timeline[first-1]?.notes||[-1,-1,-1,-1];
  for(const [voice,param] of params.entries()){
    param.cancelScheduledValues(at);
    param.setValueAtTime(held[voice],at);
  }
  for(let index=first;index<timeline.length&&timeline[index].tick<end;index++){
    const {tick,notes}=timeline[index],time=at+clock.between(start,tick);
    for(const [voice,param] of params.entries())if(notes[voice]!==held[voice])param.setValueAtTime(notes[voice],time);
    held=notes;
  }
  for(const [voice,param] of params.entries())if(held[voice]>=0)param.setValueAtTime(-1,at+clock.between(start,end));
}

function bounded(value,min,max,fallback){return typeof value==='number'&&Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;}
