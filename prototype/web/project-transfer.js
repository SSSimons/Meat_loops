// Project interchange model. No host audio device, DOM or network dependencies.
import {automationSegments,compileAutomation,tempoClock,valueAt} from './automation.js';
import {validateOwnProject} from './project-schema.js';
import {sampleReferences} from './sampler.js';

const limit='Превышены ограничения формата проекта.';
export function projectClock(project,mode='song',patternId=project.patterns[0].id){
  return tempoClock(project,compileAutomation(automationSegments(project,mode,patternId)
    .filter(s=>s.target.scope==='tempo')));
}

// The whole project remains the source of Open. Audition and merge can
// instead use the notes of one pattern or all the clips in one Live scene.
export function previewSections(project){
  if(project.report?.format==='MIDI')return [];
  const sections=new Map();
  for(const c of project.clips){
    if(!Number.isSafeInteger(c.sceneIndex)||c.sceneIndex<0||c.sceneIndex>20000)continue;
    if(!sections.has(c.sceneIndex))sections.set(c.sceneIndex,{scene:c.sceneIndex,
      name:'▦ '+(c.sceneIndex+1)+' · '+String(c.sceneName||'Scene').slice(0,120)});
  }
  return [...sections.values()].sort((a,b)=>a.scene-b.scene).concat(
    project.patterns.filter(p=>p.notes.length).map(p=>({pattern:p.id,name:'PAT '+p.id+' · '+p.name})));
}

export function previewSection(project,section){
  if(!section)return project;
  if(section.pattern!=null){
    const patterns=project.patterns.filter(p=>p.id===section.pattern);
    if(!patterns.length)throw new Error(limit);
    return {...project,patterns,clips:[]};
  }
  const clips=project.clips.filter(c=>c.sceneIndex===section.scene);
  if(!clips.length)throw new Error(limit);
  const start=Math.min(...clips.map(c=>c.start));
  const refs=new Set(clips.filter(c=>c.kind==='pattern').map(c=>c.ref));
  const patterns=project.patterns.filter(p=>refs.has(p.id));
  if(!patterns.length)patterns.push({id:1,name:'Pattern 1',notes:[],length:project.ppq*4});
  return {...project,bpm:projectClock(project).bpmAt(start),patterns,
    clips:clips.map(c=>({...c,start:c.start-start}))};
}

// Build one timeline for the overview and audition. A file without a Playlist
// is previewed as consecutive patterns, without modifying its saved arrangement.
export function previewModel(project){
  let end=0;
  const clips=project.clips.length?project.clips:project.patterns.filter(p=>p.notes.length).map((p,i)=>{
    const start=end;
    end+=p.length;
    return {id:'preview-'+i,kind:'pattern',ref:p.id,start,length:p.length,track:0,offset:0};
  });
  const rows=new Map(project.channels.filter(c=>![3,5].includes(c.sourceType)&&!c.midiOut)
    .map(c=>[c.id,{channel:c,notes:0,audio:0,blocks:[],missing:0}]));
  const patterns=new Map();
  for(const p of project.patterns){
    const groups=new Map();
    for(const n of p.notes){
      const row=rows.get(n.channel);
      if(!row)continue;
      row.notes++;
      if(!groups.has(n.channel))groups.set(n.channel,[]);
      groups.get(n.channel).push(n);
    }
    patterns.set(p.id,{length:Math.max(project.ppq,p.length),groups});
  }
  const missingNames=[],audioIds=new Set(project.clips.filter(c=>c.kind==='audio').map(c=>c.ref));
  for(const {owner,sample} of sampleReferences(project)){
    if(!sample.sampleData&&!sample.sample?.url&&rows.has(owner.id)){
      const row=rows.get(owner.id);
      if(!row.notes&&!audioIds.has(owner.id))continue;
      row.missing++;
      missingNames.push(String(sample.sample?.name||sample.samplePath||owner.name).split(/[\\/]/).at(-1));
    }
  }
  let work=0;
  for(const clip of clips){
    end=Math.max(end,clip.start+clip.length);
    if(clip.kind==='audio'&&rows.has(clip.ref)){
      const row=rows.get(clip.ref);
      row.audio++;row.blocks.push({clip});
    }else if(clip.kind==='pattern'){
      const pat=patterns.get(clip.ref);
      if(!pat)continue;
      for(const [id,notes] of pat.groups){
        if(++work>500000)throw new Error(limit);
        rows.get(id).blocks.push({clip,notes,period:pat.length});
      }
    }
  }
  const tracks=[...rows.values()].filter(r=>r.notes||r.audio);
  const audition={...project,clips,loop:false};
  const clock=projectClock(audition);
  return {tracks,missingNames,clock,end,seconds:clock.secondsAt(end),audition};
}

