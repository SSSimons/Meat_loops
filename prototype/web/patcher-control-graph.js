// Pure, bounded Surface -> XYZ -> effect control propagation. No eval or host I/O.
import {normalizePatcherGraph,planPatcherGraph} from './patcher-graph.js';
import {normalizePatcherController,compilePatcherController} from './patcher-controllers.js';
import {supportsPatcherParameter,applyPatcherParameter,patcherParameterFields} from './patcher-parameter-laws.js';
const BASE=0x10000000,clamp=v=>Math.max(0,Math.min(1,v));
export const patcherMacroKey=(node,id)=>`macro:${node}:${id}`;

export function compilePatcherControls(raw){
  const diagnostics=[],controls=[],macros=[],dependencies=new Map(),dynamicNodes=new Set(),parameterDependencies=new Map();
  const empty=()=>({supported:false,macros:[],controls,diagnostics,dependencies,dynamicNodes,evaluate:()=>({effects:new Map()})});
  const normalized=normalizePatcherGraph(raw);
  if(!normalized.valid){diagnostics.push(...normalized.diagnostics);return empty();}
  const graph=normalized.graph,byId=new Map(graph.nodes.map(n=>[n.id,n])),ports=new Map();
  for(const n of graph.nodes)for(const p of n.ports)ports.set(p.id,{...p,node:n.id});
  const outgoing=new Map(),inputs=new Map(),controllers=new Map(),evaluators=new Map();
  for(const n of graph.nodes)if(n.plugin==='Fruity X-Y-Z Controller'){controllers.set(n.id,normalizePatcherController(n.controller));evaluators.set(n.id,compilePatcherController(n.controller));}
  for(const r of graph.controlRoutes){
    // Mixing several controller outputs or signed/scaled links needs a separate
    // verified model; observed Stroll links are one-to-one and unity.
    if(r.gain!==1||inputs.has(r.toPort)){
      diagnostics.push({code:'unsupported-control-link',message:'Non-unity or multiple controller sources are unsupported.'});return empty();
    }
    inputs.set(r.toPort,r);if(!outgoing.has(r.fromPort))outgoing.set(r.fromPort,[]);outgoing.get(r.fromPort).push(r);
  }
  // Reject controller cycles independently of the audio topology.
  const degrees=new Map([...controllers.keys()].map(id=>[id,0])),edges=new Map([...controllers.keys()].map(id=>[id,[]]));
  for(const r of graph.controlRoutes)if(controllers.has(r.from)&&controllers.has(r.to)){edges.get(r.from).push(r.to);degrees.set(r.to,degrees.get(r.to)+1);}
  const order=[...controllers.keys()].filter(id=>degrees.get(id)===0);
  for(let i=0;i<order.length;i++)for(const target of edges.get(order[i])){degrees.set(target,degrees.get(target)-1);if(!degrees.get(target))order.push(target);}
  if(order.length!==controllers.size){diagnostics.push({code:'controller-cycle',message:'Patcher controller feedback is unsupported.'});return empty();}
  const baseEffects=new Map(graph.nodes.map(n=>[n.id,{...n.effect,name:n.effect.name||n.plugin}]));
  const trace=portId=>{
    const todo=[portId],seen=new Set(),routes=new Set(),affected=new Set();let reason='';
    while(todo.length){
      const port=todo.pop();if(seen.has(port))continue;seen.add(port);
      for(const r of outgoing.get(port)||[]){
        routes.add(r);const dest=ports.get(r.toPort),node=byId.get(r.to);
        if(controllers.has(r.to)){
          if(!controllers.get(r.to)||dest.index>2){reason='Unsupported XYZ controller profile.';continue;}
          // Hardware-free XYZ axes have independent input/output curves.
          const output=node.ports.find(p=>p.kind===2&&!p.input&&p.index===BASE+dest.index);
          if(output)todo.push(output.id);
        }else{
          const effect=baseEffects.get(r.to);
          if(!supportsPatcherParameter(effect,dest.index))reason=`Unsupported linked parameter: ${node.plugin} #${dest.index}.`;
          else affected.add(r.to);
        }
      }
    }
    return {routes,affected,reason};
  };
  for(const node of graph.nodes)if(node.plugin==='Control Surface'&&Array.isArray(node.controls)){
    if(node.controls.length>2048){diagnostics.push({code:'control-bound',message:'Surface control bound exceeded.'});return empty();}
    const ids=new Set();
    for(const c of node.controls){
      if(!c||!Number.isSafeInteger(c.id)||c.id<0||c.id>=BASE||ids.has(c.id)||!Number.isFinite(c.value)||c.value<0||c.value>1){diagnostics.push({code:'invalid-surface',message:'Invalid Surface control ID/value.'});return empty();}
      ids.add(c.id);const port=node.ports.find(p=>p.kind===2&&!p.input&&p.index===BASE+c.id);
      const linked=port?trace(port.id):{routes:new Set(),affected:new Set(),reason:'Control has no linked output.'};
      const labels={'Fruity Flangus':{0:'Order',1:'Depth',2:'Speed',3:'Delay',4:'Spread',5:'Cross',6:'Dry',7:'Wet'},'Fruity PanOMatic':{1:'Level'},'Fruity Stereo Enhancer':{2:'Stereo'},'Fruity Soft Clipper':{0:'Threshold',1:'Post'},'Fruity Parametric EQ 2':{7:'Low cutoff',13:'High cutoff'},'Fruity Limiter':{0:'Gain',2:'Ceiling'},'Fruity Flanger':{0:'Delay',1:'Depth',2:'Rate',4:'Damping',6:'Feedback'},'Fruity Chorus':{0:'Delay',1:'Depth',3:'Rate 1',4:'Rate 2',5:'Rate 3'}};
      const destinations=[...linked.routes].filter(r=>!controllers.has(r.to)).map(r=>{
        const n=byId.get(r.to);return `${n.caption||n.plugin}: ${labels[n.plugin]?.[ports.get(r.toPort).index]||'Control'}`;
      });
      const label=String(c.name||'').trim()||[...new Set(destinations)].slice(0,3).join(' · ')||`Control ${c.id}`;
      const control={node:node.id,id:c.id,key:patcherMacroKey(node.id,c.id),name:label.slice(0,128),value:c.value,
        supported:!linked.reason&&linked.affected.size>0,reason:linked.reason||(!linked.affected.size?'No supported linked processor.':''),...linked};
      controls.push(control);
    }
  }
  if(controls.length>2048){diagnostics.push({code:'control-bound',message:'Total Surface control bound exceeded.'});return empty();}
  const valuesFor=(selected,values)=>{
    const surface=new Map(controls.map(c=>[c.key,c.value]));
    selected.forEach((c,i)=>surface.set(c.key,Number.isFinite(values[i])?clamp(values[i]):c.value));
    const outputs=new Map();
    for(const node of graph.nodes)if(node.plugin==='Control Surface')for(const p of node.ports)if(p.kind===2&&!p.input&&p.index>=BASE){
      const value=surface.get(patcherMacroKey(node.id,p.index-BASE));if(value!=null)outputs.set(p.id,value);
    }
    for(const id of order){
      const controller=controllers.get(id);if(!controller)continue;
      const node=byId.get(id),xyz=[...controller.inputs];
      for(const p of node.ports)if(p.kind===2&&p.input&&p.index<3){const r=inputs.get(p.id);if(r&&outputs.has(r.fromPort))xyz[p.index]=outputs.get(r.fromPort);}
      const result=evaluators.get(id)?.(xyz);if(!result)continue;
      for(const p of node.ports)if(p.kind===2&&!p.input&&p.index>=BASE&&p.index<BASE+3)outputs.set(p.id,result[p.index-BASE]);
    }
    const effects=new Map(baseEffects),routes=new Set(selected.flatMap(c=>[...c.routes]));
    for(const r of graph.controlRoutes)if(routes.has(r)&&!controllers.has(r.to)){
      const value=outputs.get(r.fromPort);if(value==null)throw new Error('Missing controller output.');
      const effect=applyPatcherParameter(effects.get(r.to),ports.get(r.toPort).index,value);
      if(!effect)throw new Error('Unsupported Patcher parameter propagation.');effects.set(r.to,effect);
    }
    return {effects};
  };
  const viable=selected=>{
    const evaluated=valuesFor(selected,selected.map(c=>c.value)),affected=new Set(selected.flatMap(c=>[...c.affected]));
    const candidate={...graph,nodes:graph.nodes.map(n=>({...n,effect:{...evaluated.effects.get(n.id),dynamicControls:affected.has(n.id)}}))};
    return planPatcherGraph(candidate).executable;
  };
  // Opening a previously muted unsupported audio branch is not a valid macro.
  // Add controls deterministically, checking their combined potential topology.
  for(const c of controls)if(c.supported){
    try{if(viable([...macros,c]))macros.push(c);else{c.supported=false;c.reason='This control can activate an unsupported audio branch.';}}
    catch(error){c.supported=false;c.reason=String(error.message||error);}
  }
  macros.forEach((c,index)=>{for(const id of c.affected){dynamicNodes.add(id);if(!dependencies.has(id))dependencies.set(id,new Set());dependencies.get(id).add(index);}});
  macros.forEach((c,index)=>{for(const r of c.routes)if(!controllers.has(r.to)){
    if(!parameterDependencies.has(r.to))parameterDependencies.set(r.to,new Map());
    const fields=parameterDependencies.get(r.to);
    for(const name of patcherParameterFields(baseEffects.get(r.to),ports.get(r.toPort).index)){
      if(!fields.has(name))fields.set(name,new Set());fields.get(name).add(index);
    }
  }});
  const unavailable=controls.filter(c=>!c.supported&&c.routes.size);
  if(unavailable.length)diagnostics.push({code:'partial-controls',message:`${unavailable.length} linked controls remain read-only: unsupported parameter or audio branch.`});
  const program={supported:macros.length>0,macros,controls,diagnostics,dependencies,dynamicNodes,parameterDependencies,
    evaluate(values=macros.map(c=>c.value)){if(!Array.isArray(values)||values.length!==macros.length)throw new Error('Invalid macro vector.');return valuesFor(macros,values);}};
  program.withValues=graph=>{
    const values=new Map();for(const n of graph.nodes||[])for(const c of n.controls||[])values.set(patcherMacroKey(n.id,c.id),c.value);
    return {...program,macros:macros.map(c=>({...c,value:Number.isFinite(values.get(c.key))?clamp(values.get(c.key)):c.value}))};
  };
  return program;
}
