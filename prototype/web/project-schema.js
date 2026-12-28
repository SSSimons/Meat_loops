import {clamp} from './music.js';
import {normalizeInstrument} from './synth.js';
import {normalizeMasterEffects} from './master-effects.js';
import {compilePatcherControls} from './patcher-control-graph.js';
import {NIGHT_FX_TYPES,nightFxParameters} from './night-fx-model.js';
import {normalizeDirectWaveLowpass,normalizeDirectWaveVoice,sampleSettings,sampleSettingsOverrides} from './sampler.js';
import {normalizeInsertEQ} from './insert-eq.js';
import {DELAY2_FIELDS} from './classic-fx-controls.js';
import {BANK_LEVELS} from './delay-bank-dsp.js';
import {XY_TYPES,XY_CONTROLS} from './effector-dsp.js';
import {DELAY3_CONTROLS} from './delay3-color.js';
import {normalizeWaveTraveller} from './wave-traveller-dsp.js';

const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const requireObject=(x,label)=>{if(!object(x))throw new Error('Некорректный объект: '+label);};
const number=(x,fallback=0)=>Number.isFinite(Number(x))?Number(x):fallback;
export const MAX_PROJECT_BYTES=64*1024*1024,MAX_AUDIO_BYTES=40*1024*1024;

export function embeddedAudioBytes(src){
  if(typeof src!=='string')throw new Error('Некорректный сэмпл.');
  const match=/^data:audio\/[a-z0-9.+-]+;base64,/i.exec(src);
  if(!match)throw new Error('Некорректный формат сэмпла.');
  const data=src.slice(match[0].length);
  if(!data.length||data.length%4||/[^a-z0-9+/=]/i.test(data)||!/^[^=]*(?:==|=)?$/.test(data))throw new Error('Некорректный Base64 сэмпла.');
  return data.length/4*3-(data.endsWith('==')?2:data.endsWith('=')?1:0);
}

