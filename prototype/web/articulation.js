const keyOf=n=>n.key+((n.finePitch??120)-120)/10;
export function portamentoTicks(channel,ppq){
  if(Number.isFinite(channel.portamentoTicks))return Math.max(0,Math.min(ppq*8,channel.portamentoTicks));
  return channel.polyphony?.slideRaw===0?0:channel.polyphony?.slideRaw===1660?ppq*2:ppq/8;
}
export function expressionAt(points,tick){
  let a=points[0];for(let i=1;i<points.length;i++){
    const b=points[i];if(b.tick>tick){const u=Math.max(0,Math.min(1,(tick-a.tick)/(b.tick-a.tick)));return {pitch:a.pitch+(b.pitch-a.pitch)*u,velocity:a.velocity+(b.velocity-a.velocity)*u,pan:a.pan+(b.pan-a.pan)*u};}a=b;
  }return {pitch:a.pitch,velocity:a.velocity,pan:a.pan};
}
export function expressionForTempo(event,clock){
  const points=event.expression;if(!points?.length||!clock?.changes?.length)return points;
  const origin=event.expressionOrigin??event.tick,sourceTick=event.tick-(event.offsetTicks||0),extra=[];
  for(const tick of clock.changes){const local=origin+tick-sourceTick;
    if(local>points[0].tick&&local<points.at(-1).tick&&!points.some(p=>p.tick===local))extra.push({tick:local,...expressionAt(points,local)});}
  return extra.length?[...points,...extra].sort((a,b)=>a.tick-b.tick):points;
}
export function articulate(notes,channels,ppq){
  const result=[],groups=new Map();let work=0;
  const ordered=[...notes].sort((a,b)=>a.start-b.start||Number(!!(a.slide||(a.flags&8)))-Number(!!(b.slide||(b.flags&8))));
  for(const note of ordered){
    const group=`${note.channel}:${note.colorGroup??0}`;let voices=groups.get(group);if(!voices){voices=[];groups.set(group,voices);}
    const channel=channels.get(note.channel)||{},slide=note.slide===true||!!(note.flags&8);
    if(!slide&&note.velocity<=0)continue;
    if(slide){
      const active=voices.filter(n=>n.start<=note.start&&n.start+n.length>note.start);
      work+=voices.length;if(work>2000000)throw new Error('Слишком сложные slide-группы.');
      if(!active.length)continue;
      const reference=Math.max(...active.map(n=>expressionAt(n.expression,note.start).pitch)),delta=keyOf(note)-reference;
      for(const voice of active){const at=expressionAt(voice.expression,note.start);
        voice.expression=voice.expression.filter(p=>p.tick<note.start);
        voice.expression.push({...at,tick:note.start},{tick:note.start+note.length,pitch:at.pitch+delta,velocity:note.velocity,pan:note.pan||0});
      }
      continue;
    }
    const n={...note,expression:[{tick:note.start,pitch:keyOf(note),velocity:note.velocity,pan:note.pan||0}]},previous=voices.at(-1);
    const porta=!!channel.polyphony?.portamento!==!!note.portamento;
    if(porta&&previous&&previous.start+previous.length>=note.start){
      const ticks=portamentoTicks(channel,ppq);
      if(ticks){n.expression[0].pitch=expressionAt(previous.expression,note.start).pitch;
        n.expression.push({tick:note.start+ticks,pitch:keyOf(note),velocity:note.velocity,pan:note.pan||0});}
    }
    if(channel.polyphony?.mono){for(const old of voices)if(old.start+old.length>note.start){old.length=Math.max(0,note.start-old.start);old.forcedGate=true;}}
    voices.push(n);result.push(n);
  }
  return result.filter(n=>n.length>0);
}

