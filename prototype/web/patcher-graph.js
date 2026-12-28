// Independent saved-snapshot graph planning. No native plugin code is loaded.
// Planning is host-independent; the adapter below needs native equivalents for ASIO.
const MAX_NODES=128,MAX_ROUTES=1024,MAX_PORTS=4096,MAX_LATENCY=96000;
const uint=value=>Number.isSafeInteger(value)&&value>=0&&value<=0xffffffff;
const problem=(code,message,node)=>({code,message,...(node==null?{}:{node})});

export function normalizePatcherGraph(raw,normalizeEffect=effect=>({...effect})){
  const diagnostics=[];
  const fail=message=>{throw new Error(message);};
  try{
    if(!raw||raw.version!==4||!Array.isArray(raw.nodes)||raw.nodes.length>MAX_NODES)fail('Invalid Patcher version or node bound.');
    if(!Array.isArray(raw.audioRoutes)||!Array.isArray(raw.controlRoutes)||raw.audioRoutes.length+raw.controlRoutes.length>MAX_ROUTES)fail('Invalid Patcher route bound.');
    if(!raw.external||!uint(raw.external.input)||!uint(raw.external.output)||raw.external.input===raw.external.output)fail('Invalid external audio ports.');
    const ports=new Map(),ids=new Set();let count=0;
    ports.set(raw.external.input,{node:'input',kind:0,index:0,input:false});
    ports.set(raw.external.output,{node:'output',kind:0,index:0,input:true});
    const nodes=raw.nodes.map(node=>{
      if(!node||!uint(node.id)||ids.has(node.id)||!Array.isArray(node.ports)||count+node.ports.length>MAX_PORTS)fail('Invalid node ID or port bound.');
      ids.add(node.id);count+=node.ports.length;
      const normalizedPorts=node.ports.map(port=>{
        if(!port||!uint(port.id)||ports.has(port.id)||![0,1,2].includes(port.kind)||!uint(port.index)||typeof port.input!=='boolean')fail('Invalid or duplicate node port.');
        const copy={...port};ports.set(port.id,{...copy,node:node.id});return copy;
      });
      const effect=node.effect&&typeof node.effect==='object'?normalizeEffect(node.effect):{type:'unsupported',enabled:false};
      if(!effect||typeof effect!=='object')fail('Invalid effect normalization.');
      return {...node,plugin:String(node.plugin||'').slice(0,200),caption:String(node.caption||'').slice(0,200),effect,ports:normalizedPorts};
    });
    const routes=(rows,kind)=>rows.map(route=>{
      if(!route||!uint(route.fromPort)||!uint(route.toPort)||!Number.isFinite(route.gain)||Math.abs(route.gain)>16)fail('Invalid route port or gain.');
      const from=ports.get(route.fromPort),to=ports.get(route.toPort);
      if(!from||!to||from.node!==route.from||to.node!==route.to||from.kind!==kind||to.kind!==kind||from.input||!to.input)fail('Route endpoint, kind or direction mismatch.');
      return {...route,fromIndex:from.index,toIndex:to.index};
    });
    const graph={...raw,version:4,nodes,audioRoutes:routes(raw.audioRoutes,0),controlRoutes:routes(raw.controlRoutes,2),external:{...raw.external}};
    if(graph.controlRoutes.length)diagnostics.push(problem('static-controls','Saved nested parameters are used; dynamic Patcher control links are not evaluated.'));
    return {valid:true,graph,diagnostics};
  }catch(error){return {valid:false,graph:null,diagnostics:[problem('invalid-graph',error.message)]};}
}