// Validate all executable/rendered shapes; opaque imported plugin state is kept.
// Only invoke on a newly parsed object, before replacing the active project.
export function validateOwnProject(value){
  requireObject(value,'project');
  if(!['pulse-project-v1','vital-project-v1'].includes(value.schema)||!Array.isArray(value.channels)||!Array.isArray(value.patterns)||!Array.isArray(value.clips))throw new Error('Это не проект Meat Loops.');
  if(!Number.isFinite(value.bpm)||value.bpm<10||value.bpm>999||!Number.isInteger(value.ppq)||value.ppq<1||value.ppq>9600)throw new Error('Некорректный темп или PPQ.');
  if(!value.channels.length||value.channels.length>512||!value.patterns.length||value.patterns.length>2048||value.clips.length>20000)throw new Error('Превышены ограничения формата проекта.');
  const limit=value.ppq*100000,ids=new Set(),patterns=new Set();let notes=0,audio=0,zones=0;
  const sampleSource=c=>{
    if(c.sampleData){audio+=embeddedAudioBytes(c.sampleData);if(audio>MAX_AUDIO_BYTES)throw new Error('Проект содержит больше 40 МБ аудио.');}
    if(c.sample!=null){requireObject(c.sample,'sample');if(c.sample.url&&!/^\/api\/(asset\/[a-f0-9]+|demo\/(kick|snare|hat)\.wav)$/.test(c.sample.url))throw new Error('Внешние ссылки сэмплов не поддержаны.');}
  };
  value.name=String(value.name||'Untitled').slice(0,200);
  value.loop=value.loop==null?true:value.loop===true;
  for(const c of value.channels){
    requireObject(c,'channel');
    if(!Number.isInteger(c.id)||ids.has(c.id)||!['synth','sample','unsupported'].includes(c.kind))throw new Error('Некорректные каналы.');
    ids.add(c.id);c.name=String(c.name||'Channel').slice(0,150);c.color=/^#[0-9a-f]{6}$/i.test(c.color)?c.color:'#b6d58b';
    if(c.midiOut!=null){
      requireObject(c.midiOut,'MIDI Out');
      const {port,channel}=c.midiOut;
      if(!Number.isInteger(port)||port<0||port>255||!Number.isInteger(channel)||channel<1||channel>16||c.kind!=='unsupported')throw new Error('Некорректный MIDI Out.');
      c.midiOut={port,channel};
    }
    c.volume=clamp(number(c.volume),0,1.5);c.pan=clamp(number(c.pan),-1,1);c.rootKey=clamp(Math.round(number(c.rootKey,60)),0,131);
    c.pitchCents=clamp(number(c.pitchCents),-9600,9600);
    if(c.mobileTuning!=null){
      if(!Number.isFinite(c.mobileTuning)||c.mobileTuning<0||c.mobileTuning>1)throw new Error('FLM · DirectWave tuning');
    }
    if(c.mobileEnabled!=null&&typeof c.mobileEnabled!=='boolean')throw new Error('FLM · Enable');
    if(c.tone!=null){requireObject(c.tone,'channel tone');c.tone={highpass:clamp(number(c.tone.highpass,20),20,20000),timbre:clamp(number(c.tone.timbre,.5),0,1)};}
    if(c.sampleSettings!=null){requireObject(c.sampleSettings,'sampleSettings');if(c.sampleSettings.envelope!=null)requireObject(c.sampleSettings.envelope,'sample envelope');c.sampleSettings=c.sampleMap?.zones?.length?sampleSettingsOverrides(c):sampleSettings(c);}
    if(c.kind==='synth')c.instrument=normalizeInstrument(c.instrument);
    if(c.waveTraveller!=null){if(c.kind!=='sample')throw new Error('Wave Traveller требует исходный сэмпл.');c.waveTraveller=normalizeWaveTraveller(c.waveTraveller);}
    sampleSource(c);
    if(c.sampleMap!=null){
      requireObject(c.sampleMap,'sample map');const map=c.sampleMap.zones;
      if(!Array.isArray(map)||!map.length||map.length>128)throw new Error('Некорректная карта сэмплов.');
      for(const z of map){
        requireObject(z,'sample zone');
        for(const key of ['lowKey','highKey','rootKey'])if(!Number.isInteger(z[key])||z[key]<0||z[key]>131)throw new Error('Некорректная высота зоны.');
        if(z.lowKey>z.highKey)throw new Error('Некорректный диапазон зоны.');
        z.lowVelocity??=0;z.highVelocity??=127;
        if(!Number.isInteger(z.lowVelocity)||!Number.isInteger(z.highVelocity)||z.lowVelocity<0||z.highVelocity>127||z.lowVelocity>z.highVelocity)throw new Error('Некорректная velocity зоны.');
        if(z.samplePath!=null&&(typeof z.samplePath!=='string'||z.samplePath.length>2048||z.samplePath.includes('\0')))throw new Error('Некорректный путь зоны.');
        z.tuneCents=clamp(number(z.tuneCents),-9600,9600);sampleSource(z);
          z.gain=clamp(number(z.gain,1),0,16);z.pan=clamp(number(z.pan),-1,1);
          if(z.directWaveLowpass!=null){
            z.directWaveLowpass=normalizeDirectWaveLowpass(z.directWaveLowpass);
            if(!z.directWaveLowpass)throw new Error('Некорректный фильтр зоны DirectWave.');
          }
          if(z.directWaveVoice!=null){
            z.directWaveVoice=normalizeDirectWaveVoice(z.directWaveVoice);
            if(!z.directWaveVoice)throw new Error('Некорректные уровни зоны DirectWave.');
          }
          if(z.oneShot!=null)z.oneShot=z.oneShot===true;
          if(z.sampleSettings!=null){requireObject(z.sampleSettings,'zone sample settings');if(z.sampleSettings.envelope!=null)requireObject(z.sampleSettings.envelope,'zone sample envelope');z.sampleSettings=sampleSettings(z);}
        if(++zones>2048)throw new Error('Слишком много зон сэмплера.');
      }
    }
    c.mixerInsert=clamp(Math.round(number(c.mixerInsert)),0,500);
    if(c.polyphony!=null){requireObject(c.polyphony,'polyphony');c.polyphony={...c.polyphony,mono:c.polyphony.mono===true,portamento:c.polyphony.portamento===true,slideRaw:clamp(number(c.polyphony.slideRaw),0,65535)};}
    if(c.portamentoTicks!=null)c.portamentoTicks=clamp(number(c.portamentoTicks),0,value.ppq*8);
  }
  const byte=v=>Number.isInteger(v)&&v>=0&&v<128;
  const midiTick=v=>Number.isInteger(v)&&v>=0&&v<=limit;
  let midiCount=0;
  if(value.midiMeta!=null&&(!Array.isArray(value.midiMeta)||value.midiMeta.length>100000||
    value.midiMeta.some(e=>!Array.isArray(e)||!midiTick(e[0])||![1,2,5,6,7,88,89].includes(e[1])||
      e.length>1026||e.slice(2).some(v=>!Number.isInteger(v)||v<0||v>255))))throw new Error('MIDI · Meta');
  for(const c of value.channels){
    if(c.midiChannel!=null&&(!byte(c.midiChannel)||c.midiChannel>15)||c.midiPort!=null&&!byte(c.midiPort))throw new Error('MIDI · Channel');
  }
  for(const p of value.patterns){
    requireObject(p,'pattern');
    if(p.midi!=null){
      const {channel,controls}=p.midi;
      if(!ids.has(channel)||!Array.isArray(controls)||(midiCount+=controls.length)>400000||
        controls.some((e,i)=>!Array.isArray(e)||e.length!==4||!midiTick(e[0])||i&&e[0]<controls[i-1][0]||
          ![10,11,12,13,14].includes(e[1])||!byte(e[2])||!byte(e[3])))throw new Error('MIDI · CC');
    }
    if(!Number.isInteger(p.id)||patterns.has(p.id)||!Number.isFinite(p.length)||p.length<1||p.length>limit||!Array.isArray(p.notes))throw new Error('Некорректный паттерн.');
    patterns.add(p.id);p.name=String(p.name||'Pattern').slice(0,150);
    for(const n of p.notes){
      requireObject(n,'note');
      if(n.midiRelease!=null&&!byte(n.midiRelease)||n.midiGate!=null&&!midiTick(n.midiGate))throw new Error('MIDI · Note Off');
      if(!ids.has(n.channel)||!Number.isFinite(n.start)||n.start<0||n.start>limit||!Number.isFinite(n.length)||n.length<1||n.length>value.ppq*4096||!Number.isInteger(n.key)||n.key<0||n.key>131||!Number.isFinite(n.velocity)||n.velocity<0||n.velocity>128)throw new Error('Некорректная нота.');
      n.pan=clamp(number(n.pan),-1,1);n.finePitch=clamp(number(n.finePitch,120),0,240);n.id='n'+crypto.randomUUID();
      n.flags=clamp(Math.round(number(n.flags)),0,65535);n.slide=n.slide===true||!!(n.flags&8);n.portamento=n.portamento===true;n.colorGroup=clamp(Math.round(number(n.colorGroup)),0,15);
      if(++notes>100000)throw new Error('Слишком много нот.');
    }
  }
  for(const c of value.clips){
    requireObject(c,'clip');c.offset??=0;
    for(const [key,min,max] of [['audioRate',1/16,16],['sourceSecondsPerBeat',1/1024,60]]){
      if(c[key]!=null&&(c.kind!=='audio'||!Number.isFinite(c[key])||c[key]<min||c[key]>max))throw new Error('Warp · rate');
    }
    if(c.audioRate!=null&&c.sourceSecondsPerBeat!=null)throw new Error('Warp · rate');
    for(const key of ['sourceOffsetSeconds','sourceEndSeconds'])if(c[key]!=null&&
      (c.kind!=='audio'||!Number.isFinite(c[key])||c[key]<0||c[key]>3600))throw new Error('Некорректное смещение аудиоклипа.');
    if(c.sourceEndSeconds!=null&&c.sourceEndSeconds<(c.sourceOffsetSeconds??0))throw new Error('Конец аудиоклипа раньше начала.');
    for(const [key,max] of [['audioGain',16],['fadeInSeconds',3600],['fadeOutSeconds',3600]])if(c[key]!=null&&(c.kind!=='audio'||!Number.isFinite(c[key])||c[key]<0||c[key]>max))throw new Error('Некорректный уровень/fade аудиоклипа.');
    if(!Number.isFinite(c.start)||c.start<0||c.start>limit||!Number.isFinite(c.length)||c.length<=0||c.length>limit||!Number.isFinite(c.offset)||c.offset<0||c.offset>limit||!Number.isInteger(c.track)||c.track<0||c.track>499||!['pattern','audio','automation'].includes(c.kind)||(c.kind==='pattern'?!patterns.has(c.ref):!ids.has(c.ref)))throw new Error('Некорректный клип.');
  }
  value.report??={format:'VITAL',warnings:[]};requireObject(value.report,'report');
  const r=value.report;r.warnings??=[];
  for(const key of ['format','source','version'])if(r[key]!=null)r[key]=String(r[key]).slice(0,500);
  if(!Array.isArray(r.warnings)||r.warnings.length>10000||r.warnings.some(x=>typeof x!=='string'))throw new Error('Некорректные предупреждения импорта.');
  if(r.dependencies!=null&&(!Array.isArray(r.dependencies)||r.dependencies.length>512||r.dependencies.some(x=>!object(x))))throw new Error('Некорректный список инструментов.');
  if(r.unknownEventCounts!=null){requireObject(r.unknownEventCounts,'unknownEventCounts');if(Object.values(r.unknownEventCounts).some(n=>!Number.isSafeInteger(n)||n<0))throw new Error('Некорректная статистика импорта.');}
  if(value.mixer!=null){
    requireObject(value.mixer,'mixer');const inserts=value.mixer.inserts??=[];
    value.mixer.pdc=value.mixer.pdc!==false;
    if(!Array.isArray(inserts)||inserts.length>501)throw new Error('Некорректный микшер.');
    const seen=new Set();
    for(const insert of inserts){
      requireObject(insert,'insert');if(!Number.isInteger(insert.id)||insert.id<0||insert.id>500||seen.has(insert.id))throw new Error('Некорректный канал микшера.');seen.add(insert.id);
      insert.effects??=[];
      if(!Array.isArray(insert.effects)||insert.effects.length>32||insert.effects.some(f=>!object(f)))throw new Error('Некорректный список эффектов.');
      for(const fx of insert.effects)if(fx.type==='parametricEQ'&&fx.bands!=null&&(!Array.isArray(fx.bands)||fx.bands.some(b=>!object(b))))throw new Error('Некорректные полосы эквалайзера.');
      insert.effects=normalizeMasterEffects(insert.effects);
      if(insert.eq!=null){requireObject(insert.eq,'Insert EQ');if(insert.eq.bands!=null&&(!Array.isArray(insert.eq.bands)||insert.eq.bands.some(b=>!object(b))))throw new Error('Некорректный Insert EQ.');insert.eq=normalizeInsertEQ(insert.eq);}
      if(insert.routes!=null){
        if(!Array.isArray(insert.routes)||insert.routes.length>501)throw new Error('Некорректная маршрутизация.');
        for(const route of insert.routes){if(typeof route==='number'){if(!Number.isInteger(route)||route<0||route>500)throw new Error('Некорректный send.');}
          else{requireObject(route,'send');if(!Number.isInteger(route.to)||route.to<0||route.to>500||route.amount!=null&&!Number.isFinite(route.amount))throw new Error('Некорректный send.');route.amount=clamp(number(route.amount,1),0,2);route.kind=route.kind==='sidechain'?'sidechain':'audio';route.feedback=route.feedback===true;route.feedbackDelayMs=clamp(number(route.feedbackDelayMs,10),5,2000);}}
        insert.routes=insert.routes.map(r=>typeof r==='number'?{to:r,amount:1,kind:'audio'}:r);
      }
    }
    value.mixer.inserts=inserts;
  }
  const inserts=new Map((value.mixer?.inserts||[]).map(i=>[i.id,i]));let automationPoints=0;
  const macroTargets=new WeakMap();
  const target=t=>{
    if(t==null)return null;requireObject(t,'automation target');
    if(t.scope==='tempo'&&t.parameter==='bpm')return {scope:'tempo',parameter:'bpm'};
    if(t.scope==='channel'&&ids.has(t.id)&&(['volume','pan','highpass','timbre','mobileEnable','mobilePitch','mobileCutoff','mobileRelease'].includes(t.parameter)||t.parameter==='flexCutoff'&&value.channels.find(c=>c.id===t.id)?.instrument?.engine==='flex'))return {scope:t.scope,id:t.id,parameter:t.parameter,...(t.approximate?{approximate:true}:{})};
    if(t.scope==='insert'&&inserts.has(t.id)&&['volume','pan'].includes(t.parameter))return {scope:t.scope,id:t.id,parameter:t.parameter};
    if(t.scope==='send'&&inserts.has(t.id)&&inserts.has(t.to)&&t.parameter==='amount')return {scope:t.scope,id:t.id,to:t.to,parameter:t.parameter};
    if(t.scope==='effect'&&inserts.has(t.id)&&Number.isInteger(t.slot)){
      const effect=inserts.get(t.id).effects.find((e,i)=>(e.slot??i)===t.slot);
      if(effect&&effect.type!=='unsupported'&&['wet','enabled'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='patcher'&&typeof t.parameter==='string'){
        if(!macroTargets.has(effect))macroTargets.set(effect,new Set(compilePatcherControls(effect.graph).macros.map(c=>c.key)));
        if(macroTargets.get(effect).has(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      }
      if(effect?.type==='parametricEQ'&&Number.isInteger(t.band)&&t.band>=0&&t.band<7&&['frequency','gainDb'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,band:t.band,parameter:t.parameter};
      if(effect?.type==='transientProcessor'&&['attackRaw','driveRaw','releaseRaw','gainRaw','attackShape','releaseShape','splitRaw','balanceRaw','processEnabled'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='fruityFilter'&&['cutoff','resonance','lowpass','bandpass','highpass','doubleFilter'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='waveshaper'&&['preRaw','mixRaw','postRaw'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='fastDist'&&['preRaw','thresholdRaw','mode','mixRaw','postRaw'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='fastLP'&&['cutoff','resonance'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='patcherGain'&&(effect.sourcePlugin||effect.name)==='Fruity Balance'&&t.parameter==='volume')return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='delay2'&&DELAY2_FIELDS.includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='delayBank'&&BANK_LEVELS.includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(XY_TYPES.includes(effect?.type)&&typeof t.parameter==='string'&&Object.hasOwn(XY_CONTROLS,t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='delay3'&&Object.hasOwn(DELAY3_CONTROLS,t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='pitchShifter'&&(t.parameter==='mix'||t.parameter==='pitchCents'&&effect.engine==='granular'||t.parameter==='formantCents'&&effect.engine==='fft'))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='pitcher'&&['speed','fineCents','gender'].includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect?.type==='lovePhilter'&&(['modX','modY'].includes(t.parameter)||typeof t.parameter==='string'&&/^bank[0-7](Cutoff|Resonance|CutoffAmount)$/.test(t.parameter)&&effect.banks.some(b=>b.index===Number(t.parameter[4]))))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
      if(effect&&NIGHT_FX_TYPES.has(effect.type)&&nightFxParameters(effect.type).includes(t.parameter))return {scope:t.scope,id:t.id,slot:t.slot,parameter:t.parameter};
    }
    throw new Error('Неподдержанная цель автоматизации.');
  };
  const lane=(a,recorded=false)=>{
    requireObject(a,'automation');if(!Array.isArray(a.points)||a.points.length>100000)throw new Error('Некорректная automation curve.');
    let previous=-1;
    for(const p of a.points){requireObject(p,'automation point');if(!Number.isFinite(p.tick)||p.tick<previous||p.tick<0||p.tick>limit||!Number.isFinite(p.value)||Math.abs(p.value)>999||p.tension!=null&&!Number.isFinite(p.tension))throw new Error('Некорректная точка автоматизации.');
      previous=p.tick;p.tension=clamp(number(p.tension),-1,1);p.curve=['hold','linear','curve','flCurve'].includes(p.curve)?p.curve:'linear';if(++automationPoints>100000)throw new Error('Слишком много точек автоматизации.');}
    a.name=String(a.name||'Automation').slice(0,200);a.enabled=a.enabled!==false;
    if(recorded){a.target=target(a.target);if(a.target?.scope==='tempo'&&a.points.some(p=>p.value<10||p.value>999||p.curve!=='hold'))throw new Error('Неподдержанная кривая BPM.');}
    else{if(!ids.has(a.channel)||!Array.isArray(a.links)||a.links.length>512)throw new Error('Некорректная automation lane.');
      a.minRaw=clamp(number(a.minRaw),0,12800);a.maxRaw=clamp(number(a.maxRaw,12800),0,12800);
      if(a.points.some(p=>p.value<0||p.value>1))throw new Error('Automation control должен быть 0..1.');
      if(a.valueDomain!=null&&a.valueDomain!=='flNormalizedTempo')throw new Error('Неподдержанная шкала automation clip.');
      if(a.valueDomain==='flNormalizedTempo'&&(a.links.some(l=>l.target?.scope!=='tempo')||a.points.some((p,i)=>i&&p.tick>a.points[i-1].tick&&Math.abs(p.value-a.points[i-1].value)>1e-7)))throw new Error('Неподдержанная плавная tempo clip.');
      for(const link of a.links){requireObject(link,'automation link');link.target=target(link.target);link.supported=!!link.target;if(link.target?.scope==='tempo'&&a.valueDomain!=='flNormalizedTempo')throw new Error('Неподдержанная шкала tempo clip.');}}
  };
  value.automation??=[];if(!Array.isArray(value.automation)||value.automation.length>512)throw new Error('Некорректный список automation lanes.');
  for(const a of value.automation)lane(a);
  for(const p of value.patterns){p.automation??=[];if(!Array.isArray(p.automation)||p.automation.length>10000)throw new Error('Некорректные pattern events.');for(const a of p.automation)lane(a,true);}
  value.schema='vital-project-v1';if(r.format==='PULSE')r.format='VITAL';return value;
}
