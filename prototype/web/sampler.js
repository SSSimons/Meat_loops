// Independent PCM reader and sampler. Serialized FL envelope times remain opaque.
import {browserAudio} from './audio-formats.js';
const bounded=(x,lo,hi,fallback=0)=>Number.isFinite(Number(x))?Math.max(lo,Math.min(hi,Number(x))):fallback;
export function sampleSettings(channel){
  const raw=channel.sampleSettings||{}, imported=channel.sampler||{}, env=raw.envelope||{};
  const result={};
  for(const key of ['reverse','swapStereo','invertPolarity','removeDC','normalize'])result[key]=typeof raw[key]==='boolean'?raw[key]:imported[key]===true;
  result.loop=typeof raw.loop==='boolean'?raw.loop:imported.useLoopPoints===true;
  const frames=raw.loopFrames;
  if(frames&&Number.isInteger(frames.start)&&Number.isInteger(frames.end)&&frames.start>=0&&frames.end>frames.start&&frames.end<=2147483647)
    result.loopFrames={start:frames.start,end:frames.end};
  const loop=raw.loopRegion;
  if(loop&&Number.isFinite(loop.start)&&Number.isFinite(loop.end)&&loop.start>=0&&loop.end>loop.start&&loop.end<=3600)
    result.loopRegion={start:loop.start,end:loop.end};
  result.trimStart=bounded(raw.trimStart,0,3600);result.trimEnd=bounded(raw.trimEnd,0,3600);
  result.cut=Math.round(bounded(raw.cut??imported.cutGroup?.cut,0,65535));
  result.cutBy=Math.round(bounded(raw.cutBy??imported.cutGroup?.by,0,65535));
  result.declick=bounded(raw.declick,0,.1); // No mandatory transient-altering fades.
  result.envelope={enabled:env.enabled===true,delay:bounded(env.delay,0,30),attack:bounded(env.attack,0,30),
    hold:bounded(env.hold,0,30),decay:bounded(env.decay,0,30),sustain:bounded(env.sustain,0,1,1),release:bounded(env.release,0,30)};
  return result;
}


// Mapped channels store only explicit overrides; absent fields inherit each zone.
export function sampleSettingsOverrides(channel){
  const raw=channel.sampleSettings||{},normalized=sampleSettings(channel),result={};
  for(const key of Object.keys(normalized)){
    if(key!=='envelope'&&Object.hasOwn(raw,key))result[key]=normalized[key];
  }
  if(raw.envelope&&typeof raw.envelope==='object'){
    result.envelope={};
    for(const key of Object.keys(normalized.envelope))if(Object.hasOwn(raw.envelope,key))result.envelope[key]=normalized.envelope[key];
  }
  return result;
}

// Playlist audio offsets are source seconds; they do not move the song cursor.
// Intersect the clip's source window with optional sampler trim edits.
export function sampleWindow(buffer,settings,event={}){
  const duration=buffer.duration;
  const start=Math.min(duration,Math.max(settings.trimStart||0,event.type==='audio'?event.sourceOffsetSeconds||0:0));
  const end=Math.max(0,Math.min(duration,settings.trimEnd>0?settings.trimEnd:duration,
    event.type==='audio'&&Number.isFinite(event.sourceEndSeconds)?event.sourceEndSeconds:duration));
  return {start,end};
}

export function sampleReferences(project){
  return (project.channels||[]).filter(c=>c.kind==='sample').flatMap(owner=>
    owner.sampleMap?.zones?.length?owner.sampleMap.zones.map((sample,i)=>({owner,sample,name:`${owner.name} · ${i+1}`})):[{owner,sample:owner,name:owner.name}]);
}

export function normalizeDirectWaveLowpass(filter){
  if(!filter||typeof filter!=='object'||Array.isArray(filter))return null;
  const {cutoffPosition,resonance,keyDepth=0,velocityDepth=0}=filter;
  if(![cutoffPosition,resonance,keyDepth,velocityDepth].every(Number.isFinite)||
    cutoffPosition<0||cutoffPosition>1||resonance<0||resonance>1||Math.abs(keyDepth)>1||Math.abs(velocityDepth)>1)return null;
  return {cutoffPosition,resonance,keyDepth,velocityDepth};
}

export function directWaveLowpassAt(filter,key,velocity){
  if(!filter)return null;
  const normalized=value=>bounded(value,0,127)/127;
  const cutoff=bounded(filter.cutoffPosition+filter.keyDepth*normalized(key)+filter.velocityDepth*normalized(velocity),0,1);
  // Independent two-pole approximation. The saved cutoff knob follows the
  // measured 45 Hz–20 kHz range; native damping and modulation are partial.
  return {frequency:45*(20000/45)**cutoff,q:.5/(1-.95*filter.resonance)};
}

export function normalizeDirectWaveVoice(voice){
  if(!voice||typeof voice!=='object'||Array.isArray(voice))return null;
  const {gain,pan}=voice;
  if(![gain,pan].every(Number.isFinite)||gain<0||gain>1||pan<0||pan>1)return null;
  return {gain,pan};
}

