import {planProject} from './music.js';
import {tempoClock,automationSegments,compileAutomation} from './automation.js';
import {noNotes,tooLarge} from './project-exchange.js';

const clamp=(v,min,max)=>Math.max(min,Math.min(v,max));
const check=ok=>{if(!ok)throw new Error('MIDI · SMF 0/1 · PPQ');};
const text=new TextDecoder(),encoder=new TextEncoder();
const point=(tick,value)=>({tick,value,curve:'hold'});
const pan=v=>v<64?v/128:.5+(v-64)/126;
function lane(name,target,points){return {name,enabled:true,target,points};}

// SMF timing stays in the source grid whenever the editor can represent it.
export function readMidi(buffer,name='MIDI.mid'){
  const bytes=new Uint8Array(buffer);
  check(bytes.length<=64*1024*1024);
  let pos=0,end=bytes.length,events=0,noteCount=0,skipped=0,unfinished=0;
  const u8=()=>{check(pos<end);return bytes[pos++];};
  const u16=()=>u8()*256+u8(),u32=()=>u16()*65536+u16();
  const vlq=()=>{let value=0;for(let i=0;i<4;i++){const b=u8();value=value*128+(b&127);if(b<128)return value;}check(false);};
  check(u32()===0x4d546864);
  const size=u32(),format=u16(),count=u16(),division=u16();
  check(size>=6&&size+8<=end&&format<=1&&count>0&&count<=1024&&(format||count===1)&&division>0&&division<32768);
  pos=8+size;
  const ppq=Math.min(division,9600),parts=[],tempos=[],meta=[];
  let songEnd=0,title='';
  for(let track=0;track<count;track++){
    end=bytes.length;
    check(u32()===0x4d54726b);
    const length=u32();end=pos+length;check(end<=bytes.length);
    let status=0,time=0,tick=0,trackName='',port=0;
    const groups=new Map();
    while(pos<end){
      if(++events>400000)throw new Error(tooLarge);
      time+=vlq();tick=Math.round(time*ppq/division);
      if(tick>ppq*100000)throw new Error(tooLarge);
      let b=u8();
      if(b>=128)status=b;else{check(status>=128&&status<240);pos--;}
      if(status>=240){
        check([255,240,247].includes(status));
        const type=status===255?u8():-1,len=vlq();check(pos+len<=end);
        const data=bytes.subarray(pos,pos+len);pos+=len;status=0;
        if(type===47){check(len===0);break;}
        if(type===3){trackName=text.decode(data.subarray(0,512)).replace(/[\x00-\x1f]/g,'').slice(0,140);if(!track)title=trackName;}
        else if(type===81){
          check(len===3);
          const micros=data[0]*65536+data[1]*256+data[2];
          check(micros>0);
          const bpm=60000000/micros;
          if(bpm<10||bpm>999)skipped++;
          tempos.push(point(tick,clamp(bpm,10,999)));
        }else if(type===33&&len===1)port=data[0];
        else if([1,2,5,6,7,88,89].includes(type)&&len<=1024)meta.push([tick,type,...data]);
        else skipped++;
        continue;
      }
      const kind=status>>4,ch=status&15,a=u8(),v=kind===12||kind===13?0:u8();
      check(a<128&&v<128);
      const key=port*16+ch;
      if(!groups.has(key)){
        if(parts.length+groups.size>=500)throw new Error(tooLarge);
        groups.set(key,{ch,port,notes:[],held:new Map(),pedal:false,sustained:[],controls:[]});
      }
      const g=groups.get(key);
      const finish=n=>{n.length=Math.max(1,tick-n.start);};
      const release=()=>{for(const n of g.sustained)finish(n);g.sustained=[];};
      if(kind===9&&v){
        if(++noteCount>100000)throw new Error(tooLarge);
        const note={start:tick,key:a,velocity:v,pan:0,finePitch:120,flags:0};
        g.notes.push(note);
        if(!g.held.has(a))g.held.set(a,{list:[],index:0});
        g.held.get(a).list.push(note);
      }else if(kind===8||kind===9){
        const q=g.held.get(a);if(!q)continue;
        const n=q.list[q.index++];if(q.index===q.list.length)g.held.delete(a);
        n.midiRelease=kind===8?v:0;
        if(g.pedal){n.midiGate=Math.max(1,tick-n.start);g.sustained.push(n);}else finish(n);
      }else{
        g.controls.push([tick,kind,a,v]);
        if(kind===11){
          if(a===64||a===121){g.pedal=a===64&&v>=64;if(!g.pedal)release();}
          if(a===120||a===123){
            for(const q of g.held.values())for(const n of q.list.slice(q.index))finish(n);
            g.held.clear();release();
          }
        }
      }
    }
    pos=end;
    songEnd=Math.max(songEnd,tick);
    for(const g of groups.values()){
      for(const n of g.notes)if(n.length==null){
        if(!n.midiGate)unfinished++;
        n.length=Math.max(1,tick-n.start);
        songEnd=Math.max(songEnd,n.start+n.length);
      }
      if(g.notes.length||g.controls.length)parts.push({...g,name:trackName||'MIDI '+(track+1),multi:groups.size>1});
    }
  }
  if(!noteCount)throw new Error(noNotes);
  const channels=[],patterns=[],clips=[],warnings=['Для нот выбран Glass FM.'];
  if(skipped)warnings.push('MIDI · SysEx / Meta / BPM × '+skipped);
  if(unfinished)warnings.push('MIDI · Note Off ? × '+unfinished);
  const length=Math.max(1,songEnd);
  tempos.sort((a,b)=>a.tick-b.tick);
  if(!tempos.length||tempos[0].tick!==0)tempos.unshift(point(0,120));
  const bpm=tempos.findLast(t=>t.tick===0).value;
  for(const [id,g] of parts.entries()){
    const label=g.name+(g.multi?' · CH '+(g.ch+1):'');
    const channel={id,name:label,kind:'synth',instrument:{preset:'glass-fm'},volume:1,pan:0,rootKey:60,
      midiChannel:g.ch,midiPort:g.port,color:g.ch===9?'#dca473':'#9ad799'};
    channels.push(channel);
    const automation=[];
    if(!id&&tempos.some(t=>t.tick>0))automation.push(lane('MIDI BPM',{scope:'tempo',parameter:'bpm'},tempos));
    let volume=127,expression=127;
    const levels=[point(0,1)],pans=[point(0,.5)];
    for(const [tick,kind,a,v] of g.controls)if(kind===11){
      if(a===7)volume=v;
      if(a===11)expression=v;
      if(a===7||a===11)levels.push(point(tick,volume*expression/16129));
      if(a===10)pans.push(point(tick,pan(v)));
    }
    for(const [parameter,points] of [['volume',levels],['pan',pans]]){
      const initial=points.findLast(p=>!p.tick).value;
      channel[parameter]=parameter==='pan'?initial*2-1:initial;
      if(points.at(-1).tick)automation.push(lane('MIDI '+parameter,{scope:'channel',id,parameter},points));
    }
    patterns.push({id:id+1,name:label,length,notes:g.notes.map(n=>({...n,channel:id})),automation,
      midi:{channel:id,controls:g.controls}});
    clips.push({id:'m'+id,kind:'pattern',track:id,ref:id+1,start:0,offset:0,length});
  }
  return {schema:'vital-project-v1',name:title||name.replace(/\.midi?$/i,''),ppq,bpm,channels,patterns,clips,midiMeta:meta,
    report:{format:'MIDI',version:String(format),source:name,warnings}};
}