// A Patcher route addresses a particular output bus. Derive a parallel
// zero-latency snapshot for each used send, sharing it between destinations.
export function patcherAuxEffect(effect,bus){
  if(!Number.isInteger(bus)||bus<1||bus>999||!effect||effect.dynamicControls||effect.enabled===false||(effect.wet??1)!==1)return null;
  if(effect.type==='frequencySplitter'){
    const sends=effect.sourceSendIndices,raw=effect.rawControls,mask=effect.sourceSendMuteMask;
    if(!Array.isArray(sends)||sends.length!==3||!sends.includes(bus)||!Array.isArray(raw)||
       !Number.isInteger(mask)||mask<0||mask>7)return null;
    const projected={...effect};
    for(const [i,band] of ['Low','Mid','High'].entries()){
      if(!Number.isInteger(raw[8+i])||Math.abs(raw[8+i])>1800)return null;
      projected['split'+band+'Mute']=Number(sends[i]!==bus||!!(mask&(1<<i)));
      projected['split'+band+'Db']=raw[8+i]/100;
    }
    return projected;
  }
  if(effect.type==='stereoShaper'&&effect.differenceBus===bus&&!effect.delaySeconds&&!effect.phaseHz){
    if(!Array.isArray(effect.matrix)||effect.matrix.length!==4||!effect.matrix.every(x=>Number.isFinite(x)&&Math.abs(x)<=4))return null;
    const [a,b,c,d]=effect.matrix;
    return {type:'stereoMatrix',enabled:true,wet:1,matrix:[1-a,-b,-c,1-d]};
  }
  return null;
}

export function planPatcherGraph(raw,latencyOf=()=>0){
  // Validate even when callers load edited JSON rather than the FLP importer.
  const normalized=normalizePatcherGraph(raw),diagnostics=[...normalized.diagnostics];
  const unavailable=()=>({executable:false,diagnostics,order:[],activeNodes:[],routes:[],latencySamples:0,arrival:new Map(),output:new Map()});
  if(!normalized.valid)return unavailable();
  const graph=normalized.graph,ids=['input',...graph.nodes.map(n=>n.id),'output'];
  const silentNodes=new Set(graph.nodes.filter(node=>!node.effect.dynamicControls&&node.effect.type==='patcherGain'&&node.effect.gain===0&&node.effect.enabled!==false&&(node.effect.wet??1)===1).map(node=>node.id));
  const incoming=new Map(ids.map(id=>[id,[]])),outgoing=new Map(ids.map(id=>[id,[]]));
  for(const route of graph.audioRoutes){incoming.get(route.to).push(route);outgoing.get(route.from).push(route);}
  const degrees=new Map(ids.map(id=>[id,incoming.get(id).length])),queue=ids.filter(id=>degrees.get(id)===0),topology=[];
  for(let i=0;i<queue.length;i++){
    const id=queue[i];topology.push(id);
    for(const route of outgoing.get(id)){degrees.set(route.to,degrees.get(route.to)-1);if(degrees.get(route.to)===0)queue.push(route.to);}
  }
  if(topology.length!==ids.length){diagnostics.push(problem('audio-cycle','Patcher audio feedback is unsupported.'));return unavailable();}
  const reach=(seed,reverse,structural=false)=>{
    const found=new Set([seed]),todo=[seed];
    while(todo.length){const id=todo.pop();for(const route of (reverse?incoming:outgoing).get(id)){
      if(!structural&&(route.gain===0||silentNodes.has(route.from)))continue;const next=reverse?route.from:route.to;if(!found.has(next)){found.add(next);todo.push(next);}
    }}return found;
  };
  const forward=reach('input',false),backward=reach('output',true),active=new Set(ids.filter(id=>forward.has(id)&&backward.has(id)));
  if(!active.has('output')){
    if(reach('input',false,true).has('output')){
      diagnostics.push(problem('static-silence','All input-to-output paths have an explicitly zero route or static gain.'));
      return {executable:true,diagnostics,order:['input','output'],activeNodes:[],routes:[],latencySamples:0,arrival:new Map([['input',0],['output',0]]),output:new Map([['input',0],['output',0]])};
    }
    diagnostics.push(problem('no-audio-path','Patcher has no input-to-output audio path.'));return unavailable();
  }
  const routes=graph.audioRoutes.filter(route=>route.gain!==0&&!silentNodes.has(route.from)&&active.has(route.from)&&active.has(route.to));
  const byId=new Map(graph.nodes.map(n=>[n.id,n]));
  for(const route of routes)if(route.toIndex!==0||(route.fromIndex!==0&&!patcherAuxEffect(byId.get(route.from)?.effect,route.fromIndex))){diagnostics.push(problem('audio-port-index','Additional Patcher audio output/input buses are unsupported.'));return unavailable();}
  const activeNodes=graph.nodes.filter(node=>active.has(node.id));
  for(const node of activeNodes)if(!node.effect||node.effect.type==='unsupported'||node.effect.type==='patcher'&&node.effect.snapshotExecutable===false)diagnostics.push(problem('unsupported-node',`Unsupported active Patcher processor: ${node.plugin||node.effect?.name||node.id}.`,node.id));
  if(diagnostics.some(d=>d.code==='unsupported-node'))return unavailable();
  const order=topology.filter(id=>active.has(id)),arrival=new Map(),output=new Map();
  try{
    for(const id of order){
      const start=Math.max(0,...routes.filter(route=>route.to===id).map(route=>output.get(route.from)));
      const node=activeNodes.find(node=>node.id===id),latency=node?latencyOf(node.effect,node):0;
      if(!Number.isSafeInteger(latency)||latency<0||start+latency>MAX_LATENCY)throw new Error('Patcher latency exceeds the 96000-sample budget.');
      arrival.set(id,start);output.set(id,start+latency);
    }
  }catch(error){diagnostics.push(problem('latency-budget',error.message));return unavailable();}
  return {executable:true,diagnostics,order,activeNodes,arrival,output,latencySamples:output.get('output'),
    routes:routes.map(route=>({...route,delaySamples:arrival.get(route.to)-output.get(route.from)}))};
}

