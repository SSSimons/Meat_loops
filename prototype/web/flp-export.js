// FLhd/FLdt writer for editable scores, Playlist, static mixer and recorded events.
// No proprietary plug-in blobs, absolute sample paths or host identifiers.
import {noNotes,tooLarge} from './project-exchange.js';
import {packEntries} from './dawproject-zip.js';
import {sourceBytes,wavInfo} from './dawproject-audio.js';
import {automationSegments,compileAutomation,tempoClock} from './automation.js';
const u16=n=>[n&255,n>>>8&255];
const u32=n=>[...u16(n),...u16(n>>>16)];
const bounded=(value,max)=>Math.round(Math.max(0,Math.min(max,value)));
function wide(s){
  const out=[];
  for(let i=0;i<s.length;i++)out.push(...u16(s.charCodeAt(i)||32));
  return [...out,0,0];
}
function size(n){
  const out=[];
  while(n>=128){out.push((n&127)|128);n>>>=7;}
  return [...out,n];
}
function color(s){return /^[#][0-9a-f]{6}$/i.test(s)?[...s.slice(1).match(/../g).map(x=>parseInt(x,16)),0]:[146,180,120,0];}

function selection(project,mode,patternId){
  const selected=project.patterns.find(p=>p.id===patternId)||project.patterns[0];
  const patterns=mode==='song'?[...project.patterns]:[selected];
  const parts=new Map(patterns.map((p,i)=>[p.id,i+1]));
  const clips=mode==='song'?project.clips.filter(c=>!c.muted&&(c.kind==='audio'||c.kind==='pattern'&&parts.has(c.ref))):[];
  const used=new Set();
  for(const p of patterns)for(const note of p.notes)used.add(note.channel);
  const audio=new Set(clips.filter(c=>c.kind==='audio').map(c=>c.ref));
  for(const id of audio)used.add(id);
  if(!used.size)throw new Error(noNotes);
  const channels=project.channels.filter(c=>used.has(c.id));
  if(channels.length!==used.size)throw new Error('FLP · Channel');
  return {channels,patterns,clips,parts,audio};
}

function sampleName(c){
  const file=c.sample?.name||c.samplePath;
  const leaf=typeof file==='string'?file.split(/[\\/]/).at(-1):'';
  return /^[^<>:"|?*\x00-\x1f]{1,240}\.(wav|wv|flac|ogg|mp3|aiff?|m4a|opus)$/i.test(leaf)?leaf:'';
}

function embeddedBytes(data){
  return Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),c=>c.charCodeAt(0));
}
function extension(bytes){
  const head=String.fromCharCode(...bytes.subarray(0,12));
  if(head.startsWith('RIFF')){wavInfo(bytes);return 'wav';}
  if(head.startsWith('fLaC'))return 'flac';
  if(head.startsWith('OggS'))return 'ogg';
  if(head.startsWith('FORM')&&/^AIF[FC]/.test(head.slice(8)))return 'aiff';
  if(head.startsWith('ID3')||bytes[0]===255&&(bytes[1]&0xe0)===0xe0)return 'mp3';
  if(head.slice(4,8)==='ftyp')return 'm4a';
  throw new Error('ZIP · WAV / FLAC / Ogg / AIFF / MP3 / M4A');
}

export async function exportFlpZip(project,mode='song',patternId=1){
  const {channels,audio}=selection(project,mode,patternId);
  const names=new Map(),assets=new Map(),entries=[];
  let left=40*1024*1024;
  for(const c of channels){
    if(c.kind!=='sample'&&!audio.has(c.id))continue;
    if(c.sampleMap?.zones?.length&&!audio.has(c.id))continue;
    const source=c.sampleData||c.sample?.url;
    if(!source)throw new Error('ZIP · '+c.name+' · '+(sampleName(c)||'?'));
    let asset=assets.get(source);
    if(!asset){
      let bytes;
      try{bytes=await sourceBytes(c,left);}catch{throw new Error('ZIP · '+c.name+' · audio ≤ 40 MiB');}
      const stem=sampleName(c).replace(/\.[^.]+$/,'').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,60);
      const path='ML_'+String(assets.size+1).padStart(3,'0')+(stem?'_'+stem:'')+'.'+extension(bytes);
      asset={path,size:bytes.length};assets.set(source,asset);
      entries.push([path,bytes,left]);
    }
    left-=asset.size;
    if(left<0)throw new Error('ZIP · audio > 40 MiB');
    names.set(c.id,asset.path);
  }
  const flp=exportFlp(project,mode,patternId,names);
  entries.unshift(['Project.flp',new Uint8Array(await flp.arrayBuffer()),64*1024*1024]);
  return packEntries(entries);
}

