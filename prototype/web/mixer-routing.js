// Pure routing/latency plan: shared by browser and future desktop hosts.
const bounded=(n,a,b,d)=>Number.isFinite(n)?Math.max(a,Math.min(b,n)):d;
export const sendLevel=(route,value)=>bounded(value,0,route.feedback?.95:2,1);
export function mixerRouting(specs){
  const ids=new Set(specs.map(i=>i.id)),edges=[],warnings=[];
  for(const insert of specs){
    if(insert.id===0)continue;
    const seen=new Set(),routes=Array.isArray(insert.routes)?insert.routes:[{to:0,amount:1}];
    for(const raw of routes){const to=typeof raw==='number'?raw:raw?.to??raw?.id;
      if(!ids.has(to)||seen.has(to)){warnings.push(`Insert ${insert.id}: неизвестный или повторный send ${to}.`);continue;}
      seen.add(to);edges.push({from:insert.id,to,kind:raw?.kind==='sidechain'?'sidechain':'audio',amount:bounded(raw?.amount,0,2,1),feedback:raw?.feedback===true,feedbackDelayMs:bounded(raw?.feedbackDelayMs,5,2000,10)});
    }
  }
  // Every cycle gets a delayed back edge; the remaining graph is acyclic.
  const outgoing=new Map([...ids].map(id=>[id,[]]));for(const e of edges)outgoing.get(e.from).push(e);
  const visited=new Set(),active=new Set();
  const visit=id=>{visited.add(id);active.add(id);
    for(const edge of outgoing.get(id)){if(edge.feedback)continue;
      if(active.has(edge.to)){edge.feedback=true;edge.automaticFeedback=true;warnings.push(`Обратная связь ${edge.from} → ${edge.to}: задержка ${edge.feedbackDelayMs} ms и защита уровня.`);}
      else if(!visited.has(edge.to))visit(edge.to);
    }active.delete(id);
  };for(const id of ids)if(!visited.has(id))visit(id);
  for(const e of edges)e.amount=sendLevel(e,e.amount);
  const solos=specs.filter(i=>i.solo&&i.id!==0).map(i=>i.id);
  if(!solos.length)return {edges,warnings};
  const reach=(seeds,reverse)=>{const found=new Set(seeds),todo=[...seeds];while(todo.length){const id=todo.pop();for(const e of edges){const a=reverse?e.to:e.from,b=reverse?e.from:e.to;if(a===id&&!found.has(b)){found.add(b);todo.push(b);}}}return found;};
  const ancestors=reach(solos,true),descendants=reach(solos,false);
  return {warnings,edges:edges.filter(e=>ancestors.has(e.from)&&ancestors.has(e.to)||descendants.has(e.from)&&descendants.has(e.to)),
    audible:new Set([...ancestors,...descendants])};
}

export function compensationPlan(specs,routing,latencies,{enabled=true,maxSamples=96000}={}){
  const ids=specs.map(i=>i.id),incoming=new Map(ids.map(id=>[id,[]])),outgoing=new Map(ids.map(id=>[id,[]])),degree=new Map(ids.map(id=>[id,0]));
  for(const edge of routing.edges)if(!edge.feedback){incoming.get(edge.to).push(edge);outgoing.get(edge.from).push(edge);degree.set(edge.to,degree.get(edge.to)+1);}
  const ready=ids.filter(id=>degree.get(id)===0),arrival=new Map(),output=new Map(),order=[];
  for(let at=0;at<ready.length;at++){const id=ready[at];order.push(id);let start=0;
    for(const e of incoming.get(id))start=Math.max(start,output.get(e.from));
    const latency=latencies.get(id)||0;
    if(!Number.isSafeInteger(latency)||latency<0||start+latency>maxSamples)throw new Error('Задержка графа превышает бюджет компенсации (2 секунды).');
    arrival.set(id,start);output.set(id,start+latency);
    for(const e of outgoing.get(id)){degree.set(e.to,degree.get(e.to)-1);if(degree.get(e.to)===0)ready.push(e.to);}
  }
  if(order.length!==ids.length)throw new Error('Не удалось разорвать цикл микшера задержкой.');
  return {enabled,order,arrival,output,latencySamples:enabled?(output.get(0)||0):0,
    localDelay:id=>enabled?(arrival.get(id)||0):0,
    sendDelay:edge=>enabled&&!edge.feedback?Math.max(0,arrival.get(edge.to)-output.get(edge.from)):0};
}
