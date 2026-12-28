import {arrangementClock} from './project-exchange.js';
// Keep unwarped WAV data byte-for-byte, including the original bit depth.
const limit=40*1024*1024;
const check=ok=>{if(!ok)throw new Error('DAWproject · WAV · PCM / Float · 40 MiB');};
export function wavInfo(data){
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const u32=i=>v.getUint32(i,true),u16=i=>v.getUint16(i,true);
  check(data.length>=44&&v.getUint32(0)===0x52494646&&v.getUint32(8)===0x57415645);
  let channels,rate,align,size;
  for(let i=12;i+8<=data.length;){
    const type=v.getUint32(i),length=u32(i+4);i+=8;
    check(i+length<=data.length);
    if(type===0x666d7420){
      check(length>=16);
      const format=u16(i)===65534&&length>=40?u16(i+24):u16(i);
      channels=u16(i+2);rate=u32(i+4);align=u16(i+12);
      check((format===1||format===3)&&channels>=1&&channels<=8&&rate>=8000&&rate<=384000&&
        [8,16,24,32,64].includes(u16(i+14))&&align===channels*u16(i+14)/8);
    }
    if(type===0x64617461)size=length;
    i+=length+(length&1);
  }
  check(size&&size%align===0&&size/align/rate<=3600);
  return {channels,rate,duration:size/align/rate};
}
export async function sourceBytes(channel,remaining){
  if(channel.sampleData){
    const raw=channel.sampleData;
    check(/^data:audio\/[a-z\d.+-]+;base64,/i.test(raw));
    const binary=atob(raw.slice(raw.indexOf(',')+1));
    check(binary.length<=remaining);
    return Uint8Array.from(binary,c=>c.charCodeAt(0));
  }
  const url=channel.sample?.url;
  check(/^\/api\/(asset\/[a-f0-9]+|demo\/(kick|snare|hat)\.wav)$/.test(url));
  const response=await fetch(url,{redirect:'error'});
  check(response.ok&&Number(response.headers.get('Content-Length'))<=remaining);
  const stream=response.body.getReader(),blocks=[];
  try{
    while(true){
      const {done,value}=await stream.read();if(done)break;
      remaining-=value.length;check(remaining>=0);blocks.push(value);
    }
  }finally{await stream.cancel();}
  return new Uint8Array(await new Blob(blocks).arrayBuffer());
}

export async function embedAudio(arrangement,project){
  const clock=arrangementClock(arrangement);
  const media=new Map(),assets=new Map(),tracks=new Map();
  let total=0;
  const sources=new Map(project.channels.map(c=>[c.id,c]));
  const clips=project.clips.filter(c=>c.kind==='audio');
  for(const clip of clips){
    const c=sources.get(clip.ref);check(c);
    const key=c.sampleData||c.sample?.url;
    if(!assets.has(key)){
      const data=await sourceBytes(c,limit-total),path='audio/'+media.size+'.wav';
      total+=data.length;check(total<=limit);
      assets.set(key,{path,...wavInfo(data)});media.set(path,data);
    }
    const audio=assets.get(key),offset=clip.sourceOffsetSeconds||0;
    const gain=(c.volume??1)*(clip.audioGain??1);
    const group=c.id+'/'+gain;
    if(!tracks.has(group))tracks.set(group,{audio:true,name:c.name,color:c.color,mixerInsert:c.mixerInsert??0,volume:gain,
      pan:c.pan??0,muted:!!c.muted,clips:[]});
    const seconds=(clip.sourceEndSeconds??audio.duration)-offset;
    check(seconds>0);
    tracks.get(group).clips.push({name:c.name,audio,offset,time:clip.start/project.ppq,muted:!!clip.muted,
      sourceSecondsPerBeat:clip.sourceSecondsPerBeat,audioRate:clip.audioRate,
      duration:Math.min(clip.length/project.ppq,clip.sourceSecondsPerBeat?seconds/clip.sourceSecondsPerBeat:
        clock.tickAt(clock.secondsAt(clip.start/project.ppq)+seconds/(clip.audioRate||1))-clip.start/project.ppq),fadeIn:clip.fadeInSeconds||0,fadeOut:clip.fadeOutSeconds||0});
  }
  check(tracks.size+arrangement.tracks.length<=500);
  return {...arrangement,tracks:[...arrangement.tracks,...tracks.values()],media};
}

export function asWavUrl(data){
  let binary='';
  for(let i=0;i<data.length;i+=16384)binary+=String.fromCharCode(...data.subarray(i,i+16384));
  return 'data:audio/wav;base64,'+btoa(binary);
}
