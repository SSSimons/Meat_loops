import {articulate} from './articulation.js';
import {automationSegments,compileAutomation,tempoClock} from './automation.js';
import {keplerArpeggioEvents,normalizeKeplerArpeggiator} from './kepler-model.js';
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const noteName = key => ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((key%12)+12)%12] + Math.floor(key/12);
export const frequency = key => 440 * 2 ** ((key - 69) / 12);
export const ticksToSeconds = (ticks, project) => ticks / project.ppq * 60 / project.bpm;

export function planProject(project, mode='pattern', patternId=1) {
  let events=[];
  const channels = new Map(project.channels.map(c => [c.id,c]));
  const patterns = new Map(project.patterns.map(p => [p.id,p]));
  const articulated=new Map();
  let work=0;
  function addPattern(pattern, start, length, offset=0) {
    const natural=Math.max(project.ppq,pattern.length);
    if(![natural,start,length,offset].every(Number.isFinite)||natural<=0||offset<0||offset>project.ppq*100000)throw new Error('Некорректная длина или смещение клипа.');
    // Jump directly to repeats intersecting the clip, including long note tails.
    // Bound examined notes too: silent/empty repeats must not freeze the page.
    if(!articulated.has(pattern.id))articulated.set(pattern.id,articulate(pattern.notes,channels,project.ppq));
    for(const note of articulated.get(pattern.id)) {
      if(++work>1000000)throw new Error('Слишком сложная аранжировка для одного прохода.');
      if(note.velocity<=0||!channels.has(note.channel))continue;
      const first=Math.max(0,Math.floor((offset-note.start-note.length)/natural)+1);
      const last=Math.min(Math.ceil((length+offset)/natural)-1,Math.ceil((length+offset-note.start)/natural)-1);
      for(let iteration=first;iteration<=last;iteration++) {
        const relative=iteration*natural+note.start-offset;
        if(relative>=length || relative+note.length<=0) continue;
        const cut=Math.max(0,-relative);
        const duration=Math.min(note.length-cut,length-Math.max(0,relative));
        if(duration<=0 || note.velocity<=0) continue;
        events.push({...note,type:'note',tick:start+Math.max(0,relative),duration,offsetTicks:cut,clipEnd:start+length,expressionOrigin:note.start});
        if(events.length>200000) throw new Error('Слишком много событий для одного прохода воспроизведения.');
      }
    }
  }
  let end=0;
  if(mode==='song' && project.clips.length) {
    for(const clip of project.clips) {
      end=Math.max(end,clip.start+clip.length);
      if(clip.muted===true)continue;
      if(clip.kind==='pattern' && patterns.has(clip.ref)) addPattern(patterns.get(clip.ref),clip.start,clip.length,clip.offset||0);
      if(clip.kind==='audio' && channels.has(clip.ref)) events.push({type:'audio',channel:clip.ref,tick:clip.start,duration:clip.length,key:channels.get(clip.ref).rootKey??60,velocity:100,pan:0,offsetTicks:0,clipEnd:clip.start+clip.length,sourceOffsetSeconds:clip.sourceOffsetSeconds??0,...(clip.sourceEndSeconds!=null?{sourceEndSeconds:clip.sourceEndSeconds}:{}),audioGain:clip.audioGain??1,fadeInSeconds:clip.fadeInSeconds??0,fadeOutSeconds:clip.fadeOutSeconds??0});
    }
  } else {
    const pattern=patterns.get(patternId)||project.patterns[0];
    if(pattern) {end=pattern.length;addPattern(pattern,0,pattern.length);}
  }
  const arpeggiators=new Map();
  for(const [id,channel] of channels){
    const arp=channel.instrument?.engine==='kepler'&&channel.instrument.keplerPatch?.arpeggiator;
    if(channel.kind==='synth'&&arp)arpeggiators.set(id,{arp:normalizeKeplerArpeggiator(arp),notes:[]});
  }
  if(arpeggiators.size){
    events=events.filter(event=>{
      const arpeggiator=arpeggiators.get(event.channel);
      if(event.type!=='note'||!arpeggiator)return true;
      arpeggiator.notes.push(event);
      return false;
    });
    let clock;
    for(const {arp,notes} of arpeggiators.values()){
      if(!notes.length)continue;
      if(!arp.sync)clock??=tempoClock(project,compileAutomation(automationSegments(project,mode,patternId)));
      const generated=keplerArpeggioEvents(notes,arp,project.ppq,clock,200000-events.length);
      for(const event of generated)events.push(event);
    }
  }
  events.sort((a,b)=>a.tick-b.tick || a.channel-b.channel);
  const plan={events,end:Math.max(project.ppq*4,end)};
  if(project.channels.some(channel=>channel.midiOut))plan.midiHarmony=compileMidiHarmony(channels,events);
  return plan;
}

export function compileMidiHarmony(channels,events) {
  const ports=new Map();
  for(const event of events){
    const channel=channels.get(event.channel),port=channel?.midiOut?.port;
    if(port==null||channel.muted||event.type!=='note'||event.velocity<=0||event.key>127)continue;
    if(!ports.has(port))ports.set(port,[]);
    ports.get(port).push([event.tick,event.key,1],[event.tick+event.duration,event.key,-1]);
  }
  for(const [port,edges] of ports){
    edges.sort((a,b)=>a[0]-b[0]);
    const held=new Uint32Array(128),timeline=[];
    let previous=[-1,-1,-1,-1];
    for(let i=0;i<edges.length;){
      const tick=edges[i][0];
      do{
        const [,key,delta]=edges[i++];
        held[key]+=delta;
      }while(i<edges.length&&edges[i][0]===tick);
      const notes=[];
      for(let key=127;key>=0&&notes.length<4;key--)if(held[key])notes.push(key);
      while(notes.length<4)notes.push(-1);
      if(notes.some((note,index)=>note!==previous[index]))timeline.push({tick,notes});
      previous=notes;
    }
    ports.set(port,timeline);
  }
  return ports;
}

export function audibleChannels(project) {
  const solo=project.channels.some(c=>c.solo);
  return new Set(project.channels.filter(c=>!c.muted && (!solo||c.solo)).map(c=>c.id));
}

export {encodeWav} from './wav-export.js';