export function directWaveStereoBalance(midiPan,voicePan){
  const right=(1+voicePan)*.5;
  return [Math.sqrt((1-midiPan)*(1-right)),Math.sqrt(midiPan*right)];
}

export function sampleChannelAt(channel,key=60,velocity=100){
  if(!channel.sampleMap?.zones?.length)return channel;
  const zoneVelocity=Math.min(127,velocity);
  const zone=channel.sampleMap.zones.find(z=>key>=z.lowKey&&key<=z.highKey&&zoneVelocity>=(z.lowVelocity??0)&&zoneVelocity<=(z.highVelocity??127));
  if(!zone)return null;
  const own=channel.sampleSettings||{},defaults=zone.sampleSettings||{};
  const sampleSettings={...defaults,...own,envelope:{...defaults.envelope,...own.envelope}};
  return {...channel,sampleMap:undefined,rootKey:zone.rootKey,pitchCents:(channel.pitchCents||0)+(zone.tuneCents||0),
    sampleGain:bounded(zone.gain,0,16,1),samplePan:bounded(zone.pan,-1,1),
    oneShot:channel.oneShot??zone.oneShot,sampleSettings,
    sampleLowpass:directWaveLowpassAt(zone.directWaveLowpass,key,velocity),
    directWaveVoice:zone.directWaveVoice,
    sample:zone.sample,sampleData:zone.sampleData,samplePath:zone.samplePath};
}

// decodeAudioData resamples to the context rate. Read PCM directly to preserve
// the original sample rate and float headroom before the pitched playback stage.
export function readPcmWave(bytes,context){
  const view=new DataView(bytes),text=(at,n)=>String.fromCharCode(...new Uint8Array(bytes,at,n));
  if(view.byteLength<12||text(0,4)!=='RIFF'||text(8,4)!=='WAVE')return null;
  const limit=view.getUint32(4,true)+8;if(limit>view.byteLength)throw new Error('Обрезанный RIFF WAV.');
  let fmt,data,metadata={};
  for(let at=12;at+8<=limit;){
    const name=text(at,4),size=view.getUint32(at+4,true),start=at+8,end=start+size;
    if(end>limit)throw new Error('Повреждённый WAV chunk.');
    if(name==='fmt '&&size>=16){
      let format=view.getUint16(start,true);
      if(format===65534){
        if(size<40||view.getUint16(start+16,true)<22)return null;
        // Only standard PCM/IEEE GUIDs; do not interpret arbitrary codecs as PCM.
        const guid=new Uint8Array(bytes,start+24,16),tail=[0,0,0,0,16,0,128,0,0,170,0,56,155,113];
        if(!tail.every((v,i)=>guid[i+2]===v))return null;
        format=view.getUint16(start+24,true);
      }
      fmt={format,channels:view.getUint16(start+2,true),rate:view.getUint32(start+4,true),align:view.getUint16(start+12,true),bits:view.getUint16(start+14,true)};
    }
    if(name==='data'&&!data)data={start,size};
    if(name==='smpl'&&size>=36){
      const key=view.getUint32(start+12,true);if(key<=127)metadata.rootKey=key+view.getUint32(start+16,true)/4294967296;
      if(view.getUint32(start+28,true)>0&&size>=60&&view.getUint32(start+40,true)===0)
        metadata.loop={start:view.getUint32(start+44,true),end:view.getUint32(start+48,true)+1};
    }
    at=end+(size&1);
  }
  if(!fmt||!data)return null;
  const {format,channels,rate,align,bits}=fmt;
  if(![1,3].includes(format))return null;
  if(!(channels>=1&&channels<=8&&rate>=8000&&rate<=384000)||
    !(format===1?[8,16,24,32].includes(bits):[32,64].includes(bits))||align!==channels*bits/8||data.size%align)
    throw new Error('Неподдерживаемые параметры PCM WAV.');
  const frames=data.size/align;if(!frames||frames*channels>64000000)throw new Error('Слишком большой или пустой PCM WAV.');
  const buffer=context.createBuffer(channels,frames,rate),step=bits/8;
  for(let ch=0;ch<channels;ch++){
    const target=buffer.getChannelData(ch);
    for(let i=0,at=data.start+ch*step;i<frames;i++,at+=align){
      let value;
      if(format===3)value=bits===32?view.getFloat32(at,true):view.getFloat64(at,true);
      else if(bits===8)value=(view.getUint8(at)-128)/128;
      else if(bits===16)value=view.getInt16(at,true)/32768;
      else if(bits===32)value=view.getInt32(at,true)/2147483648;
      else {const n=view.getUint8(at)|(view.getUint8(at+1)<<8)|(view.getUint8(at+2)<<16);value=((n<<8)>>8)/8388608;}
      if(!Number.isFinite(value)||Math.abs(value)>3.402823466e38)throw new Error('Неконечный PCM WAV.');
      target[i]=value;
    }
  }
  metadata.sampleRate=rate;metadata.frames=frames;
  if(metadata.loop&&(metadata.loop.start>=metadata.loop.end||metadata.loop.end>frames))delete metadata.loop;
  return {buffer,metadata};
}