// Event 225 and recorded event 223 use different fader units.
function mixerEvents(event,inserts){
  if(!inserts.size)return;
  const params=[],last=Math.max(...inserts.keys()),gain=v=>bounded(Math.log1p(10*(v??1))/Math.log(11)*12800,16000);
  for(let i=0;i<=last;i++){
    const spec=inserts.get(i);
    if(i&&spec?.name)event(204,wide(spec.name));
    event(236,[...u32(0),...u32((spec?.enabled===false?0:8)|(spec?.effectsEnabled===false?0:4)),...u32(0)]);
    const row=(param,value)=>params.push(...u32(0),param,31,...u16(0x7000+64*i),...u32(value));
    row(192,gain(spec?.volume));row(193,Math.round((spec?.pan||0)*6400));
    const routes=new Uint8Array(last+1);
    if(i)for(const edge of spec?.routes??[{to:0,amount:1}]){
      const route=typeof edge==='number'?{to:edge}:edge;
      if(!Number.isInteger(route.to)||route.to>last||route.to<0||route.to===i)continue;
      routes[route.to]=1;
      row(64+route.to,route.kind==='sidechain'?0:gain(route.amount));
    }
    event(235,routes);event(147,0xffffffff);
  }
  event(225,params);
}

function recordedEvents(pattern,rack,inserts,tick,skipTempo){
  const rows=[];
  for(const lane of pattern.automation||[]){
    const t=lane.target;
    if(!t||lane.enabled===false||!lane.points?.length||lane.points.slice(0,-1).some(p=>p.curve!=='hold'))continue;
    const pan=t.parameter==='pan';
    let tag;
    if(t.scope==='tempo'&&!skipTempo)tag=0x40000005;
    else if(pan||t.parameter==='volume'){
      if(t.scope==='channel'&&rack.has(t.id))tag=rack.get(t.id)*65536+Number(pan);
      if(t.scope==='insert'&&inserts.has(t.id))tag=(0x7000+64*t.id)*65536+0x1fc0+Number(pan);
    }
    if(tag===undefined)continue;
    for(const p of lane.points){
      const raw=t.scope==='tempo'?Math.round(p.value*1000):pan?bounded(p.value*12800,12800)-6400:bounded(p.value*12800,16000);
      rows.push([tick(p.tick),tag,raw]);
    }
  }
  rows.sort((a,b)=>a[0]-b[0]);
  const data=new Uint8Array(rows.length*12),view=new DataView(data.buffer);
  rows.forEach((row,i)=>row.forEach((n,j)=>view.setUint32(i*12+j*4,n,true)));
  return data;
}

