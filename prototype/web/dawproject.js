import {wavInfo,asWavUrl} from './dawproject-audio.js';
import {packDocuments,readDocuments} from './dawproject-zip.js';
import {arrangementClock,limits,tooLarge,toStudioProject} from './project-exchange.js';

const preamble='<?xml version="1.0" encoding="UTF-8"?>';
const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const esc=value=>String(value??'').replace(/[\x00-\x1f\ud800-\udfff\ufffe\uffff]/gu,' ').replace(/[&<>"']/g,c=>entities[c]);

export function writeDocuments(arrangement,version){
  const xml=[preamble,'<Project version="1.0"><Application name="Meat Loops" version="'+esc(version)+'"/>',
    '<Transport><Tempo id="tempo" unit="bpm" value="'+arrangement.bpm+'"/><TimeSignature id="meter" numerator="4" denominator="4"/></Transport><Structure>'];
  const lanes=['<Arrangement id="arr"><Lanes timeUnit="beats" id="lanes">'];
  let seq=0;
  for(const [i,t] of arrangement.tracks.entries()){
    xml.push('<Track id="t'+i+'" name="'+esc(t.name)+'" color="'+esc(t.color||'#b6d58b')+'" contentType="'+(t.audio?'audio':'notes')+'" loaded="true">',
      '<Channel id="ch'+i+'" audioChannels="2" role="regular" destination="master">',
      '<Mute id="m'+i+'" value="'+t.muted+'"/><Pan id="p'+i+'" unit="normalized" min="0" max="1" value="'+((t.pan+1)/2)+'"/>',
      '<Volume id="v'+i+'" unit="linear" min="0" max="2" value="'+t.volume+'"/></Channel></Track>');
    lanes.push('<Lanes id="l'+i+'" track="t'+i+'"><Clips id="c'+i+'">');
    for(const c of t.clips){
      if(c.audio){
        const {channels,rate,duration,path}=c.audio;
        lanes.push('<Clip name="'+esc(c.name)+'" time="'+c.time+'" duration="'+c.duration+'" contentTimeUnit="seconds" playStart="'+c.offset+'" enable="'+!c.muted+
          '" fadeTimeUnit="seconds" fadeInTime="'+c.fadeIn+'" fadeOutTime="'+c.fadeOut+'"><Audio id="a'+seq+++'" channels="'+channels+
          '" sampleRate="'+rate+'" duration="'+duration+'"><File path="'+esc(path)+'" external="false"/></Audio></Clip>');
        continue;
      }
      const loop=c.period?' loopStart="0" loopEnd="'+c.period+'"':'';
      lanes.push('<Clip name="'+esc(c.name)+'" time="'+c.time+'" duration="'+c.duration+'" playStart="'+c.offset+'" enable="'+!c.muted+'"'+loop+'><Notes id="n'+seq+++'">');
      for(const n of c.notes){
        lanes.push('<Note time="'+n.time+'" duration="'+n.duration+'" channel="0" key="'+n.key+'" vel="'+n.velocity+'"/>');
      }
      lanes.push('</Notes></Clip>');
    }
    lanes.push('</Clips>');
    for(const lane of t.controls||[]){
      const volume=lane.parameter==='volume',ref=(volume?'v':'p')+i;
      lanes.push('<Points id="auto-'+ref+'" timeUnit="beats" unit="'+(volume?'linear':'normalized')+'"><Target parameter="'+ref+'"/>');
      for(const p of lane.points)lanes.push('<RealPoint time="'+p.time+'" value="'+p.value+'" interpolation="'+p.curve+'"/>');
      lanes.push('</Points>');
    }
    lanes.push('</Lanes>');
  }
  xml.push('<Track id="bus" name="Master" contentType="audio"><Channel id="master" audioChannels="2" role="master"/></Track></Structure>');
  lanes.push('</Lanes>');
  if(arrangement.tempo?.length){
    lanes.push('<TempoAutomation id="tempo-map" timeUnit="beats" unit="bpm"><Target parameter="tempo"/>');
    if(arrangement.tempo[0].time>0)lanes.push('<RealPoint time="0" value="'+arrangement.bpm+'" interpolation="hold"/>');
    for(const point of arrangement.tempo)lanes.push('<RealPoint time="'+point.time+'" value="'+point.bpm+'" interpolation="hold"/>');
    lanes.push('</TempoAutomation>');
  }
  lanes.push('</Arrangement><Scenes/></Project>');
  const project=xml.join('')+lanes.join('');
  const metadata=preamble+'<MetaData><Title>'+esc(arrangement.name)+'</Title></MetaData>';
  return {project,metadata};
}

export function exportDawproject(arrangement,version){
  const {project,metadata}=writeDocuments(arrangement,version);
  return packDocuments(project,metadata,arrangement.media);
}

function check(valid){if(!valid)throw new Error('DAWproject · XML');}
function parse(xml,root){
  // Parse only project data. No document types, entity declarations or stylesheets.
  const body=xml.replace(/^\s*<\?xml\s[^?]*\?>/,'');
  check(!/<(?:!DOCTYPE|!ENTITY|\?)/i.test(body));
  let elements=0;
  for(let i=0;i<body.length;i++)if(body[i]==='<'&&++elements>320000)throw new Error(tooLarge);
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  check(doc.documentElement.nodeName===root&&!doc.querySelector('parsererror')&&!doc.doctype);
  return doc.documentElement;
}
const child=(node,tag)=>node?.querySelector(':scope > '+tag);
function num(node,key,fallback){
  const v=node?.getAttribute(key);
  if(v==null&&fallback!==undefined)return fallback;
  check(v!=null&&v.trim()!==''&&Number.isFinite(Number(v)));
  return Number(v);
}
const isTrue=v=>v==='true'||v==='1';
function readTrack(node){
  const channel=child(node,'Channel');
  const volume=child(channel,'Volume'),pan=child(channel,'Pan');
  const raw=num(volume,'value',1),gain=volume?.getAttribute('unit')==='decibel'?10**(raw/20):raw;
  const min=num(pan,'min',0),max=num(pan,'max',1);
  check(max>min);
  const balance=(num(pan,'value',(min+max)/2)-min)/(max-min)*2-1;
  return {name:node.getAttribute('name')||'Track',color:node.getAttribute('color')||'#b6d58b',
    volume:Math.max(0,Math.min(1.5,gain)),pan:Math.max(-1,Math.min(1,balance)),
    muted:isTrue(child(channel,'Mute')?.getAttribute('value')),clips:[]};
}

export function readArrangement({project,metadata,media},source){
  const root=parse(project,'Project');
  check(root.getAttribute('version')==='1.0');
  const title=metadata&&child(parse(metadata,'MetaData'),'Title')?.textContent;
  const bpm=num(child(child(root,'Transport'),'Tempo'),'value',120);
  check(bpm>=10&&bpm<=999);
  const omitted={},tracks=new Map(),parameters=new Map();
  const meter=child(child(root,'Transport'),'TimeSignature');
  if(meter&&(num(meter,'numerator',4)!==4||num(meter,'denominator',4)!==4))omitted.TimeSignature=1;
  const devices=root.querySelectorAll('Channel > Devices > *').length;
  if(devices)omitted.Devices=devices;
  for(const tag of ['Audio','Video','Points','TempoAutomation','TimeSignatureAutomation','Scene','Send','Markers']){
    const count=root.getElementsByTagName(tag).length;
    if(count)omitted[tag]=count;
  }
  for(const node of root.querySelectorAll('Structure Track')){
    const id=node.getAttribute('id');
    if(!id)continue;
    check(!tracks.has(id));
    if(tracks.size>=4096)throw new Error(tooLarge);
    const track=readTrack(node);
    tracks.set(id,track);
    for(const tag of ['Volume','Pan']){
      const parameter=child(child(node,'Channel'),tag);
      const ref=parameter?.getAttribute('id');
      if(!ref)continue;
      check(!parameters.has(ref));
      parameters.set(ref,{track,parameter:tag.toLowerCase(),unit:parameter.getAttribute('unit')});
    }
  }
  const tempo=[],map=child(child(root,'Arrangement'),'TempoAutomation');
  const tempoId=child(child(root,'Transport'),'Tempo')?.getAttribute('id');
  if(map&&tempoId&&child(map,'Target')?.getAttribute('parameter')===tempoId&&
     (!map.hasAttribute('timeUnit')||map.getAttribute('timeUnit')==='beats')&&
     (!map.hasAttribute('unit')||map.getAttribute('unit')==='bpm')){
    const points=[...map.children].filter(n=>n.nodeName!=='Target');
    if(points.length>100000)throw new Error(tooLarge);
    if(points.length&&points.every((p,i)=>p.nodeName==='RealPoint'&&(i===points.length-1||p.getAttribute('interpolation')==='hold'))){
      for(const p of points){
        const time=num(p,'time'),value=num(p,'value');
        check(time>=(tempo.at(-1)?.time??0)&&time<=limits.beats&&value>=10&&value<=999);
        if(tempo.at(-1)?.time===time)tempo.pop();
        tempo.push({time,bpm:value});
      }
      omitted.TempoAutomation--;
    }
  }
  const clock=arrangementClock({bpm,tempo});
  const audio=[],loaded=new Map();
  let total=0;
  function readAudio(node,track,wav){
    const file=child(wav,'File'),path=file?.getAttribute('path');
    if(!track||!media?.has(path)||isTrue(file.getAttribute('external'))||node.hasAttribute('loopEnd'))return false;
    const time=num(node,'time'),start=clock.secondsAt(time);
    const playStart=num(node,'playStart',0);
    const offset=node.getAttribute('contentTimeUnit')==='seconds'?playStart:start-clock.secondsAt(time-playStart);
    if(!loaded.has(track))loaded.set(track,new Map());
    const sources=loaded.get(track);
    if(!sources.has(path)){
      const bytes=media.get(path);
      total+=bytes.length;
      if(total>40*1024*1024||audio.length>=limits.tracks)throw new Error(tooLarge);
      const info=wavInfo(bytes);
      const entry={...track,clips:[],data:asWavUrl(bytes),duration:info.duration};
      sources.set(path,entry);audio.push(entry);
    }
    const a=sources.get(path);
    const duration=num(node,'duration',clock.tickAt(start+a.duration-offset)-time);
    const seconds=node.getAttribute('fadeTimeUnit')==='seconds';
    const fi=num(node,'fadeInTime',0),fo=num(node,'fadeOutTime',0);
    const fadeIn=seconds?fi:clock.secondsAt(time+fi)-start;
    const fadeOut=seconds?fo:clock.secondsAt(time+duration)-clock.secondsAt(time+duration-fo);
    check(offset>=0&&offset<a.duration&&time>=0&&duration>0);
    a.clips.push({time,duration,offset,fadeIn,fadeOut,
      muted:['false','0'].includes(node.getAttribute('enable'))});
    omitted.Audio--;
    return true;
  }
  let notes=0,clips=0;
  function readClip(node,track){
    const wav=child(node,'Audio');
    if(wav)return readAudio(node,track,wav);
    const contents=child(node,'Notes');
    const period=num(node,'loopEnd',0);
    if(!contents||!track||node.hasAttribute('reference')||num(node,'loopStart',0)!==0||
       (period&&period<1)||[node.getAttribute('contentTimeUnit'),contents.getAttribute('timeUnit')].some(u=>u&&u!=='beats'))return false;
    const time=num(node,'time'),offset=num(node,'playStart',0),part=[];
    check(time>=0&&offset>=0&&period>=0);
    if(node.hasAttribute('playStop')&&node.hasAttribute('duration')&&!period&&
       num(node,'playStop')+1e-8<offset+num(node,'duration'))return false;
    let tail=0;
    for(const n of contents.children){
      if(n.nodeName!=='Note')continue;
      if(++notes>limits.notes)throw new Error(tooLarge);
      const start=num(n,'time'),duration=num(n,'duration'),key=num(n,'key'),velocity=num(n,'vel',1);
      check(Number.isInteger(key)&&key>=0&&key<=127&&start>=0&&duration>0&&velocity>=0&&velocity<=1);
      tail=Math.max(tail,start+duration);
      part.push({time:start,duration,key,velocity});
    }
    if(!part.length)return false;
    const duration=num(node,'duration',num(node,'playStop',period||tail)-offset);
    check(duration>0);
    if(++clips>limits.clips||time+duration>limits.beats||offset+duration>limits.beats||period>limits.beats)throw new Error(tooLarge);
    track.clips.push({name:node.getAttribute('name'),time,duration,offset,period,notes:part,
      muted:['false','0'].includes(node.getAttribute('enable'))});
    return true;
  }
  let controlPoints=0;
  function readPoints(node,track,unit){
    const binding=parameters.get(child(node,'Target')?.getAttribute('parameter'));
    if(!binding||!track||binding.track!==track||(node.getAttribute('timeUnit')||unit)!=='beats')return;
    const parameter=binding.parameter,volume=parameter==='volume';
    if((node.getAttribute('unit')||binding.unit)!==(volume?'linear':'normalized')||
       track.controls?.some(l=>l.parameter===parameter))return;
    const points=[];
    for(const p of node.children){
      if(p.nodeName==='Target')continue;
      const curve=p.getAttribute('interpolation');
      if(p.nodeName!=='RealPoint'||!['hold','linear'].includes(curve))return;
      const time=num(p,'time'),value=num(p,'value');
      if(time<(points.at(-1)?.time??0)||time>limits.beats||value<0||value>(volume?1.5:1))return;
      if(++controlPoints>100000)throw new Error(tooLarge);
      points.push({time,value,curve});
    }
    if(points.length)(track.controls??=[]).push({parameter,points});
  }
  function visit(node,track,unit,depth){
    if(depth>32)throw new Error(tooLarge);
    if(node.hasAttribute('track'))track=tracks.get(node.getAttribute('track'));
    unit=node.getAttribute('timeUnit')||unit;
    for(const entry of node.children){
      if(entry.nodeName==='Lanes'||entry.nodeName==='Clips')visit(entry,track,unit,depth+1);
      else if(entry.nodeName==='Points')readPoints(entry,track,unit);
      else if(entry.nodeName==='Clip'&&(unit!=='beats'||!readClip(entry,track)))omitted.Clip=(omitted.Clip||0)+1;
    }
  }
  const lanes=child(child(root,'Arrangement'),'Lanes');
  if(lanes)visit(lanes,null,'beats',0);
  const active=[...tracks.values()].filter(t=>t.clips.length);
  for(const t of active)if(t.controls)omitted.Points-=t.controls.length;
  if(active.length+audio.length>limits.tracks)throw new Error(tooLarge);
  return {name:title||source.replace(/\.dawproject$/i,''),bpm,tempo,tracks:active,audio,omitted};
}

export async function importDawproject(file){
  const docs=await readDocuments(await file.arrayBuffer());
  return toStudioProject(readArrangement(docs,file.name),file.name);
}