export function preparePatcherControlledGraph(graph,program){
  if(!program?.macros?.length)return graph;
  const snapshot=program.evaluate(program.macros.map(m=>m.value));
  return {...graph,nodes:graph.nodes.map(node=>{
    const source=snapshot.effects.get(node.id)||node.effect;
    let effect={...source,dynamicControls:program.dynamicNodes?.has(node.id)===true};
    if(effect.dynamicControls&&node.plugin==='Fruity Stereo Shaper'&&effect.type==='patcherGain')effect={...effect,type:'stereoMatrix',matrix:[effect.gain,0,0,effect.gain]};
    return {...node,effect};
  })};
}

export function createPatcherGraph(context,graph,{createChain,latencyOf=()=>0,chainOptions={},controlProgram=null,macroKey=m=>m.key}={}){
  let controlled=preparePatcherControlledGraph(graph,controlProgram),plan=planPatcherGraph(controlled,latencyOf),dynamic=!!controlProgram?.macros?.length;
  const extraDiagnostics=[],detectors=[];
  if(dynamic&&!plan.executable){extraDiagnostics.push(problem('dynamic-topology','Dynamic controls require unsupported audio paths; saved snapshot retained.'));dynamic=false;controlled=graph;plan=planPatcherGraph(graph,latencyOf);}
  const nodes=[],chains=[],delayLinks=[],bindings=[],diagnostics=[...plan.diagnostics.filter(d=>!(dynamic&&d.code==='static-controls')),...extraDiagnostics,...(controlProgram?.diagnostics||[])];
  const gain=value=>{const node=context.createGain();node.gain.value=value;nodes.push(node);return node;};
  const input=gain(1),output=gain(1),endpoints=new Map([['input',{output:input}],['output',{input:output}]]);
  let macroDefaults=controlProgram?.macros?.map(m=>m.value)||[],previousValues=null,cachedEffects=null;
  const evaluateControls=values=>{
    if(!previousValues||values.some((value,i)=>value!==previousValues[i])){previousValues=[...values];cachedEffects=controlProgram.evaluate(values).effects;}
    return cachedEffects;
  };
  let disposed=false;
  const cleanup=()=>{
    for(const chain of chains)try{chain.disconnect();}catch{}
    for(const node of nodes)try{node.disconnect();}catch{}
  };
  try{
    if(plan.executable){
      if(typeof createChain!=='function')throw new Error('Patcher requires a nested effect-chain factory.');
      for(const id of plan.order){
        const node=plan.activeNodes.find(node=>node.id===id);if(!node)continue;
        // Snapshot bindings must not reuse the enclosing insert/slot addresses.
        const buses=new Set(plan.routes.filter(r=>r.from===id).map(r=>r.fromIndex));
        // When only auxiliary sends are routed, skip the silent main processor.
        const first=buses.has(0)?0:buses.values().next().value;
        const primary=first?patcherAuxEffect(node.effect,first):node.effect;
        const chain=createChain(context,[primary],null,{...chainOptions,targets:new Set(),patcherDynamic:dynamic&&node.effect.dynamicControls,
          patcherDynamicParameters:controlProgram?.parameterDependencies?.get(node.id),patcherFixedMix:true});chains.push(chain);
        if(!chain.input||!chain.output||chain.latencySamples!==(plan.output.get(id)-plan.arrival.get(id)))throw new Error('Nested Patcher processor latency does not match its plan.');
        for(const detector of chain.detectors||[]){
          detectors.push({...detector,offsetSamples:plan.arrival.get(id)+(detector.offsetSamples||0)});
        }
        const outputs=new Map([[first,chain.output]]);
        let entry=chain.input;
        if(buses.size>1){
          entry=gain(1);entry.connect(chain.input);
          for(const bus of buses)if(bus!==first){
            const aux=createChain(context,[patcherAuxEffect(node.effect,bus)],null,
              {...chainOptions,targets:new Set(),patcherDynamic:false,patcherFixedMix:true});
            chains.push(aux);
            if(aux.latencySamples!==chain.latencySamples)throw new Error('Patcher send latency mismatch.');
            entry.connect(aux.input);outputs.set(bus,aux.output);
          }
        }
        for(const transport of chain.transports||[])transport.vitalOffsetSamples=(transport.vitalOffsetSamples||0)+plan.arrival.get(id);
        endpoints.set(id,{input:entry,output:chain.output,outputs});
        if(dynamic&&node.effect.dynamicControls){
          for(const parameter of chain.patcherParameters||[]){
          const fields=controlProgram.parameterDependencies?.get(node.id);
          if(fields&&!fields.has(parameter.name))continue;
          const dependency=fields?.get(parameter.name)||controlProgram.dependencies?.get(node.id),indices=dependency?[...dependency].sort((a,b)=>a-b):controlProgram.macros.map((_,i)=>i);
          const defaults=indices.map(i=>macroDefaults[i]),keys=indices.map(i=>macroKey(controlProgram.macros[i]));
          const evaluate=values=>{
            const all=[...macroDefaults];indices.forEach((index,i)=>all[index]=values[i]);
            return evaluateControls(all).get(node.id)||node.effect;
          };
          bindings.push({keys,defaults:[...defaults],macroIndices:indices,param:parameter.param,convert:values=>parameter.read(evaluate(values)),offsetSamples:plan.arrival.get(id),node:id,name:parameter.name});
          }
          if(!(chain.patcherParameters||[]).length)diagnostics.push(problem('no-dynamic-parameters',`Processor ${node.plugin} has no dynamic parameter adapter.`,id));
        }
      }
      for(const route of plan.routes){
        const origin=endpoints.get(route.from);
        const source=route.fromIndex?origin.outputs.get(route.fromIndex):origin.output,target=endpoints.get(route.to).input;
        const level=route.gain===1?source:gain(route.gain);
        if(level!==source)source.connect(level);
        if(route.delaySamples){
          const link={source:level,target,samples:route.delaySamples,node:null,index:nodes.length};nodes.push(null);
          const install=()=>{
            if(link.node){link.source.disconnect(link.node);link.node.disconnect();}
            link.node=context.createDelay((link.samples+1)/context.sampleRate);link.node.delayTime.value=link.samples/context.sampleRate;
            nodes[link.index]=link.node;link.source.connect(link.node).connect(link.target);
          };
          link.install=install;delayLinks.push(link);install();
        }else level.connect(target);
      }
    }else input.connect(output);
  }catch(error){
    cleanup();throw error;
  }
  return {input,output,nodes,effects:[],bindings,detectors,plan,diagnostics,dynamic,latencySamples:plan.latencySamples,
    transports:chains.flatMap(chain=>chain.transports||[]),
    get processorErrors(){return chains.flatMap(chain=>chain.processorErrors||[]);},
    updateControls(program,owned=new Set()){
      if(disposed||!dynamic||!program?.macros||program.macros.length!==controlProgram.macros.length||program.macros.some((m,i)=>m.key!==controlProgram.macros[i].key))return;
      macroDefaults=program.macros.map(m=>m.value);
      for(const binding of bindings){
        const defaults=binding.macroIndices.map(i=>macroDefaults[i]);binding.defaults=[...defaults];
        if(binding.keys.some(key=>owned.has(key)))continue;
        const value=binding.convert(defaults);if(Number.isFinite(value))binding.param.setTargetAtTime(value,context.currentTime,.008);
      }
    },
    resetState(){if(disposed)return;for(const chain of chains)chain.resetState?.();for(const link of delayLinks)link.install();},
    disconnect(){if(disposed)return;disposed=true;cleanup();}};
}
