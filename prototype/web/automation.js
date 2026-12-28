import {flSingleCurveAt,normalizedTempoBpm} from './fl-automation-model.js';

// Independent timeline evaluation. No plugin code or executable FL expressions.
export const targetKey=t=>t?`${t.scope}:${t.id??''}:${t.slot??''}:${t.band??''}:${t.to??''}:${t.parameter}`:'';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function valueAt(points,tick,left=false){
  if(!points.length)return 0;
  let lo=0,hi=points.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(left?points[mid].tick<tick:points[mid].tick<=tick)lo=mid+1;else hi=mid;}
  const a=points[Math.max(0,lo-1)],b=points[lo];
  if(!b||tick<=a.tick||a.curve==='hold')return a.value;
  let u=clamp((tick-a.tick)/(b.tick-a.tick),0,1);
  // Serialized point curvature belongs to the arriving point. This monotonic
  // exponential is Meat Loops's approximation, not FL's private spline evaluator.
  if(b.curve==='flCurve')u=flSingleCurveAt(u,b.tension||0);
  if(b.curve==='curve'&&Math.abs(b.tension||0)>1e-6){const k=clamp(b.tension,-1,1)*6;u=Math.expm1(k*u)/Math.expm1(k);}
  return a.value+(b.value-a.value)*u;
}

export function automationSegments(project,mode,patternId){
  const segments=[],lanes=new Map((project.automation||[]).map(a=>[a.channel,a]));let order=0,work=0;
  const add=(lane,start,length,offset,track=0)=>{
    if(++work>200000)throw new Error('Слишком много automation segments.');
    if(lane.enabled===false||!lane.points?.length)return;
    const links=lane.target?[{target:lane.target}]:(lane.links||[]).filter(l=>l.supported!==false&&l.target);
    const min=(lane.minRaw??0)/12800,max=(lane.maxRaw??12800)/12800;
    for(const link of links){
      const target=link.target;
      // A saved FL clip's full-range Insert fader travels to 16000.
      // Scheduler gain units use 12800 for unity, including recorded Events.
      const importedFader=target.scope==='insert'&&target.parameter==='volume'&&Number.isInteger(link.tag)&&
        (link.tag&0xffff)===0x1fc0&&link.manual!==true;
      const scale=importedFader?16000/12800:1;
      segments.push({target,key:targetKey(target),points:lane.points,start,end:start+length,offset,track,order:order++,
        min:min*scale,max:max*scale,valueDomain:lane.target?undefined:lane.valueDomain});
    }
  };
  const pattern=(p,start,length,offset,track=0)=>{
    for(const lane of p.automation||[]){
      const natural=Math.max(project.ppq,p.length),first=Math.floor(offset/natural),last=Math.ceil((offset+length)/natural);
      for(let i=first;i<last;i++){
        const a=Math.max(0,i*natural-offset),b=Math.min(length,(i+1)*natural-offset);
        add(lane,start+a,b-a,offset+a-i*natural,track);
      }
    }
  };
  if(mode==='song'&&project.clips.length){
    const patterns=new Map(project.patterns.map(p=>[p.id,p]));
    for(const c of project.clips){
      if(c.muted===true)continue;
      if(c.kind==='automation'&&lanes.has(c.ref))add(lanes.get(c.ref),c.start,c.length,c.offset||0,c.track);
      if(c.kind==='pattern'&&patterns.has(c.ref))pattern(patterns.get(c.ref),c.start,c.length,c.offset||0,c.track);
    }
  }else{const p=project.patterns.find(p=>p.id===patternId)||project.patterns[0];if(p)pattern(p,0,p.length,0);}
  return segments;
}

// Highest track wins, then latest clip order. Expired entries can remain
// below a live winner until they reach the root. Each clip enters/leaves once.
const higher=(a,b)=>a.track>b.track||a.track===b.track&&a.order>b.order;
function activeSource(rows){
  const queue=rows.slice().sort((a,b)=>a.start-b.start),heap=[];
  let next=0,held;
  return tick=>{
    while(next<queue.length&&queue[next].start<=tick){
      const clip=queue[next++];
      let i=heap.length;
      while(i>0){
        const parent=(i-1)>>1;
        if(!higher(clip,heap[parent]))break;
        heap[i]=heap[parent];i=parent;
      }
      heap[i]=clip;
    }
    while(heap.length&&heap[0].end<=tick){
      const expired=heap[0],last=heap.pop();
      if(!held||expired.end>held.end||expired.end===held.end&&expired.order>held.order)held=expired;
      if(!heap.length)break;
      let i=0;
      while(2*i+1<heap.length){
        let child=2*i+1;
        if(child+1<heap.length&&higher(heap[child+1],heap[child]))child++;
        if(!higher(heap[child],last))break;
        heap[i]=heap[child];i=child;
      }
      heap[i]=last;
    }
    return heap[0]??held;
  };
}