// Unselected samples must not be fetched, decoded or reported as preview failures.
// Keep non-audio controller channels so they can still drive the selected voices.
export function auditionSelection(model,selected){
  const source=model.audition;
  const skip=new Set(model.tracks.filter(r=>!selected.has(r.channel.id)).map(r=>r.channel.id));
  const channels=source.channels.filter(c=>!skip.has(c.id)&&(c.kind!=='sample'||selected.has(c.id)));
  const ids=new Set(channels.map(c=>c.id));
  return {...source,report:structuredClone(source.report),
    channels:channels.map(c=>c.kind==='sample'?structuredClone(c):{...c}),
    patterns:source.patterns.map(p=>({...p,notes:p.notes.filter(n=>ids.has(n.channel))})),
    clips:source.clips.filter(c=>c.kind!=='audio'||ids.has(c.ref))};
}

function freeId(used,first){
  let next=first;
  return ()=>{while(used.has(next))next++;used.add(next);return next++;};
}

// Transfer musical material onto fresh Playlist rows. The destination owns
// the tempo map and mixer. Source insert numbers must not hit unrelated FX.
export function transferTracks(target,source,selected,{timing='beats',at=0,patternId}={}){
  if(!['beats','seconds'].includes(timing)||!Number.isFinite(at)||at<0)throw new Error(limit);
  const model=previewModel(source);
  const chosen=model.tracks.filter(r=>selected.has(r.channel.id));
  if(!chosen.length)throw new Error('Нет поддерживаемых нот.');
  if(target.channels.length+chosen.length>512)throw new Error(limit);
  const out=structuredClone(target);
  if(!out.clips.length){
    const p=out.patterns.find(p=>p.id===patternId)||out.patterns[0];
    if(p.notes.length)out.clips.push({kind:'pattern',id:crypto.randomUUID(),ref:p.id,track:0,start:0,offset:0,length:p.length});
  }
  const destination=projectClock(out);
  const origin=destination.secondsAt(at);
  const map=t=>Math.round(timing==='seconds'?destination.tickAt(origin+model.clock.secondsAt(t)):at+t*out.ppq/source.ppq);
  const varying=timing==='seconds'&&(model.clock.changes.length>1||destination.changes.length>1||
    source.patterns.some(p=>map(Math.max(source.ppq,p.length))-map(0)<out.ppq));
  const newChannel=freeId(new Set(out.channels.map(c=>c.id)),0);
  const newPattern=freeId(new Set(out.patterns.map(p=>p.id)),1);
  const ids=new Map(),parts=new Map(),rows=new Map();
  const firstRow=out.clips.reduce((v,c)=>Math.max(v,c.track+1),0);
  const sourcePatterns=new Map(source.patterns.map(p=>[p.id,p]));
  let count=out.patterns.reduce((n,p)=>n+p.notes.length,0),work=0,added=0;
  for(const {channel} of chosen){
    const c=structuredClone(channel);c.id=newChannel();c.mixerInsert=0;c.solo=false;
    ids.set(channel.id,c.id);out.channels.push(c);
  }
  let controlCount=0;
  function channelAutomation(p,clip,period,local){
    const result=[];
    for(const lane of p.automation||[]){
      if(++work>1000000)throw new Error(limit);
      if(!lane.points.length||lane.target?.scope!=='channel'||!ids.has(lane.target.id))continue;
      let points=[];
      if(!varying){
        controlCount+=lane.points.length;
        if(controlCount>100000)throw new Error(limit);
        points=lane.points.map(pt=>({...pt,tick:local(pt.tick)}));
      }else{
        // Split linear ramps at both clocks' tempo changes before remapping.
        const offset=clip.offset||0,end=offset+clip.length;
        const boundaries=new Set();
        for(const clock of [model.clock,destination]){
          if((work+=clock.changes.length)>1000000)throw new Error(limit);
          for(const tick of clock.changes){
            const t=clock===model.clock?tick:model.clock.tickAt(destination.secondsAt(tick)-origin);
            if(t>clip.start&&t<clip.start+clip.length)boundaries.add(t-clip.start+offset);
          }
        }
        for(let base=Math.floor(offset/period)*period;base<end;base+=period){
          if((work+=lane.points.length+boundaries.size+1)>1000000)throw new Error(limit);
          const a=Math.max(0,offset-base),b=Math.min(period,end-base);
          const cuts=new Set([a,b]);
          for(const t of boundaries)if(t>base+a&&t<base+b)cuts.add(t-base);
          for(const pt of lane.points)if(pt.tick>a&&pt.tick<b)cuts.add(pt.tick);
          const add=(tick,value,curve)=>{
            if(++controlCount>100000)throw new Error(limit);
            points.push({tick:local(base+tick-offset),value,curve});
          };
          let cursor=0;
          for(const t of [...cuts].sort((a,b)=>a-b)){
            while(cursor+1<lane.points.length&&lane.points[cursor+1].tick<=t)cursor++;
            const left=valueAt(lane.points,t,true),right=valueAt(lane.points,t);
            if(t>a&&left!==right)add(t,left,'hold');
            add(t,right,lane.points[cursor].curve==='hold'?'hold':'linear');
          }
        }
      }
      result.push({...lane,target:{...lane.target,id:ids.get(lane.target.id)},points});
    }
    return result;
  }
  function pattern(p,clip){
    if(!varying&&parts.has(p.id))return parts.get(p.id);
    const notes=[],period=Math.max(source.ppq,p.length);
    const local=t=>varying?map(clip.start+t)-map(clip.start):map(t)-map(0);
    for(const n of p.notes){
      if(++work>1000000)throw new Error(limit);
      if(!ids.has(n.channel))continue;
      const offset=clip.offset||0;
      const first=varying?Math.max(0,Math.floor((offset-n.start-n.length)/period)+1):0;
      const last=varying?Math.ceil((offset+clip.length-n.start)/period):1;
      for(let i=first;i<last;i++){
        if(++count>100000)throw new Error(limit);
        const t=varying?n.start+i*period-offset:n.start;
        const start=local(Math.max(0,t)),stop=local(varying?Math.min(clip.length,t+n.length):t+n.length);
        const note={...n,channel:ids.get(n.channel),start,length:Math.max(1,stop-start)};
        if(n.midiGate!=null)note.midiGate=Math.max(0,local(t+n.midiGate)-local(t));
        notes.push(note);
      }
    }
    const automation=channelAutomation(p,clip,period,local);
    if(!notes.length&&!automation.length){parts.set(p.id,null);return null;}
    if(out.patterns.length>=2048)throw new Error(limit);
    const id=newPattern(),copy={id,name:p.name,color:p.color,notes,automation,length:Math.max(1,local(varying?clip.length:p.length))};
    if(!varying){
      if(p.midi&&ids.has(p.midi.channel))copy.midi={channel:ids.get(p.midi.channel),
        controls:p.midi.controls.map(([tick,...data])=>[local(tick),...data])};
    }
    parts.set(p.id,id);out.patterns.push(copy);
    return id;
  }
  function place(clip){
    let ref;
    if(clip.kind==='pattern')ref=pattern(sourcePatterns.get(clip.ref),clip);
    else if(clip.kind==='audio')ref=ids.get(clip.ref);
    if(ref==null)return;
    if(!rows.has(clip.track))rows.set(clip.track,firstRow+rows.size);
    const track=rows.get(clip.track),start=map(clip.start);
    if(track>499||out.clips.length>=20000)throw new Error(limit);
    const offset=varying?0:map(clip.offset||0)-map(0);
    const copy={...clip,id:crypto.randomUUID(),ref,track,start,offset,length:Math.max(1,map(clip.start+clip.length)-start)};
    // In seconds mode a warped clip follows the source clock. Split where
    // either tempo changes so that every segment consumes the same audio.
    delete copy.sceneIndex;delete copy.sceneName;
    if(timing==='seconds'&&clip.sourceSecondsPerBeat){
      const cuts=new Set([clip.start,clip.start+clip.length]);
      for(const ticks of [model.clock.changes,destination.changes]){
        if((work+=ticks.length)>1000000)throw new Error(limit);
        for(const tick of ticks){
          const t=ticks===model.clock.changes?tick:model.clock.tickAt(destination.secondsAt(tick)-origin);
          if(t>clip.start&&t<clip.start+clip.length)cuts.add(t);
        }
      }
      const points=[...cuts].sort((a,b)=>a-b);
      const sourceAt=t=>(clip.sourceOffsetSeconds||0)+(t-clip.start)/source.ppq*clip.sourceSecondsPerBeat;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],length=map(b)-map(a);
        if(!length)continue;
        if(out.clips.length>=20000)throw new Error(limit);
        const segment={...copy,id:crypto.randomUUID(),start:map(a),length,offset:0,
          sourceOffsetSeconds:sourceAt(a),sourceEndSeconds:Math.min(clip.sourceEndSeconds??3600,sourceAt(b)),
          sourceSecondsPerBeat:(sourceAt(b)-sourceAt(a))*out.ppq/length};
        if(segment.sourceEndSeconds<=segment.sourceOffsetSeconds)break;
        delete segment.sourcePlaylist;
        out.clips.push(segment);added++;
      }
      return;
    }
    delete copy.sourcePlaylist;
    out.clips.push(copy);added++;
  }
  for(const clip of model.audition.clips)place(clip);
  // Preserve unplaced Session / PAT notes in the pattern picker.
  for(const p of source.patterns)if(!parts.has(p.id)){
    const c={kind:'pattern',ref:p.id,start:0,length:p.length,offset:0,track:0};
    pattern(p,c);
  }
  if(!added&&out.patterns.length===target.patterns.length)throw new Error('Нет поддерживаемых нот.');
  const missing=sampleReferences(out).filter(({sample})=>!sample.sampleData&&!sample.sample?.url);
  if(missing.length){
    out.report??={warnings:[]};
    out.report.samples={resolved:sampleReferences(out).length-missing.length,missing:missing.length,missingNames:missing.map(m=>m.sample.sample?.name||m.name)};
  }
  return {project:validateOwnProject(out),firstRow,added,channel:ids.values().next().value,pattern:out.patterns[target.patterns.length]?.id};
}
