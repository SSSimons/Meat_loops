import {automationSegments,compileAutomation,tempoClock,valueAt,targetKey} from './automation.js';
// Portable interchange subset. Positions and durations are quarter notes,
// velocity is normalized, gain is linear. No file, device or DOM dependencies.
export const limits={tracks:500,clips:2048,notes:100000,beats:100000};
export const noNotes='Нет поддерживаемых нот.';
export const tooLarge='Превышены ограничения формата проекта.';
export const losses='Ноты, клипы, ступенчатый темп и уровни каналов. Без аудио, инструментов и эффектов.';

export function collectArrangement(project,mode,patternId,includeAudio=false){
  const ppq=project.ppq;
  const patterns=new Map(project.patterns.map(p=>[p.id,p]));
  const selected=patterns.get(patternId)||project.patterns[0];
  const song=mode==='song'&&project.clips.length>0;
  const source=song?project.clips:[{kind:'pattern',ref:selected.id,start:0,length:selected.length}];
  const groups=new Map(),byChannel=new Map();
  let notes=0,clips=0,skipped=0,audio=0;
  for(const clip of source){
    if(clip.kind==='audio')audio++;
    if(clip.kind!=='pattern')continue;
    const pattern=patterns.get(clip.ref);
    if(!pattern)continue;
    if(!groups.has(pattern)){
      const parts=new Map();
      let ignored=0;
      for(const n of pattern.notes){
        if(n.slide||(n.flags&8)||n.key>127){ignored++;continue;}
        if(!parts.has(n.channel))parts.set(n.channel,[]);
        parts.get(n.channel).push({time:n.start/ppq,duration:n.length/ppq,key:n.key,velocity:n.velocity/128});
      }
      groups.set(pattern,{parts,ignored});
    }
    const {parts,ignored}=groups.get(pattern);
    skipped+=ignored;
    for(const [id,part] of parts){
      notes+=part.length;
      if(++clips>limits.clips||notes>limits.notes)throw new Error(tooLarge);
      if(!byChannel.has(id))byChannel.set(id,[]);
      const period=Math.max(1,pattern.length/ppq),offset=((clip.offset||0)%Math.max(ppq,pattern.length))/ppq;
      byChannel.get(id).push({name:pattern.name,time:clip.start/ppq,duration:clip.length/ppq,
        offset,period,muted:!!clip.muted,notes:part});
    }
  }
  if(!notes&&!(audio&&includeAudio))throw new Error(noNotes);
  if(byChannel.size>limits.tracks)throw new Error(tooLarge);
  const sources=project.channels.filter(c=>byChannel.has(c.id));
  const tracks=sources.map(c=>({
    name:c.name,color:c.color,mixerInsert:c.mixerInsert??0,volume:c.volume??1,pan:c.pan??0,muted:!!c.muted,clips:byChannel.get(c.id)
  }));
  const segments=automationSegments({...project,clips:project.clips||[]},mode,patternId);
  const compiled=compileAutomation(segments.filter(s=>s.target.scope==='tempo'||
    (s.target.scope==='channel'&&byChannel.has(s.target.id)&&['volume','pan'].includes(s.target.parameter))));
  const complex=new Set(segments.filter(s=>compiled.has(s.key)&&s.points.some(p=>p.curve==='curve'||p.curve==='flCurve')).map(s=>s.key));
  let budget=100000;
  for(const [i,track] of tracks.entries()){
    for(const parameter of ['volume','pan']){
      const key=targetKey({scope:'channel',id:sources[i].id,parameter}),lane=compiled.get(key);
      if(!lane||complex.has(key))continue;
      const fallback=parameter==='volume'?track.volume:(track.pan+1)/2;
      const points=[];
      const times=[0,...lane.times.filter(t=>t>0)];
      if((budget-=times.length)<0)throw new Error(tooLarge);
      for(const [j,t] of times.entries()){
        const value=lane.evaluate(t)??fallback;
        const end=times[j+1];
        const left=end===undefined?value:lane.evaluate(end,true)??fallback;
        const curve=left===value?'hold':'linear';
        // At a loop boundary keep both the ramp endpoint and the following reset.
        if(curve==='linear'&&lane.evaluate(end)!==left){
          if(--budget<0)throw new Error(tooLarge);
          points.push({time:t/ppq,value,curve},{time:end/ppq,value:left,curve:'hold'});
          continue;
        }
        points.push({time:t/ppq,value,curve});
      }
      (track.controls??=[]).push({parameter,points});
    }
  }
  const tempo=[];
  if(segments.some(s=>s.target.scope==='tempo')){
    const clock=tempoClock(project,compiled);
    for(const tick of clock.changes){
      const bpm=clock.bpmAt(tick);
      if(bpm!==(tempo.at(-1)?.bpm??project.bpm))tempo.push({time:tick/ppq,bpm});
      if(tempo.length+1>budget||tick/ppq>limits.beats)throw new Error(tooLarge);
    }
  }
  return {name:project.name,bpm:project.bpm,tracks,...(tempo.length?{tempo}:{}),stats:{notes,clips,skipped,audio}};
}