const be16=v=>[v>>8&255,v&255],be32=v=>[...be16(v>>>16),...be16(v)];
function variable(n){
  check(Number.isSafeInteger(n)&&n>=0&&n<=0x0fffffff);
  const bytes=[n&127];while(n>>>=7)bytes.unshift(128|(n&127));return bytes;
}
function metadata(type,data){return [255,type,...variable(data.length),...data];}
function chunk(rows,end){
  const out=[];let last=0;
  rows.sort((a,b)=>a.tick-b.tick||a.order-b.order);
  for(const row of rows){
    out.push(...variable(row.tick-last),...row.data);last=row.tick;
    if(out.length>16000000)throw new Error(tooLarge);
  }
  out.push(...variable(Math.max(0,end-last)),255,47,0);
  return new Uint8Array([77,84,114,107,...be32(out.length),...out]);
}
export function writeMidi(project,mode='song',patternId=1,format=1){
  check(format===0||format===1);
  const plan=planProject(project,mode,patternId);
  const clock=tempoClock(project,compileAutomation(automationSegments(project,mode,patternId)));
  const master=[],parts=new Map(),event=(tick,data,order=2)=>({tick:Math.round(tick),data,order});
  const label=s=>metadata(3,encoder.encode(String(s).slice(0,200)));
  master.push(event(0,label(project.name),-4));
  let lastTempo;
  for(const tick of clock.changes){
    const micros=clamp(Math.round(60000000/clock.bpmAt(tick)),1,0xffffff);
    if(micros===lastTempo)continue;
    lastTempo=micros;
    master.push(event(tick,metadata(81,be32(micros).slice(1)),-3));
  }
  if(mode==='song')for(const [tick,type,...data] of project.midiMeta||[])master.push(event(tick,metadata(type,data),-2));
  if(!master.some(e=>e.data[1]===88))master.push(event(0,metadata(88,[4,2,24,8]),-2));
  const active=new Set(plan.events.filter(n=>n.type==='note'&&n.key<=127).map(n=>n.channel));
  for(const p of project.patterns)if(p.midi?.controls.length)active.add(p.midi.channel);
  let index=0,notes=0;
  for(const c of project.channels){
    if(c.muted||!active.has(c.id))continue;
    const ch=c.midiChannel??(!format&&index===15?9:index%15+(index%15>=9?1:0));
    const port=c.midiPort??Math.floor(index/15);
    index++;
    const rows=format?[event(0,label(c.name),-4),event(0,metadata(33,[port]),-3)]:[];
    parts.set(c.id,{rows,ch,c,controlled:new Set()});
  }
  const patterns=new Map(project.patterns.map(p=>[p.id,p]));
  const selected=patterns.get(patternId)||project.patterns[0];
  const clips=mode==='song'&&project.clips.length?project.clips:[{kind:'pattern',ref:selected.id,start:0,length:selected.length}];
  let work=0;
  for(const clip of clips){
    if(clip.kind!=='pattern'||clip.muted)continue;
    const p=patterns.get(clip.ref),m=p?.midi,part=parts.get(m?.channel);
    if(!m||!part||!m.controls.length)continue;
    const period=Math.max(project.ppq,p.length),offset=clip.offset||0;
    for(let i=Math.floor(offset/period);i*period<offset+clip.length;i++){
      for(const [tick,kind,a,b] of m.controls){
        if(++work>400000)throw new Error(tooLarge);
        const local=tick+i*period-offset;
        if(local<0||local>clip.length)continue;
        if(kind===11)part.controlled.add(a);
        const status=kind*16+part.ch;
        part.rows.push(event(clip.start+local,kind===12||kind===13?[status,a]:[status,a,b],1));
      }
    }
  }
  // A note-off has no voice ID. Shorter simultaneous notes go first.
  // Separate nested lifetimes on additional SMF 1 tracks for plain scores.
  const ends=new Map();
  plan.events.sort((a,b)=>a.tick-b.tick||a.duration-b.duration);
  for(const n of plan.events){
    let part=parts.get(n.channel);
    if(!part||n.type!=='note'||n.key>127)continue;
    notes++;
    if(format&&part.c.midiChannel==null){
      const key=n.channel+'/'+n.key,end=n.tick+n.duration;
      let lanes=ends.get(key);
      if(!lanes){lanes=[];ends.set(key,lanes);}
      let i=lanes.findIndex(t=>t<=end);
      if(i<0)i=lanes.length;
      lanes[i]=end;
      if(i){
        const id=n.channel+'#'+i;
        if(!parts.has(id)){
          if(parts.size>=500)throw new Error(tooLarge);
          const ch=index%15+(index%15>=9?1:0),port=Math.floor(index++/15);
          const rows=[event(0,label(part.c.name+' '+(i+1)),-4),event(0,metadata(33,[port]),-3)];
          parts.set(id,{rows,ch,c:part.c,controlled:new Set()});
        }
        part=parts.get(id);
      }
    }
    const {rows,ch}=part;
    const gate=n.midiGate!=null&&part.controlled.has(64)?Math.min(n.duration,Math.max(1,n.midiGate-n.offsetTicks)):n.duration;
    rows.push(event(n.tick,[144+ch,n.key,clamp(Math.round(n.velocity),1,127)],2),
      event(Math.max(Math.round(n.tick)+1,Math.round(n.tick+gate)),[128+ch,n.key,n.midiRelease||0],0));
  }
  if(!notes)throw new Error(noNotes);
  const tracks=[master],assigned=new Set();
  for(const {rows,ch,c,controlled} of parts.values()){
    if(!rows.length||format&&rows.length===2)continue;
    if(!format&&assigned.has(ch))throw new Error('MIDI · CH '+(ch+1)+' → SMF 1');
    assigned.add(ch);
    if(!controlled.has(7)&&!controlled.has(11))rows.push(event(0,[176+ch,7,clamp(Math.round((c.volume??1)*127),0,127)],-1));
    if(!controlled.has(10))rows.push(event(0,[176+ch,10,clamp(Math.round((c.pan||0)*64+64),0,127)],-1));
    if(format)tracks.push(rows);else for(const row of rows)master.push(row);
  }
  const header=new Uint8Array([77,84,104,100,0,0,0,6,...be16(format),...be16(tracks.length),...be16(project.ppq)]);
  const lastTick=Math.round(clips.reduce((end,c)=>Math.max(end,c.start+c.length),0));
  return new Blob([header,...tracks.map(rows=>chunk(rows,lastTick))],{type:'audio/midi'});
}
