// Independent Live Set interchange subset. No donor project, device state,
// host IDs or private sample paths. Coordinates are quarter notes or seconds.
import {collectArrangement,tooLarge} from './project-exchange.js';
import {embedAudio} from './dawproject-audio.js';
import {packEntries} from './dawproject-zip.js';

const escape=s=>String(s).replace(/[\x00-\x1f\ud800-\udfff\ufffe\uffff]/gu,' ').replaceAll('&','&amp;')
  .replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const node=(tag,body)=>'<'+tag+'>'+body+'</'+tag+'>';
const val=(tag,value)=>'<'+tag+' Value="'+escape(value)+'"/>';
const manual=(tag,v)=>node(tag,val('Manual',v));
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

function notesXML(notes){
  const keys=new Map();let id=0;
  for(const n of notes){
    if(!keys.has(n.key))keys.set(n.key,[]);
    keys.get(n.key).push('<MidiNoteEvent Time="'+n.time+'" Duration="'+n.duration+'" Velocity="'+
      clamp(Math.round(n.velocity*128),1,127)+'" OffVelocity="64" IsEnabled="true" NoteId="'+id+++'" Probability="1"/>');
  }
  const tracks=[...keys].map(([key,events],i)=>'<KeyTrack Id="'+i+'">'+node('Notes',events.join(''))+
    val('MidiKey',key)+'</KeyTrack>');
  return node('Notes',node('KeyTracks',tracks.join(''))+'<PerNoteEventStore><EventLists/></PerNoteEventStore>'+
    node('NoteIdGenerator',val('NextId',id)));
}

function audioXML(c){
  const a=c.audio;
  const file=val('RelativePathType',3)+val('RelativePath',a.path)+val('Path','')+val('Type',2);
  const pitch=Math.round(1200*Math.log2(c.audioRate||1));
  let xml=val('WarpMode',3)+val('PitchCoarse',Math.trunc(pitch/100))+val('PitchFine',pitch%100)+
    val('SampleVolume',1)+node('SampleRef',node('FileRef',file)+val('DefaultDuration',Math.round(a.rate*a.duration))+
      val('DefaultSampleRate',a.rate));
  if(c.sourceSecondsPerBeat){
    const end=c.offset+c.duration*c.sourceSecondsPerBeat;
    xml+=node('WarpMarkers','<WarpMarker Id="0" SecTime="'+c.offset+'" BeatTime="0"/>'+
      '<WarpMarker Id="1" SecTime="'+end+'" BeatTime="'+c.duration+'"/>');
  }
  return xml;
}

function clipXML(c,id){
  const tag=c.audio?'AudioClip':'MidiClip',warped=!!c.sourceSecondsPerBeat;
  const start=warped?0:c.audio?c.offset:0;
  const end=c.audio?(warped?c.duration:c.audio.duration):c.period;
  const loop=val('LoopStart',start)+val('LoopEnd',end)+val('StartRelative',c.audio?0:c.offset)+
    val('LoopOn',!c.audio)+val('OutMarker',end)+val('HiddenLoopStart',start)+val('HiddenLoopEnd',end);
  return '<'+tag+' Id="'+id+'" Time="'+c.time+'">'+val('CurrentStart',c.time)+val('CurrentEnd',c.time+c.duration)+
    node('Loop',loop)+val('Name',c.name)+val('Color',16)+val('Disabled',!!c.muted)+val('IsWarped',!c.audio||warped)+
    (c.audio?audioXML(c):notesXML(c.notes))+'</'+tag+'>';
}

function tempoEnvelope(data){
  if(!data.tempo?.length)return '';
  let last=data.bpm;
  const events=[];
  const point=(time,bpm)=>events.push('<FloatEvent Id="'+events.length+'" Time="'+time+'" Value="'+bpm+'"/>');
  point(-63072000,last);
  for(const change of data.tempo){
    if(change.time>0)point(change.time,last);
    point(change.time,change.bpm);last=change.bpm;
  }
  return node('AutomationEnvelopes',node('Envelopes','<AutomationEnvelope Id="0">'+
    node('EnvelopeTarget',val('PointeeId',8))+node('Automation',node('Events',events.join('')))+
    '</AutomationEnvelope>'));
}