export function exportFlp(project,mode='song',patternId=1,names=null){
  const {channels,patterns,clips,parts,audio}=selection(project,mode,patternId);
  const inserts=new Map((project.mixer?.inserts||[]).filter(i=>i.id>=0&&i.id<=126).map(i=>[i.id,i]));
  let tempoPattern;
  if(mode==='song'&&project.clips.some(c=>c.kind==='automation'&&!c.muted)){
    const timelines=compileAutomation(automationSegments(project,mode,patternId).filter(s=>s.target.scope==='tempo'));
    if(timelines.size){
      if(patterns.length>=2048||clips.length>=20000)throw new Error(tooLarge);
      const clock=tempoClock(project,timelines);
      const length=Math.max(...project.clips.filter(c=>!c.muted).map(c=>c.start+c.length));
      const points=clock.changes.filter(t=>t<length).map(t=>({tick:t,value:clock.bpmAt(t),curve:'hold'}));
      const id=Math.max(...parts.keys())+1;
      tempoPattern={id,length,name:'Tempo',notes:[],automation:[{target:{scope:'tempo',parameter:'bpm'},points}]};
      patterns.push(tempoPattern);parts.set(id,patterns.length);
      clips.push({kind:'pattern',ref:id,start:0,length,track:Math.min(499,Math.max(-1,...clips.map(c=>c.track))+1)});
    }
  }
  const rack=new Map(channels.map((c,i)=>[c.id,i]));
  const resolutions=[24,48,72,96,120,144,168,192,384,768,960];
  const ppq=resolutions.includes(project.ppq)?project.ppq:960;
  const tick=t=>Math.round(t*ppq/project.ppq);
  const chunks=[];let total=0;
  function event(id,value){
    const data=typeof value==='number'?(id<64?[value]:id<128?u16(value):u32(value)):value;
    const prefix=new Uint8Array(id>=192?[id,...size(data.length)]:[id]);
    chunks.push(prefix,data instanceof Uint8Array?data:new Uint8Array(data));
    total+=prefix.length+data.length;
    if(total>64000000)throw new Error(tooLarge);
  }
  event(199,new TextEncoder().encode(audio.size?'25.2.0.0\0':'20.7.0.0\0'));
  event(28,1);event(156,Math.round(project.bpm*1000));event(67,1);
  event(9,1);event(11,0);event(17,4);event(18,4);event(194,wide(project.name||'Meat Loops'));
  event(231,wide('All'));event(146,0);
  let recorded=0;
  for(const p of patterns){
    event(65,parts.get(p.id));
    const events=recordedEvents(p,rack,inserts,tick,tempoPattern&&p!==tempoPattern);
    recorded+=events.length/12;
    if(recorded>100000)throw new Error(tooLarge);
    if(events.length)event(223,events);
    const data=new Uint8Array(p.notes.length*24),view=new DataView(data.buffer);
    let at=0;
    for(const n of [...p.notes].sort((a,b)=>a.start-b.start)){
      if(!rack.has(n.channel))throw new Error('FLP · Channel');
      view.setUint32(at,tick(n.start),true);
      view.setUint16(at+4,0x4000|(n.slide?8:0),true);
      view.setUint16(at+6,rack.get(n.channel),true);
      view.setUint32(at+8,Math.max(1,tick(n.start+n.length)-tick(n.start)),true);
      view.setUint16(at+12,n.key,true);view.setUint16(at+14,n.group||0,true);
      data.set([n.finePitch??120,0,64,(n.colorGroup||0)&15,bounded(64+(n.pan||0)*64,128),bounded(n.velocity,128),128,128],at+16);
      at+=24;
    }
    if(data.length)event(224,data);
  }
  event(100,0);
  for(const c of channels){
    event(64,rack.get(c.id));event(21,audio.has(c.id)?4:0);event(145,0);event(203,wide(c.name));event(128,color(c.color));
    event(0,c.muted?0:1);event(22,c.mixerInsert>=0&&c.mixerInsert<=125?c.mixerInsert:0);event(135,c.rootKey??60);
    event(219,[...u32(bounded(6400*(1+(c.pan||0)),12800)),...u32(bounded((c.volume??1)*12800,19200)),...u32(0),0,1,0,0,0,1,0,0]);
    const leaf=names?names.get(c.id):sampleName(c)||(c.sampleData?'ML_'+(rack.get(c.id)+1)+'.'+extension(embeddedBytes(c.sampleData)):'');
    if(audio.has(c.id)&&!leaf)throw new Error('FLP · '+c.name+' · ZIP');
    if(leaf&&(c.kind==='sample'||audio.has(c.id)))event(196,wide(leaf));
  }
  event(99,0);event(241,wide('Arrangement'));event(36,0);
  if(clips.length){
    const stride=audio.size?80:32;
    const data=new Uint8Array(clips.length*stride),view=new DataView(data.buffer);
    let at=0;
    for(const c of clips){
      const offset=tick(c.offset||0),length=Math.max(1,tick(c.start+c.length)-tick(c.start));
      view.setUint32(at,tick(c.start),true);view.setUint16(at+4,20480,true);
      view.setUint16(at+6,c.kind==='audio'?rack.get(c.ref):20480+parts.get(c.ref),true);view.setUint32(at+8,length,true);
      view.setUint16(at+12,499-c.track,true);view.setUint16(at+16,120,true);
      view.setUint16(at+18,64,true);view.setUint32(at+20,0x80806440,true);
      if(stride===80){
        view.setUint32(at+32,at/stride+1,true);
        view.setFloat32(at+52,1,true);view.setFloat64(at+64,1,true);
      }
      if(c.kind==='audio'){
        // FL 25 stores source trim and fades in milliseconds, independent of tempo.
        view.setFloat32(at+24,c.sourceOffsetSeconds?c.sourceOffsetSeconds*1000:-1,true);
        view.setFloat32(at+28,c.sourceEndSeconds?c.sourceEndSeconds*1000:-1,true);
        view.setFloat32(at+36,(c.fadeInSeconds||0)*1000,true);
        view.setFloat32(at+44,(c.fadeOutSeconds||0)*1000,true);
        view.setFloat32(at+52,c.audioGain??1,true);
        view.setUint32(at+56,0x8008|(c.fadeInSeconds?1:0)|(c.fadeOutSeconds?2:0),true);
      }else{
        view.setUint32(at+24,offset,true);view.setUint32(at+28,offset+length,true);
      }
      at+=stride;
    }
    event(233,data);
  }
  for(const p of patterns){
    event(65,parts.get(p.id));event(193,wide(p.name));event(150,color(p.color));
    event(164,Math.max(1,tick(p.length)));
  }
  mixerEvents(event,inserts);
  const header=new Uint8Array([70,76,104,100,...u32(6),0,0,...u16(channels.length),...u16(ppq),70,76,100,116,...u32(total)]);
  return new Blob([header,...chunks],{type:'application/octet-stream'});
}