export function compileAutomation(segments){
  const grouped=new Map();
  for(const s of segments){if(!grouped.has(s.key))grouped.set(s.key,[]);grouped.get(s.key).push(s);}
  const result=new Map();let work=0;
  for(const [key,rows] of grouped){
    const breaks=new Set();
    for(const s of rows){
      work+=1+s.points.length;
      if(work>2000000)throw new Error('Слишком сложное наложение automation clips.');
      breaks.add(s.start);breaks.add(s.end);
      for(const p of s.points){const t=s.start+p.tick-s.offset;if(t>s.start&&t<s.end)breaks.add(t);}
    }
    const times=[...breaks].sort((a,b)=>a-b),intervals=[],sourceAt=activeSource(rows);
    for(const start of times){
      const source=sourceAt(start);
      if(source)intervals.push({start,source,held:source.end<=start});
    }
    const evaluate=(tick,left=false)=>{
      let lo=0,hi=intervals.length;
      while(lo<hi){const m=(lo+hi)>>>1;if(left?intervals[m].start<tick:intervals[m].start<=tick)lo=m+1;else hi=m;}
      if(!lo)return undefined;const row=intervals[lo-1],s=row.source;
      const local=row.held?s.end-s.start+s.offset:tick-s.start+s.offset;
      const value=valueAt(s.points,local,left&&!row.held);const normalized=s.min+(s.max-s.min)*value;return s.valueDomain==='flNormalizedTempo'?normalizedTempoBpm(normalized):normalized;
    };
    result.set(key,{target:rows[0].target,times,evaluate});
  }
  return result;
}

// Recorded FL tempo events are discrete values, not interpolated BPM ramps.
export function tempoClock(project,timelines){
  const tempo=[...timelines.values()].find(t=>t.target.scope==='tempo'),ticks=[0,...(tempo?.times||[]).filter(t=>t>0)],seconds=[0],bpms=[];
  for(let i=0;i<ticks.length;i++){
    bpms.push(clamp(tempo?.evaluate(ticks[i])??project.bpm,10,999));
    if(i)seconds.push(seconds[i-1]+(ticks[i]-ticks[i-1])/project.ppq*60/bpms[i-1]);
  }
  const index=(array,x)=>{let a=0,b=array.length;while(a<b){const m=(a+b)>>>1;if(array[m]<=x)a=m+1;else b=m;}return Math.max(0,a-1);};
  const secondsAt=t=>{const i=index(ticks,t);return seconds[i]+(t-ticks[i])/project.ppq*60/bpms[i];};
  const tickAt=s=>{const i=index(seconds,s);return ticks[i]+(s-seconds[i])*project.ppq*bpms[i]/60;};
  return {secondsAt,tickAt,changes:ticks,bpmAt:t=>bpms[index(ticks,t)],between:(a,b)=>secondsAt(b)-secondsAt(a)};
}

export function scheduleAutomation(bindings,timelines,clock,when,fromTick,endTick,{useCurves=true}={}){
  const owned=new Set();
  for(const binding of bindings){
    const effectiveWhen=when+(binding.latencySeconds||0);
    const lanes=binding.keys.map(key=>timelines.get(key));if(!lanes.some(Boolean))continue;
    binding.keys.forEach((key,i)=>{if(lanes[i])owned.add(key);});
    const breaks=new Set([fromTick,endTick]);
    for(const lane of lanes)if(lane)for(const t of lane.times)if(t>fromTick&&t<endTick)breaks.add(t);
    const times=[...breaks].sort((a,b)=>a-b),param=binding.param;
    // These parameters belong to this transport. Clear the whole former curve
    // so seeking inside an already started curve cannot overlap its replacement.
    // cancelAndHold truncates an active curve on supporting browsers. Firefox
    // versions without it can retain in-progress curves despite cancel(0);
    // live transport uses ordinary ramps on those implementations instead.
    if(useCurves&&typeof param.cancelAndHoldAtTime==='function')param.cancelAndHoldAtTime(0);
    param.cancelScheduledValues(0);
    const evaluate=(tick,left=false)=>binding.convert(lanes.map((lane,i)=>lane?.evaluate(tick,left)??binding.defaults[i]));
    for(let i=0;i<times.length-1;i++){
      const start=times[i],end=times[i+1],at=effectiveWhen+clock.between(fromTick,start),duration=effectiveWhen+clock.between(fromTick,end)-at;
      if(duration<=0)continue;
      const a=evaluate(start),b=evaluate(end,true),mid=evaluate((start+end)/2);
      if(Math.abs(a-b)<1e-10&&Math.abs(a-mid)<1e-10){param.setValueAtTime(a,at);continue;}
      const n=Math.max(16,Math.min(1024,Math.ceil(duration*240))),curve=new Float32Array(n);
      for(let j=0;j<n;j++){const tick=clock.tickAt(clock.secondsAt(start)+duration*j/(n-1));curve[j]=evaluate(tick,j===n-1);}
      // Separate curves by <= 0.1 microsecond: addition/subtraction roundoff
      // otherwise makes Chromium reject adjacent long automation segments.
      const curveDuration=duration-Math.min(1e-7,duration/2);
      if(useCurves)param.setValueCurveAtTime(curve,at,curveDuration);
      else{
        param.setValueAtTime(curve[0],at);
        for(let j=1;j<n;j++)param.linearRampToValueAtTime(curve[j],at+curveDuration*j/(n-1));
      }
    }
    param.setValueAtTime(evaluate(endTick),effectiveWhen+clock.between(fromTick,endTick));
  }
  return owned;
}

export const gainFromNormalized=v=>Math.expm1(Math.log(11)*clamp(v,0,1.25))/10;
export const normalizedFromGain=v=>Math.log1p(Math.max(0,v)*10)/Math.log(11);
export function automationTargets(project){
  const result=new Set();
  for(const lane of project.automation||[])if(lane.enabled!==false)for(const link of lane.links||[])if(link.target&&link.supported!==false)result.add(targetKey(link.target));
  for(const p of project.patterns)for(const lane of p.automation||[])if(lane.target&&lane.enabled!==false)result.add(targetKey(lane.target));
  return result;
}