export function liveXml(data,version=12){
  if(![11,12].includes(version))throw new Error('ALS · 11 / 12');
  const main=version===11?'Master':'Main';
  let pointer=100,seq=0;
  const mixer=(s,master=false)=>node('Mixer','<Pointee Id="'+pointer+++'"/>'+manual('On',true)+
    manual('Speaker',!s.muted)+manual('Pan',s.pan??0)+manual('Volume',s.volume??1)+
    (master?node('Tempo',val('Manual',data.bpm)+'<AutomationTarget Id="8"/>'):''));
  const tracks=[];
  const groups=new Map((data.groups||[]).map((g,i)=>[g.id,i+1]));
  const track=(tag,id,t,parent,content='')=>{
    const group=groups.get(parent)??-1;
    const label=node('Name',val('EffectiveName',t.name)+val('UserName',t.name));
    const route=node('AudioOutputRouting',val('Target','AudioOut/'+(group<0?main:'GroupTrack')));
    tracks.push('<'+tag+' Id="'+id+'">'+label+val('Color',16)+val('TrackGroupId',group)+
      node('DeviceChain',route+mixer(t)+content+'<DeviceChain><Devices/></DeviceChain>')+'</'+tag+'>');
  };
  for(const g of data.groups||[])track('GroupTrack',groups.get(g.id),g,g.parent);
  for(const [i,t] of data.tracks.entries()){
    const events=t.clips.map(c=>clipXML(c,seq++)).join('');
    const clips=node(t.audio?'Sample':'ClipTimeable',node('ArrangerAutomation',node('Events',events)));
    track(t.audio?'AudioTrack':'MidiTrack',groups.size+1+i,t,t.mixerInsert,
      node('MainSequencer',manual('On',true)+'<Pointee Id="'+pointer+++'"/><ClipSlotList/>'+clips));
  }
  const master=node(main+'Track',tempoEnvelope(data)+node('DeviceChain',mixer({},true)+'<DeviceChain><Devices/></DeviceChain>'));
  const minor=version===11?'11.0_11300':'12.0_12402';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<Ableton MajorVersion="5" MinorVersion="'+minor+
    '" Creator="Meat Loops" SchemaChangeCount="'+(version===11?7:5)+'">'+
    node('LiveSet',val('NextPointeeId',pointer)+val('OverwriteProtectionNumber',2816)+node('Tracks',tracks.join(''))+
      master+'<Scenes/><Transport><CurrentTime Value="0"/></Transport><GroovePool><Grooves/></GroovePool>')+'</Ableton>';
}

export async function exportAls(project,mode,patternId,version=12,bundle=false){
  let data=collectArrangement(project,mode,patternId,bundle);
  if(bundle&&mode==='song')data=await embedAudio(data,project);
  const inserts=new Map((project.mixer?.inserts||[]).map(s=>[s.id,s]));
  const groups=new Map();
  for(const t of data.tracks){
    let id=t.mixerInsert;
    while(id&&inserts.has(id)&&!groups.has(id)){
      const spec=inserts.get(id),route=spec.routes?.find(r=>r.kind!=='sidechain');
      const parent=route?.to??0;
      groups.set(id,{id,name:spec.name||'Group '+id,volume:spec.volume,pan:spec.pan,muted:spec.enabled===false,parent});
      id=parent;
    }
  }
  for(const g of groups.values()){
    const seen=new Set([g.id]);
    let at=g.parent;
    while(groups.has(at)){
      if(seen.has(at)){g.parent=0;break;}
      seen.add(at);at=groups.get(at).parent;
    }
  }
  data.groups=[...groups.values()];
  if(data.tracks.reduce((n,t)=>n+t.clips.length,0)>2048)throw new Error(tooLarge);
  const plain=new Blob([liveXml(data,version)],{type:'application/xml'});
  if(plain.size>32*1024*1024)throw new Error(tooLarge);
  const file=await new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  if(!bundle)return file;
  const entries=[['Project.als',new Uint8Array(await file.arrayBuffer()),32*1024*1024]];
  for(const [path,bytes] of data.media||[])entries.push([path,bytes,40*1024*1024]);
  return packEntries(entries);
}