export async function decodeSample(bytes,context){
  const pcm=readPcmWave(bytes,context);if(pcm)return pcm;
  const normalized=browserAudio(bytes);
  return {buffer:await context.decodeAudioData(normalized.buffer),metadata:{}};
}

const processed=new WeakMap();
export function prepareSample(context,buffer,settings){
  const keys=['reverse','swapStereo','invertPolarity','removeDC','normalize'];
  if(!keys.some(k=>settings[k]))return buffer;
  const signature=keys.map(k=>+!!settings[k]).join('');let entries=processed.get(buffer);
  if(!entries){entries=new Map();processed.set(buffer,entries);}if(entries.has(signature))return entries.get(signature);
  const result=context.createBuffer(buffer.numberOfChannels,buffer.length,buffer.sampleRate);let peak=0;
  for(let ch=0;ch<buffer.numberOfChannels;ch++){
    const src=buffer.getChannelData(settings.swapStereo&&buffer.numberOfChannels===2?1-ch:ch),dst=result.getChannelData(ch);
    let mean=0;if(settings.removeDC){for(const x of src)mean+=x/src.length;}
    for(let i=0;i<src.length;i++){const v=(src[settings.reverse?src.length-1-i:i]-mean)*(settings.invertPolarity?-1:1);dst[i]=v;peak=Math.max(peak,Math.abs(v));}
  }
  if(settings.normalize&&peak>0)for(let ch=0;ch<result.numberOfChannels;ch++){const dst=result.getChannelData(ch);for(let i=0;i<dst.length;i++)dst[i]/=peak;}
  // Keep at most a few alternate prepared buffers per source while editing.
  if(entries.size>=4)entries.delete(entries.keys().next().value);entries.set(signature,result);return result;
}

export function envelopeLevel(env,time){
  if(time<env.delay)return 0;time-=env.delay;
  if(env.attack&&time<env.attack)return time/env.attack;time-=env.attack;
  if(time<env.hold)return 1;time-=env.hold;
  return env.decay&&time<env.decay?1+(env.sustain-1)*time/env.decay:env.sustain;
}
export function scheduleEnvelope(param,env,when,gate,elapsed,velocity){
  const off=elapsed+gate,level=env.enabled?envelopeLevel(env,Math.min(elapsed,off)):1;
  param.setValueAtTime(velocity*level,when);
  if(env.enabled){
    const points=[[env.delay,0,false],[env.delay+env.attack,1,env.attack>0],
      [env.delay+env.attack+env.hold,1,false],[env.delay+env.attack+env.hold+env.decay,env.sustain,env.decay>0]];
    for(const [t,value,ramp] of points)if(t>elapsed&&t<off)
      param[ramp?'linearRampToValueAtTime':'setValueAtTime'](velocity*value,when+t-elapsed);
    param.linearRampToValueAtTime(velocity*envelopeLevel(env,off),when+gate);
    if(env.release)param.linearRampToValueAtTime(0,when+gate+env.release);else param.setValueAtTime(0,when+gate);
  }
}

// Clip fades belong to timeline seconds, independently of sampler note envelopes.
export function audioClipLevel(event,time,duration){
  const gain=bounded(event.audioGain,0,16,1),attack=bounded(event.fadeInSeconds,0,3600),release=bounded(event.fadeOutSeconds,0,3600);
  return gain*Math.max(0,Math.min(1,attack?time/attack:1,release?(duration-time)/release:1));
}
export function scheduleClipEnvelope(param,event,when,elapsed,life,duration){
  const attack=bounded(event.fadeInSeconds,0,3600),release=bounded(event.fadeOutSeconds,0,3600),end=Math.min(duration,elapsed+life);
  param.setValueAtTime(audioClipLevel(event,elapsed,duration),when);
  const points=[attack,duration-release,attack&&release?duration*attack/(attack+release):0,end].filter(t=>t>elapsed&&t<=end).sort((a,b)=>a-b);
  let previous=elapsed;
  for(const time of points)if(time>previous){param.linearRampToValueAtTime(audioClipLevel(event,time,duration),when+time-elapsed);previous=time;}
}

// A registry belongs to one mixer graph, so preview cannot cut song voices.
export class CutGroups{
  constructor(){this.voices=new Set();}
  add(control,settings,when,end){
    for(const previous of this.voices){
      if(previous.end<=when){this.voices.delete(previous);continue;}
      if(settings.cut&&previous.by===settings.cut){previous.control.stopAt(when);previous.end=when;this.voices.delete(previous);}
    }
    const entry={control,by:settings.cutBy,end};this.voices.add(entry);return ()=>this.voices.delete(entry);
  }
}