// DAWproject stores positions as beats. Choose an editor grid which can
// represent both clip and note offsets exactly before adding them together.
// 9600 alone would round the two offsets independently on e.g. a 72 PPQ grid.
function importResolution(tracks,tempo=[]){
  for(let ppq=9600;ppq>=96;ppq-=96){
    const fits=value=>Math.abs(value*ppq-Math.round(value*ppq))<1e-6;
    if(tempo.every(p=>fits(p.time))&&tracks.every(track=>track.clips.every(c=>
      fits(c.time)&&fits(c.duration)&&fits(c.offset)&&fits(c.period)&&
      c.notes.every(n=>fits(n.time)&&fits(n.duration)))))return ppq;
  }
  return 9600;
}

export function toStudioProject(arrangement,source){
  const ppq=importResolution(arrangement.tracks,arrangement.tempo),tick=x=>Math.round(x*ppq);
  const channels=[],patterns=[],clips=[],automation=[];
  const warnings=arrangement.audio?.length?['DAWproject · WAV · 4/4 · BPM']: [losses];
  if(arrangement.tracks.length)warnings.push('Для нот выбран Glass FM.');
  for(const [key,value] of Object.entries(arrangement.omitted||{})){
    if(value)warnings.push(key+' × '+value);
  }
  for(const track of arrangement.tracks){
    if(!track.clips.length)continue;
    const id=channels.length;
    channels.push({id,name:track.name,color:track.color,kind:'synth',instrument:{preset:'glass-fm'},
      volume:track.volume,pan:track.pan,muted:track.muted,rootKey:60,mixerInsert:0});
    for(const {parameter,points} of track.controls||[]){
      const events=points.map(p=>({tick:tick(p.time),value:p.value,curve:p.curve}));
      if(events[0].tick>0)events.unshift({tick:0,value:parameter==='volume'?track.volume:(track.pan+1)/2,curve:'hold'});
      automation.push({name:track.name+' · '+parameter,target:{scope:'channel',id,parameter},points:events,enabled:true});
    }
    for(const clip of track.clips){
      const ref=patterns.length+1;
      const notes=clip.notes.map(n=>({channel:id,start:tick(n.time),length:Math.max(1,tick(n.duration)),
        key:n.key,velocity:Math.round(n.velocity*128),pan:0,finePitch:120,flags:0}));
      const offset=tick(clip.offset),length=Math.max(1,tick(clip.duration));
      const natural=clip.period?tick(clip.period):Math.max(ppq,offset+length);
      patterns.push({id:ref,name:clip.name||track.name,length:natural,notes});
      clips.push({id:'dp'+ref,kind:'pattern',ref,start:tick(clip.time),track:id,length,offset,muted:clip.muted});
    }
  }
  for(const a of arrangement.audio||[]){
    const id=channels.length;
    channels.push({id,name:a.name,kind:'sample',sampleData:a.data,volume:a.volume,pan:a.pan,
      muted:a.muted,color:a.color,rootKey:60,mixerInsert:0});
    for(const c of a.clips){
      clips.push({id:'wav'+clips.length,track:id,ref:id,kind:'audio',start:tick(c.time),length:Math.max(1,tick(c.duration)),
        offset:0,sourceOffsetSeconds:c.offset,fadeInSeconds:c.fadeIn,fadeOutSeconds:c.fadeOut,muted:c.muted});
    }
  }
  if(arrangement.tempo?.length){
    const points=arrangement.tempo.map(p=>({tick:tick(p.time),value:p.bpm,curve:'hold'}));
    if(points[0].tick>0)points.unshift({tick:0,value:arrangement.bpm,curve:'hold'});
    automation.push({name:'BPM',target:{scope:'tempo',parameter:'bpm'},points,enabled:true});
  }
  if(automation.length&&clips.length){
    if(patterns.length>=2048||clips.length>=20000||automation.reduce((n,a)=>n+a.points.length,0)>100000)throw new Error(tooLarge);
    const ref=patterns.length+1,length=Math.max(ppq,...clips.map(c=>c.start+c.length));
    if(length>limits.beats*ppq)throw new Error(tooLarge);
    patterns.push({id:ref,name:'Automation',length,notes:[],automation});
    clips.push({id:'dp-tempo',kind:'pattern',ref,start:0,track:Math.min(499,channels.length),length,offset:0,muted:false});
  }
  if(!patterns.length){
    if(!clips.length)throw new Error(noNotes);
    patterns.push({id:1,name:'Pattern 1',length:ppq*4,notes:[]});
  }
  return {schema:'vital-project-v1',name:arrangement.name,bpm:arrangement.bpm,ppq,channels,patterns,clips,
    report:{format:'DAWproject',version:'1.0',source,warnings}};
}

// DAWproject clip times are beats, source windows and fades are seconds.
export function arrangementClock({bpm,tempo=[]}){
  const events=tempo.map(p=>({tick:p.time,value:p.bpm,curve:'hold'}));
  if(!events.length||events[0].tick>0)events.unshift({tick:0,value:bpm,curve:'hold'});
  const lane={target:{scope:'tempo'},times:events.map(p=>p.tick),evaluate:t=>valueAt(events,t)};
  return tempoClock({bpm,ppq:1},new Map([['tempo',lane]]));
}