// Automate pitch in cents through a dedicated detune input. Synth fine tune,
// unison and FM tuning remain independent from the shared note bend signal.
export function scheduleExpression(context,expression,event,when,elapsed,gateSeconds,paramPitch,paramGain,paramPan,clock,project){
  if(!expression?.length)return;
  const originalTick=event.expressionOrigin??event.tick-(event.offsetTicks||0),startTick=clock?clock.tickAt(clock.secondsAt(event.tick)+elapsed):event.tick+elapsed*project.bpm/60*project.ppq;
  const localStart=originalTick+(startTick-event.tick)+(event.offsetTicks||0),base=keyOf(event);
  const at=expressionAt(expression,localStart);
  paramPitch.setValueAtTime((at.pitch-base)*100,when);paramGain.setValueAtTime(at.velocity/100,when);paramPan.setValueAtTime(at.pan,when);
  for(const p of expression){
    if(p.tick<=localStart)continue;
    const globalTick=startTick+p.tick-localStart;
    const time=when+(clock?clock.between(startTick,globalTick):(p.tick-localStart)/project.ppq*60/project.bpm);if(time>when+gateSeconds)break;
    paramPitch.linearRampToValueAtTime((p.pitch-base)*100,time);paramGain.linearRampToValueAtTime(p.velocity/100,time);paramPan.linearRampToValueAtTime(p.pan,time);
  }
  // A slide cut by note-off must still reach its partial interpolated value.
  const endTick=clock?clock.tickAt(clock.secondsAt(startTick)+gateSeconds):startTick+gateSeconds*project.bpm/60*project.ppq;
  const end=expressionAt(expression,localStart+endTick-startTick);
  paramPitch.linearRampToValueAtTime((end.pitch-base)*100,when+gateSeconds);paramGain.linearRampToValueAtTime(end.velocity/100,when+gateSeconds);paramPan.linearRampToValueAtTime(end.pan,when+gateSeconds);
}

export function pitchMotion(points,baseKey,rootKey,cents,elapsed,available,gateEnd=Infinity){
  // points are {time,pitch} in seconds from original note-on. Integrate the
  // exponential playback rate exactly for each linear-in-semitones segment.
  const rate=pitch=>2**((pitch-rootKey)/12+cents/1200),rows=points?.length?points:[{time:0,pitch:baseKey}];
  const pitchAt=time=>{
    let a=rows[0];for(let i=1;i<rows.length;i++){const b=rows[i];if(b.time>time){const u=(time-a.time)/(b.time-a.time);return a.pitch+(b.pitch-a.pitch)*Math.max(0,Math.min(1,u));}a=b;}return a.pitch;
  };
  const marks=[0,...rows.map(p=>p.time).filter(t=>t>0&&t<gateEnd),...(Number.isFinite(gateEnd)?[gateEnd]:[])].sort((a,b)=>a-b);
  const pitch=time=>pitchAt(Math.min(time,gateEnd));
  const integral=(start,end)=>{
    let total=0;const times=[start,...marks.filter(t=>t>start&&t<end),end];
    for(let i=0;i<times.length-1;i++){const a=times[i],b=times[i+1],r=rate(pitch(a)),k=(Math.log(rate(pitch(b)))-Math.log(r))/(b-a);
      if(b>a)total+=Math.abs(k)<1e-10?r*(b-a):r*Math.expm1(k*(b-a))/k;}
    return total;
  };
  const consumed=integral(0,elapsed);let remaining=Math.max(0,available-consumed),time=elapsed;
  for(const end of [...marks.filter(t=>t>elapsed),Infinity]){
    const r=rate(pitch(time)),span=end-time,k=Number.isFinite(end)?(Math.log(rate(pitch(end)))-Math.log(r))/span:0;
    const full=Number.isFinite(end)?integral(time,end):Infinity;
    if(remaining<=full){const dt=Math.abs(k)<1e-10?remaining/r:Math.log1p(remaining*k/r)/k;return {consumed,remainingSeconds:Math.max(0,time-elapsed+dt)};}
    remaining-=full;time=end;
  }
}
