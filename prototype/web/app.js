import {exportAls} from './als-export.js';
import {previewProject} from './project-preview.js';
import {transferTracks} from './project-transfer.js';
import {exportFlp,exportFlpZip} from './flp-export.js';
import {embedAudio} from './dawproject-audio.js';
import {readMidi,writeMidi} from './midi-file.js';
import {collectArrangement,losses} from './project-exchange.js';
import {exportDawproject,importDawproject} from './dawproject.js';
import {mountMobileUI,studioIcon} from './mobile-ui.js';
import {t} from './i18n.js';
import {APP_VERSION} from './app-version.js';
import {mountVoiceRecorder} from './voice-recorder-ui.js';
import {tempoClock,compileAutomation,automationSegments} from './automation.js';
import {AudioEngine,PAUSE_FADE_SECONDS} from './audio.js';
import {validateOwnProject,embeddedAudioBytes,MAX_PROJECT_BYTES,MAX_AUDIO_BYTES} from './project-schema.js';
import {captureHistory,restoreHistory,trimHistory} from './history.js';
import {clamp,noteName,encodeWav,planProject} from './music.js';
import {browserAudio} from './audio-formats.js';
import {decodeSample} from './sampler.js';
import {fetchSampleBytes} from './sample-fetch.js';
import {renderSamplerEditor} from './sampler-editor.js';
import {INSTRUMENTS,IMPORTED_INSTRUMENTS,PRESETS,normalizeInstrument} from './synth.js';
import {renderSytrusEditor} from './sytrus-editor.js';
import {renderFlexEditor} from './flex-editor.js';
import {standaloneProject,instrumentLabel,normalizeChannel} from './instrument-model.js';
import {appendEffect,removeProjectEffect} from './effect-catalog.js';
import {normalizeMasterEffects} from './master-effects.js';
import {mountWavExport} from './wav-export-ui.js';
import {renderEffectEditor} from './effect-editor.js';
import {WindowManager} from './windows.js';
import {renderSoftClipper} from './soft-clipper-editor.js';
import {renderAutomationEditor} from './automation-editor.js';
import {renderMixerRouting} from './mixer-editor.js';
import {mixerRouting} from './mixer-routing.js';
import {portamentoTicks} from './articulation.js';
import {activeNoteColor} from './piano-colors.js';
import {readTransportMode,saveTransportMode,nextTransportMode,formatMusicalPosition,formatElapsedTime,createTransportClockCache} from './transport-display.js';
import {planRelink} from './sample-recovery.js';
import {sampleReferences} from './sampler.js';
import {velocityAt,velocityMarkers,velocityHit,velocityTouchHit,VELOCITY_PADDING} from './velocity-lane.js';
import {cloneEvent,NoteMemory,PlaybackMarkers,dragGridTick,pointerGridTick} from './editor-state.js';
import {LiveInput} from './live-input.js';
import {mountPerformance} from './performance-ui.js';

const $=id=>document.getElementById(id);
const versionBadge=document.querySelector('.brand .version');if(versionBadge)versionBadge.textContent=APP_VERSION;
const engine=window.vitalDesktop?.createEngine?.()||new AudioEngine();
const transportClock=createTransportClockCache();
let transportDisplayMode=readTransportMode();
const windows=new WindowManager({onLayout:()=>{if(project){cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(()=>{renderPiano();renderPlaylist();renderVelocity();});}}});
let layoutFrame=0;
let voiceRecorder=null,mobile=null,performanceView=null;
const instrumentWindows=new Map();
const effectWindows=new Map();
let project,selectedChannel=3,patternId=1,mode='pattern',selectedNote=null,selectedClip=null;
let zoom=54,rackBar=0,seekTick=0,libraryKind='sample',libraryTimer,toastTimer,busy=false;
let undoStack=[],redoStack=[],drag=null,assignChannel=null,libraryPack='';
let fxInsert=0,fxExpanded=null;
let mixerView='inserts',automationWindow=null,routingWindow=null,routingInsert=0,lastMeterTime=0;
let newSlide=false,newPorta=false,newColor=0,playlistFocus=null;
let playlistDropWidth=0,playlistDropTrack=0;
let libraryGeneration=0,libraryLoading=false,libraryHasMore=false,libraryFailed=false,libraryRetryMore=false,libraryFilterKey='';
let ROW=14,PT=34,PB=22;
const HIGH=131,LOW=0,RULER=22,PL=78,PR=22;
const SAMPLE_DRAG='application/vital-sample';
const currentPattern=()=>project.patterns.find(p=>p.id===patternId)||project.patterns[0];
const currentChannel=()=>project.channels.find(c=>c.id===selectedChannel)||project.channels[0];
const snapTicks=()=>Math.max(1,project.ppq*Number($('snap').value));
const uid=prefix=>prefix+crypto.randomUUID();
let noteMemory=new NoteMemory(),playbackMarkers=new PlaybackMarkers();
const startTick=()=>playbackMarkers.get(mode,patternId);
function noteDefaults(){return {length:project.ppq*Number($('noteLength').value),velocity:Number($('velocity').value),pan:0,finePitch:120,slide:newSlide,portamento:newPorta,colorGroup:newColor,flags:0x4000|(newSlide?8:0)};}
function rememberNote(note){if(note)noteMemory.remember(note);}
function showNoteDefaults(note){
  if(!note)return;
  const beats=note.length/project.ppq,select=$('noteLength');
  let option=Array.from(select.options).find(o=>Number(o.value)===beats);
  if(!option){option=select.querySelector('[data-remembered]')||element('option');option.dataset.remembered='true';option.value=beats;option.textContent=`${Math.round(beats*1000)/1000} beats`;select.append(option);}
  select.value=option.value;
  $('velocity').value=note.velocity;$('velocityValue').textContent=note.velocity;
}
function selectStart(tick,end=planProject(project,mode,patternId).end,seek=true){
  seekTick=playbackMarkers.select(mode,patternId,tick,end);
  if(seek&&engine.playing){try{engine.seek(seekTick);}catch(ex){stop(false);toast(ex.message,true);}}
  updatePlayheads();
}

function element(tag,className,text) {
  const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e;
}
function toast(message,error=false) {
  $('toast').textContent=message;$('toast').classList.toggle('error',error);$('toast').classList.add('visible');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),error?7000:3500);
  $('status').textContent=message;
}
async function api(path,body) {
  const response=await fetch(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const value=await response.json();if(!response.ok)throw new Error(value.error||`HTTP ${response.status}`);return value;
}
function stop(reset=true,allowTail=false,tailLimitSeconds=null) {
  voiceRecorder?.stop();
  performanceView?.stop();
  engine.stop({allowTail,tailLimitSeconds});$('playBtn').textContent='▶';$('playBtn').classList.remove('running');$('playBtn').setAttribute('aria-label','Воспроизвести');
  if(reset)seekTick=startTick();updatePlayheads();
}
function snapshot(stopTransport=false) {
  undoStack.push(captureHistory(project));redoStack=[];trimHistory(undoStack,redoStack);
  if(stopTransport)stop(false);
}
function changed() {rememberNote(currentPattern().notes.find(n=>n.id===selectedNote));selectedClip=null;engine.pruneCache(project);render();}
function undo(redo=false) {
  const from=redo?redoStack:undoStack,to=redo?undoStack:redoStack;
  if(!from.length)return;stop();to.push(captureHistory(project));project=restoreHistory(from.pop());trimHistory(undoStack,redoStack);engine.pruneCache(project);
  selectedNote=null;selectedClip=null;sanitizeSelection();render();renderReport();refreshInstrumentWindows();refreshEffectWindows();if(windows.items.get('effectPanel')?.open)renderMixerEffects();
  if(automationWindow?.open)openAutomation();if(routingWindow?.open){if(project.mixer?.inserts?.some(i=>i.id===routingInsert))openRouting(routingInsert);else windows.close(routingWindow.id);}
}
function sanitizeSelection() {
  if(!project.channels.some(c=>c.id===selectedChannel))selectedChannel=project.channels[0].id;
  if(!project.patterns.some(p=>p.id===patternId))patternId=project.patterns[0].id;
}
function setProject(value) {
  const candidate=standaloneProject(validateOwnProject(value));
  const previous={project,selectedChannel,patternId,mode,selectedNote,selectedClip,rackBar,seekTick,noteMemory,playbackMarkers,playlistDropWidth,playlistDropTrack};
  stop();rackViews.clear();playlistDropWidth=playlistDropTrack=0;project=candidate;
  performanceView?.reset();
  patternId=project.patterns.find(p=>p.notes.length)?.id||project.patterns[0].id;
  selectedChannel=project.patterns.find(p=>p.id===patternId)?.notes[0]?.channel??project.channels[0].id;
  if(project.report?.format==='DEMO')selectedChannel=3;
  selectedNote=null;selectedClip=null;rackBar=0;mode=project.clips.length?'song':'pattern';
  seekTick=0;noteMemory=new NoteMemory();playbackMarkers=new PlaybackMarkers();
  try{render();centerPiano();renderReport();}
  catch(error){
    ({project,selectedChannel,patternId,mode,selectedNote,selectedClip,rackBar,seekTick,noteMemory,playbackMarkers,playlistDropWidth,playlistDropTrack}=previous);
    rackViews.clear();if(project){render();renderReport();}throw error;
  }
  clearSamplePlacement();
  for(const w of effectWindows.values())windows.destroy(w.window.id);effectWindows.clear();
  for(const w of instrumentWindows.values())windows.destroy(w.id);instrumentWindows.clear();windows.close('effectPanel');
  if(typeof automationWindow!=='undefined'&&automationWindow)windows.close(automationWindow.id);
  if(typeof routingWindow!=='undefined'&&routingWindow)windows.close(routingWindow.id);
  undoStack=[];redoStack=[];$('undoBtn').disabled=true;$('redoBtn').disabled=true;engine.pruneCache(project);
  const firstClip=[...project.clips].sort((a,b)=>a.start-b.start||a.track-b.track)[0];
  playlistFocus=firstClip?{track:firstClip.track,start:firstClip.start}:null;
  if(playlistFocus&&(!mobile?.active||mobile.panel==='playlist'))renderPlaylist();
  $('status').textContent=`${project.name} · ${project.patterns.reduce((sum,p)=>sum+p.notes.length,0)} нот · ${project.channels.length} каналов`;
}


function inspectProject(raw,fromMidi=false){
  const value=standaloneProject(validateOwnProject(raw));
  $('status').textContent=project.name;
  previewProject(value,{
    fromMidi,prepareSamples,attachSamples,
    makeEngine:()=>new AudioEngine(),level:()=>Number($('masterVolume').value),
    beforePlay:()=>{
      if(busy||voiceRecorder?.recording)throw new Error('Дождитесь завершения текущей операции.');
      if(engine.playing)stop(false);
    },
    cursor:mode==='song'?Math.round(engine.playing?engine.tick():seekTick):0,
    apply(action,ids,options){
      if(busy)throw new Error('Дождитесь завершения текущей операции.');
      if(action==='merge'){
        const result=transferTracks(project,options.source,ids,{...options,patternId});
        snapshot(true);project=result.project;selectedChannel=result.channel;selectedNote=null;
        if(result.pattern!=null)patternId=result.pattern;
        mode=result.added?'song':'pattern';seekTick=result.added?options.at:0;
        if(result.added)playlistFocus={track:result.firstRow,start:options.at};
        changed();renderReport();centerPiano();refreshInstrumentWindows();
        toast(t('Добавить в проект')+' · '+ids.size);
        return;
      }
      if(fromMidi||action==='append'&&value.report.format==='FSC'){
        const keep=(_,i)=>ids.has(value.channels[i].id);
        const tempo=value.patterns[0].automation.find(l=>l.target.scope==='tempo');
        const patterns=fromMidi?value.patterns.filter(keep):options.source.patterns,clips=fromMidi?value.clips.filter(keep):[];
        if(!patterns.some(p=>p.notes.length))throw new Error('Нет поддерживаемых нот.');
        if(action==='append'){
          const scale=project.ppq/value.ppq,notes=[];
          for(const p of patterns)for(const n of p.notes)if(ids.has(n.channel))notes.push({...n,id:uid('n'),channel:selectedChannel,
            start:Math.round(n.start*scale),length:Math.max(1,Math.round(n.length*scale)),midiGate:undefined});
          if(project.patterns.reduce((sum,p)=>sum+p.notes.length,notes.length)>100000)throw new Error('Превышены ограничения формата проекта.');
          snapshot(true);
          const pattern=currentPattern();
          for(const note of notes){pattern.notes.push(note);pattern.length=Math.max(pattern.length,note.start+note.length);}
          changed();centerPiano();toast(value.report.format+' → Piano Roll · '+notes.length);return;
        }
        if(tempo&&!patterns[0].automation.includes(tempo))patterns[0].automation.push(tempo);
        setProject({...value,patterns,clips,channels:value.channels.filter(keep)});
      }else setProject(value);
      windows.show('reportDrawer');
    }
  });
}

// Look only at central directory names so ordinary sample packs retain their drop behavior.
async function hasProjectFile(file){
  if(!/\.zip$/i.test(file.name)||file.size>64*1024*1024)return false;
  const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
  const u32=i=>view.getUint32(i,true),u16=i=>view.getUint16(i,true);
  for(let end=bytes.length-22;end>=Math.max(0,bytes.length-65557);end--){
    if(u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length)continue;
    let pos=u32(end+16);
    for(let i=0;i<Math.min(8192,u16(end+10))&&pos+46<=end&&u32(pos)===0x02014b50;i++){
      const len=u16(pos+28),next=pos+46+len;
      if(len>=4&&next<=end&&String.fromCharCode(...bytes.subarray(next-4,next)).toLowerCase().match(/^\.(flp|als|flm)$/))return true;
      pos=next+u16(pos+30)+u16(pos+32);
    }
    break;
  }
  return false;
}
async function importFile(file) {
  if(!file)return;if(file.size>64*1024*1024)return toast('Лимит файла — 64 МБ.',true);
  windows.close('importDialog');$('status').textContent='Чтение проекта…';
  try {
    let value;
    if(/\.midi?$/i.test(file.name))value=readMidi(await file.arrayBuffer(),file.name);
    else if(/\.dawproject$/i.test(file.name))value=await importDawproject(file);
    else if(file.name.toLowerCase().endsWith('.json'))value=JSON.parse(await file.text());
    else {
      const response=await fetch('/api/import',{method:'POST',headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':'application/octet-stream'},body:await file.arrayBuffer()});
      value=await response.json();if(!response.ok)throw new Error(value.error);
    }
    inspectProject(value,/\.midi?$/i.test(file.name));
  }catch(ex){toast(t('Импорт')+' · '+t(ex.message),true);}
  finally{$('projectFile').value='';}
}
function download(blob,name) {
  if(window.vitalDesktop?.download)return window.vitalDesktop.download(blob,name).catch(ex=>toast(ex.message,true));
  const url=URL.createObjectURL(blob),link=element('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function dataUrl(file) {return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Не удалось прочитать файл.'));reader.readAsDataURL(file);});}
async function saveProject() {
  try {
    const saved=structuredClone(project);let total=0;
    const sources=sampleReferences(saved);
    for(const {sample:c} of sources)if(c.sampleData)total+=embeddedAudioBytes(c.sampleData);
    if(total>MAX_AUDIO_BYTES)throw new Error('Переносимый проект ограничен 40 МБ аудио.');
    for(const {sample:c,name} of sources)if(!c.sampleData&&c.sample?.url) {
      const response=await fetch(c.sample.url);if(!response.ok)throw new Error('Не удалось сохранить сэмпл '+name);
      const blob=await response.blob();total+=blob.size;
      if(total>MAX_AUDIO_BYTES)throw new Error('Переносимый проект ограничен 40 МБ аудио.');
      c.sampleData=await dataUrl(new Blob([blob],{type:blob.type.startsWith('audio/')?blob.type:'audio/wav'}));
    }
    const blob=new Blob([JSON.stringify(saved,null,2)],{type:'application/json'});
    if(blob.size>MAX_PROJECT_BYTES)throw new Error('Сохранённый проект превышает лимит импорта 64 МБ.');
    if(await download(blob,`${saved.name.replace(/[<>:"/\\|?*]/g,'_')}.vital.json`)===false)return;
    toast('Проект и назначенные сэмплы сохранены в .vital.json.');
  } catch(ex){toast(ex.message,true);}
}
async function assignSample(file,cid=selectedChannel) {
  if(!file)return;
  const target=project,channel=target.channels.find(c=>c.id===cid);
  const current=()=>project===target&&project.channels.includes(channel);if(!channel)return;
  if(file.size>24*1024*1024)return toast('Сэмпл больше 24 МБ.',true);
  try {
    if(/\.wv$/i.test(file.name)) {
      const result=await uploadSampleFiles([file]);const sample=await api('/api/library/open',{id:result.items[0].id});
      await engine.loadSamples({channels:[{name:file.name,kind:'sample',sample}]},await engine.ready());
      if(!current())return;
      snapshot();const c=channel;c.kind='sample';delete c.midiOut;delete c.sampleMap;delete c.waveTraveller;c.sample=sample;c.sampleData=null;c.samplePath=sample.path;c.name=file.name.replace(/\.[^.]+$/,'');selectedChannel=cid;changed();refreshInstrumentWindows();return;
    }
    const normalized=browserAudio(await file.arrayBuffer());
    const src=await dataUrl(new Blob([normalized.buffer],{type:normalized.type||file.type||'audio/wav'}));
    const context=await engine.ready();const {buffer,metadata}=await decodeSample(normalized.buffer,context);
    if(!current())return;
    snapshot();const c=channel;
    c.kind='sample';delete c.midiOut;delete c.sampleMap;delete c.waveTraveller;c.sampleData=src;c.samplePath='';c.sample={name:file.name,resolved:true,url:null,path:''};engine.cache.set(src,buffer);engine.sampleMetadata.set(src,metadata);
    c.name=file.name.replace(/\.[^.]+$/,'');selectedChannel=cid;changed();refreshInstrumentWindows();toast('Назначен сэмпл: '+file.name);
  }catch(ex){toast('Сэмпл не прочитан: '+ex.message,true);}
}
function requestSample(cid) {assignChannel=cid;$('sampleFile').click();}

function displayFormat(format){return !format||format==='VITAL'?'ML':format;}
function render() {
  if(!project)return;transportClock.invalidate();sanitizeSelection();
  $('projectName').textContent=project.name;$('projectName').title=project.name;$('formatBadge').textContent=displayFormat(project.report?.format);$('bpm').value=project.bpm;
  $('patternMode').classList.toggle('active',mode==='pattern');$('songMode').classList.toggle('active',mode==='song');
  $('patternSelect').replaceChildren(...project.patterns.map(p=>{const option=element('option','',p.name);option.value=p.id;return option;}));$('patternSelect').value=patternId;
  if(document.body.dataset.view==='playlist'&&!mobile?.active)renderPatternBank();
  $('undoBtn').disabled=!undoStack.length;$('redoBtn').disabled=!redoStack.length;
  $('pianoChannel').textContent=currentChannel().name+' / '+instrumentLabel(currentChannel());$('pianoChannel').style.color=activeNoteColor(currentChannel().color);
  renderEngineStatus();
  const total=project.patterns.reduce((n,p)=>n+p.notes.length,0);
  $('projectStats').textContent=`${project.channels.length} CH · ${project.patterns.length} PAT · ${total} NOTES · ${project.ppq} PPQ`;
  $('channelSummary').textContent=`${project.channels.length} каналов`;$('rackBar').textContent=`BAR ${rackBar+1}`;
  const warnings=[...(project.report?.warnings||[]),...mixerRouting(project.mixer?.inserts||[]).warnings];$('warningCount').textContent=warnings.length;
  renderRack();renderPiano();renderPlaylist();renderMixer();renderVelocity();updatePlayheads();
  mobile?.update({...project,selectedChannel});
  performanceView?.update();
  if(engine.playing)try{engine.syncProject(project,mode,patternId);}catch(ex){stop(false);toast(ex.message,true);}
}

function renderEngineStatus() {
  $('outputEngine').textContent=engine.native?'ML Native':'ML DSP';$('loopPlayback').checked=!!project.loop;$('masterLimiter').checked=!!project.masterLimiter;
  const replacements=project.channels.filter(c=>c.soundCompatibility==='substitute').length;
  const decoded=project.channels.filter(c=>c.kind==='synth'&&c.instrument?.engine==='sytrus').length;
  const missing=project.channels.filter(c=>c.kind==='unsupported'&&!c.midiOut&&![3,5].includes(c.sourceType)).length;
  $('engineStatus').textContent=decoded||replacements?`ML DSP · FM6 из пресетов: ${decoded} · приближённых замен: ${replacements}`:missing?`Не назначены инструменты: ${missing}`:'ML DSP · автономный синтез и сэмплы';
  $('instrumentBadge').textContent=instrumentLabel(currentChannel());
}
function openInstrument(id=selectedChannel){
  const c=project.channels.find(c=>c.id===id);if(!c)return;
  if(!instrumentWindows.has(id)){const fm6=c.instrument?.engine==='sytrus',flex=c.instrument?.engine==='flex';instrumentWindows.set(id,windows.create({id:'instrument-'+id,title:'Инструмент · '+c.name,width:fm6?760:flex?660:440,height:fm6||flex?650:500,kind:'instrument'}));}
  selectedChannel=id;render();renderInstrument(id);windows.show(instrumentWindows.get(id).id);
}
function refreshInstrumentWindows(){for(const [id,w] of instrumentWindows){if(!project.channels.some(c=>c.id===id)){windows.destroy(w.id);instrumentWindows.delete(id);}else if(w.open)renderInstrument(id);}}
function renderInstrument(id){
  const w=instrumentWindows.get(id),c=project.channels.find(c=>c.id===id);if(!w||!c)return;
  normalizeChannel(c);
  const root=w.body;root.classList.add('instrument-content');root.replaceChildren();windows.updateTitle(w,'Инструмент · '+c.name);
  if(![3,5].includes(c.sourceType)){
    const file=element('input'),button=element('button','','Импорт инструмента .fst');
    file.type='file';file.accept='.fst';file.hidden=true;
    button.onclick=()=>file.click();
    file.onchange=()=>{
      const preset=file.files[0];file.value='';
      if(preset)importInstrumentPreset(preset,c);
    };
    root.append(button,file);
  }
  if(c.midiOut){
    root.append(element('p','instrument-notice',`MIDI Out · порт ${c.midiOut.port} · канал ${c.midiOut.channel}. Ноты из Piano roll управляют Pitcher с тем же портом.`));
    return;
  }
  const imported=c.kind==='synth'&&c.instrument?.engine==='sytrus';
  const flex=c.kind==='synth'&&c.instrument?.engine==='flex';
  const harmor=c.kind==='synth'&&c.instrument?.engine==='harmor';
  const threeOsc=c.kind==='synth'&&c.instrument?.engine==='threeOsc';
  const notice=element('p','instrument-notice',imported?'Sytrus → ML FM6. Параметры пресета прочитаны частично.':flex?'FLEX → ML Spectra. Используются сохранённые параметры и независимый тембр Meat Loops.':harmor?'Harmor → ML Harmonics. Фильтр и фазы приближены. Внутренние модуляции и FX пока не исполняются.':threeOsc?'3x Osc → ML Oscillators. Используются сохранённые формы, строй, микс и огибающие.':c.sourcePlugin?`${c.sourcePlugin} → ${instrumentLabel(c)}. Подстановка Meat Loops.`:'Собственный инструмент Meat Loops. Параметры меняют звучание во время Play.');root.append(notice);
  const kepler=c.kind==='synth'&&c.instrument?.engine==='kepler';
  if(c.kind==='synth'&&c.instrument?.engine==='mobile')notice.textContent=c.sourcePlugin+' · FLM → ML Mobile. Приближённый синтез по параметрам проекта.';
  if(kepler)notice.textContent='Kepler → ML Analog. Используются сохранённые формы осциллятора, огибающая и режим chorus. Фильтр и chorus приближены.'+
    (c.instrument.keplerPatch?.arpeggiator?' Сохранённый арпеджиатор включён при воспроизведении проекта.':'');
  if(harmor){
    const parts=c.instrument.harmorPatch.parts;
    if(parts){
      const effects=[];
      if(parts.some(p=>p.image))effects.push('Ресинтез изображения');
      if(parts.some(p=>p.image?.loop?.mode==='pingpong'))effects.push('Петля Ping Pong');
      if(parts.some(p=>p.harmonicBlur.mix&&p.harmonicBlur.amount))effects.push('Harmonic Blur');
      if(parts.some(p=>p.harmonizer.mix&&p.harmonizer.width))effects.push('Harmonizer');
      if(effects.length)root.append(element('p','instrument-notice',effects.join(' · ')));
    }else root.append(element('p','instrument-notice','Чтобы применить Harmonic Blur и Harmonizer, повторно импортируйте исходный FLP или FST.'));
  }
  const choice=element('div','instrument-choices');
  const engineSelect=element('select');engineSelect.setAttribute('aria-label','Тип инструмента');
  const importedPatches=Object.fromEntries(IMPORTED_INSTRUMENTS.map(({id})=>[id,c.instrument?.[id+'Patch']||c[id+'EditedPatch']||c[id]?.patch]));
  const rememberPatch=()=>{
    const id=c.instrument?.engine;
    if(importedPatches[id])c[id+'EditedPatch']=c.instrument[id+'Patch'];
  };
  for(const item of [...INSTRUMENTS,...IMPORTED_INSTRUMENTS.filter(i=>importedPatches[i.id]),{id:'sample',name:'ML Sampler'}]){const o=element('option','',item.name);o.value=item.id;engineSelect.append(o);}
  if(c.waveTraveller){const option=element('option','','ML Scratch · Wave Traveller');option.value='scratch';engineSelect.append(option);}
  engineSelect.value=c.kind==='sample'?(c.waveTraveller?'scratch':'sample'):normalizeInstrument(c.instrument).engine;
  engineSelect.onchange=()=>{
    snapshot();rememberPatch();
    const presetEngine=engineSelect.value;
    if(presetEngine!=='scratch')delete c.waveTraveller;
    if(presetEngine==='scratch'){c.kind='sample';changed();renderInstrument(id);return;}
    if(presetEngine==='sample'){c.kind='sample';}
    else{c.kind='synth';c.instrument=normalizeInstrument({...c.instrument,engine:presetEngine,
      [presetEngine+'Patch']:c[presetEngine+'EditedPatch']||importedPatches[presetEngine]});}
    changed();renderInstrument(id);
  };
  choice.append(engineSelect);
  if(c.kind!=='sample'){
    c.instrument=normalizeInstrument(c.instrument);const presets=element('select');presets.setAttribute('aria-label','Пресет инструмента');
    if(imported){const o=element('option','',(c.presetName||c.name)+' · импорт');o.value='imported-sytrus';presets.append(o);}
    if(flex){const o=element('option','',(c.presetName||c.name)+' · Spectra');o.value='imported-flex';presets.append(o);}
    if(harmor){const o=element('option','',(c.presetName||c.name)+' · Harmor');o.value='imported-harmor';presets.append(o);}
    if(threeOsc){const o=element('option','',(c.presetName||c.name)+' · 3x Osc');o.value='imported-threeOsc';presets.append(o);}
    if(c.instrument.engine==='mobile'){const o=element('option','',c.presetName||'ML Mobile');o.value='imported-mobile';presets.append(o);}
    if(kepler){const o=element('option','',(c.presetName||c.name)+' · Kepler');o.value='imported-kepler';presets.append(o);}
    for(const p of PRESETS){const o=element('option','',p.name);o.value=p.id;presets.append(o);}presets.value=c.instrument.preset;
    presets.onchange=()=>{if(presets.value===c.instrument.preset)return;snapshot();rememberPatch();c.kind='synth';c.instrument=normalizeInstrument(presets.value);changed();renderInstrument(id);};choice.append(presets);
  }
  root.append(choice);
  if(imported)renderSytrusEditor(root,c,{snapshot,changed,liveChanged:()=>engine.updateInstrument(c)});
  if(flex){notice.textContent='FLEX → ML Spectra. Прочитаны контролы; банки и исходный DSP не исполняются.';renderFlexEditor(root,c,{snapshot,liveChanged:()=>engine.updateInstrument(c)});}
  const mono=element('label','instrument-check'),monoBox=element('input');monoBox.type='checkbox';monoBox.checked=!!c.polyphony?.mono;monoBox.setAttribute('aria-label','Mono по цветовым группам');
  monoBox.onchange=()=>{snapshot();c.polyphony={...c.polyphony,mono:monoBox.checked};changed();};mono.append(monoBox,element('span','','Mono по цветовым группам'));root.append(mono);
  const porta=element('label','instrument-check'),portaBox=element('input');portaBox.type='checkbox';portaBox.checked=!!c.polyphony?.portamento;portaBox.setAttribute('aria-label','Portamento');
  portaBox.onchange=()=>{snapshot();c.polyphony={...c.polyphony,portamento:portaBox.checked};changed();};porta.append(portaBox,element('span','','Portamento · legato'));root.append(porta);
  const portaTime=element('input');portaTime.type='number';portaTime.min=0;portaTime.max=8;portaTime.step=.01;portaTime.value=portamentoTicks(c,project.ppq)/project.ppq;portaTime.setAttribute('aria-label','Portamento, beats');
  portaTime.onchange=()=>{const value=Number(portaTime.value);if(Number.isFinite(value)){snapshot();c.portamentoTicks=clamp(value,0,8)*project.ppq;changed();}};root.append(element('p','','Portamento, beats · время FL приближено'),portaTime);
  const controls=element('div','instrument-grid');root.append(controls);
  function control(key,title,min,max,step,log=false,fx=false){
    const group=element('label','instrument-control'),caption=element('span','',title),input=element('input'),output=element('output');
    input.type='range';input.min=log?0:min;input.max=log?1:max;input.step=log?.001:step;input.setAttribute('aria-label',title);
    const object=fx?c.effects:c.instrument.params;
    const format=v=>key==='cutoff'?Math.round(v)+' Hz':['attack','decay','release','time'].includes(key)?v.toFixed(3)+' s':v.toFixed(2);
    const v=Number(object[key])||0;input.value=log?Math.log(Math.max(min,v)/min)/Math.log(max/min):v;output.textContent=format(v);
    let editing=false;const record=()=>{if(!editing){snapshot();editing=true;}};
    input.onpointerdown=record;input.onkeydown=e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))record();};
    input.oninput=()=>{record();const raw=Number(input.value),value=log?min*Math.pow(max/min,raw):raw;object[key]=value;output.textContent=format(value);
      if(fx)engine.updateMix(project);else engine.updateInstrument(c);
    };
    input.onchange=()=>{editing=false;};group.append(caption,output,input);controls.append(group);
  }
  if(c.kind==='sample'&&c.waveTraveller){
    notice.textContent='Wave Traveller → ML Scratch. Отдельные траектории, гейты и громкость для каждой клавиши. Независимый DSP.';
    const sample=element('p','',c.sample?.name||c.samplePath||'Сэмпл не назначен');
    sample.translate=!(c.sample?.name||c.samplePath);root.append(sample);
  }else if(c.kind==='sample'){
    const sample=element('p','',c.sample?.name||'Сэмпл не назначен'),assign=element('button','','Выбрать сэмпл…');assign.onclick=()=>requestSample(c.id);sample.translate=!c.sample?.name;root.append(sample,assign);
    const rootKey=element('input');rootKey.type='number';rootKey.min=0;rootKey.max=131;rootKey.value=c.rootKey??60;rootKey.setAttribute('aria-label','Root key сэмпла');
    rootKey.onchange=()=>{snapshot();const value=Number(rootKey.value);c.rootKey=Number.isFinite(value)?clamp(Math.round(value),0,131):60;changed();};root.append(element('p','','Root key (MIDI)'),rootKey);
    const label=element('label','instrument-check'),shot=element('input');shot.type='checkbox';shot.checked=c.oneShot!==false;shot.onchange=()=>{snapshot();c.oneShot=shot.checked;changed();};label.append(shot,element('span','','One-shot · игнорировать длину ноты'));root.append(label);
    renderSamplerEditor(root,c,{snapshot,changed});
  }else{
    const wave=element('select');wave.setAttribute('aria-label','Форма осциллятора');
    for(const name of ['sine','triangle','sawtooth','square']){const o=element('option','',name);o.value=name;wave.append(o);}wave.value=c.instrument.params.waveform;
    wave.onchange=()=>{snapshot();c.instrument.params.waveform=wave.value;engine.updateInstrument(c);};if(c.instrument.engine==='analog')root.insertBefore(wave,controls);
    control('cutoff','Cutoff',30,20000,1,true);control('resonance','Resonance',.1,18,.1);
    if(!imported&&!harmor&&!threeOsc&&!kepler){control('attack','Attack',.002,4,.001,true);control('decay','Decay',.004,c.instrument.mobilePatch?.type===2?114:6,.001,true);
      control('sustain','Sustain',0,1,.01);control('release','Release',.008,6,.001,true);
      if(c.instrument.engine==='mobile')control('gain','Gain',0,4,.01);
      if(c.instrument.engine!=='fm')control('detune','Detune',0,45,.1);}
    control('drive','Drive',0,1,.01);
    if(['additive','wavetable'].includes(c.instrument.engine)){control('brightness','Brightness',0,1,.01);control('blend','Blend',0,1,.01);}
    if(c.instrument.engine==='fm'){control('modIndex','FM depth',0,12,.05);control('ratio','FM ratio',.25,12,.01);}
  }
  const fxTitle=element('h3','','ML Effects');root.append(fxTitle);
  const fxControls=element('div','instrument-grid');root.append(fxControls);
  // Move these controls into their own visually grouped effects section.
  control('delay','Delay',0,.7,.01,false,true);fxControls.append(controls.lastChild);
  control('time','Delay time',.03,1.5,.01,false,true);fxControls.append(controls.lastChild);
  control('feedback','Feedback',0,.7,.01,false,true);fxControls.append(controls.lastChild);
  control('reverb','Reverb',0,.7,.01,false,true);fxControls.append(controls.lastChild);
  const audition=element('button','primary','Прослушать C4');audition.onclick=()=>engine.preview(project,c,60).catch(ex=>toast(ex.message,true));root.append(audition);
}
$('instrumentBtn').onclick=()=>openInstrument();
function openEffect(insert,effect){
  if(effect.type!=='softClipper')return;
  effect.id ||= uid('fx');let item=effectWindows.get(effect.id);
  if(!item){const content=element('div');const title=`Soft Clipper · ${insert.id===0?'Master':insert.name||`Insert ${insert.id}`}`;
    const frame=windows.create({id:'effect-'+effect.id,title,content,width:356,height:224,kind:'plugin'});frame.frame.classList.add('softclip-window');frame.body.classList.add('softclip-window-body');item={window:frame,root:content};effectWindows.set(effect.id,item);
  }
  renderSoftClipper(item.root,effect,{snapshot,changed:effectChanged});windows.show(item.window.id);
}
function refreshEffectWindows(){
  for(const [id,item] of effectWindows){const effect=project.mixer?.inserts?.flatMap(i=>i.effects||[]).find(e=>e.id===id&&e.type==='softClipper');
    if(!effect){windows.destroy(item.window.id);effectWindows.delete(id);}else renderSoftClipper(item.root,effect,{snapshot,changed:effectChanged});
  }
}
function liveMixerChange(){engine.updateMix(project);$('undoBtn').disabled=!undoStack.length;$('redoBtn').disabled=!redoStack.length;}
async function readUploadedPreset(path,file,bpm){
  if(!/\.fst$/i.test(file.name)||file.size===0||file.size>8*1024*1024)throw new Error('Выберите пресет .fst размером до 8 МБ.');
  const response=await fetch(path,{
    method:'POST',headers:{'Content-Type':'application/octet-stream','X-Vital-Bpm':String(bpm)},body:file,
  });
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||'Не удалось прочитать пресет.');
  return result;
}
async function importInstrumentPreset(file,channel){
  const target=project;
  try{
    const result=await readUploadedPreset('/api/instruments/import-fst',file,target.bpm);
    if(project!==target||!project.channels.includes(channel))return;
    if(!result.instrument)throw new Error(`Этот пресет ${result.plugin||''} пока не поддерживается в Meat Loops.`);
    const instrument=normalizeInstrument(result.instrument);
    if(instrument.engine!==result.instrument.engine)throw new Error('Параметры инструмента в пресете не поддерживаются.');
    const keepAudioChannel=project.clips.some(clip=>clip.kind==='audio'&&clip.ref===channel.id);
    if(keepAudioChannel&&project.channels.length>=512)throw new Error('В проекте нет свободного канала для инструмента.');
    snapshot();
    const presetName=result.presetName||file.name.replace(/\.fst$/i,'');
    const destination=keepAudioChannel?{id:Math.max(...project.channels.map(row=>row.id))+1,name:presetName,
      mixerInsert:channel.mixerInsert,volume:channel.volume,pan:channel.pan,color:channel.color,rootKey:60}:channel;
    for(const property of ['midiOut','sample','sampleData','samplePath','sampleMap','waveTraveller','sytrus','flex','sytrusEditedPatch','flexEditedPatch','harmorEditedPatch','keplerEditedPatch','importedInstrumentMetadata'])delete destination[property];
    Object.assign(destination,{kind:'synth',sourceType:2,plugin:result.plugin,sourcePlugin:result.plugin,
      sourcePluginState:result.sourcePluginState,soundCompatibility:'decoded-partial',presetName,instrument});
    if(keepAudioChannel)project.channels.push(normalizeChannel(destination));
    changed();
    if(keepAudioChannel)openInstrument(destination.id);
    else renderInstrument(destination.id);
    toast(`Инструмент загружен · ${presetName}`);
  }catch(error){if(project===target)toast(error.message,true);}
}
async function importEffectPreset(file,insertId){
  const target=project,mixer=target.mixer,original=mixer.inserts.find(insert=>insert.id===insertId);
  try{
    const result=await readUploadedPreset('/api/mixer/import-fst',file,target.bpm);
    if(project!==target||target.mixer!==mixer)return;
    const insert=mixer.inserts.find(row=>row.id===insertId);
    if(original&&insert!==original)return;
    const destination=insert||{id:0,name:'Master',effects:[],volume:1,pan:0,enabled:true};
    if(result.mixerPreset){
      const effects=normalizeMasterEffects(result.mixerPreset.effects);
      const unsupported=effects.filter(effect=>effect.type==='unsupported'||(effect.type==='patcher'&&!effect.snapshotExecutable)).length;
      snapshot();
      for(const effect of [...(destination.effects||[])])removeProjectEffect(project,destination,effect);
      Object.assign(destination,result.mixerPreset,{effects});
      if(!insert)mixer.inserts.push(destination);
      if(fxInsert===insertId)fxExpanded=effects[0]?.slot??null;
      changed();renderMixerEffects();
      if(routingWindow?.open&&routingInsert===insertId)openRouting(insertId);
      if(automationWindow?.open)openAutomation();
      toast(`Цепочка загружена · ${effects.length} эффектов${unsupported?` · не исполнено: ${unsupported}`:''}`);
      return;
    }
    const preset=normalizeMasterEffects(result.effect?[result.effect]:[])[0];
    if(!preset||preset.type==='unsupported'||(preset.type==='patcher'&&!preset.snapshotExecutable)){
      throw new Error(`Этот пресет ${result.plugin||''} пока не поддерживается в Meat Loops.`);
    }
    if(destination.effects?.length>=32)throw new Error('На этом канале уже 32 эффекта.');
    snapshot();
    const added=appendEffect(destination,preset);
    if(!insert)mixer.inserts.push(destination);
    if(fxInsert===insertId)fxExpanded=added.slot;
    changed();renderMixerEffects();
    toast(`Пресет добавлен · ${added.presetName||added.name}`);
  }catch(error){if(project===target)toast(error.message,true);}
}
function renderEffectsOverview(){renderEffectEditor($('effectContent'),project.mixer,{snapshot,changed:()=>{changed();refreshEffectWindows();},liveChanged:liveMixerChange,refresh:renderMixerEffects,openEffect,importPreset:importEffectPreset,selectedInsertId:fxInsert,expandedSlot:fxExpanded,onAdded:effect=>{fxExpanded=effect.slot;},selectInsert:id=>{fxInsert=id;fxExpanded=null;renderMixerEffects();},removeEffect:(insert,effect)=>removeProjectEffect(project,insert,effect),error:message=>toast(message,true),sampleRate:engine.context?.sampleRate||48000,bpm:project.bpm});}
function effectChanged(){changed();if(windows.items.get('effectPanel')?.open)renderEffectsOverview();}
function renderMixerEffects(){project.mixer ||= {inserts:[]};refreshEffectWindows();renderEffectsOverview();}
function openMixerEffects(id=fxInsert){fxInsert=id;renderMixerEffects();windows.show('effectPanel');}
$('mixerFxBtn').onclick=()=>openMixerEffects();
$('loopPlayback').onchange=()=>{snapshot();project.loop=$('loopPlayback').checked;if(engine.native)engine.updateMix(project);mobile?.update();};
$('masterLimiter').onchange=()=>{snapshot();project.masterLimiter=$('masterLimiter').checked;engine.updateMix(project);};
function selectChannel(id,center=false) {
  selectedChannel=id;selectedNote=null;render();if(center){
    if(mobile?.active)mobile.show('piano');
    else if(document.body.dataset.view)studioView('piano');
    centerPiano();
  }
}
const rackViews=new Map();
function rackNoteStrip(channel,notes) {
  const start=rackBar*project.ppq*4,end=start+project.ppq*4,visible=notes.filter(n=>n.start<end&&n.start+n.length>start);
  const strip=element('button','rack-notes');strip.title=`${channel.name} · Piano roll · такт ${rackBar+1}`;
  strip.setAttribute('aria-label',`${strip.title} · ${visible.length} нот`);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 1000 28');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
  const lowest=notes.length?notes.reduce((value,n)=>Math.min(value,n.key),131):60,highest=notes.length?notes.reduce((value,n)=>Math.max(value,n.key),0):60,span=Math.max(12,highest-lowest+4),low=(lowest+highest-span)/2;
  for(const n of visible){
    const x=Math.max(0,(n.start-start)/(end-start)*1000),right=Math.min(1000,(n.start+n.length-start)/(end-start)*1000);
    const mark=document.createElementNS('http://www.w3.org/2000/svg','rect');mark.setAttribute('x',x);mark.setAttribute('y',Math.max(2,23-(n.key-low)/span*20));mark.setAttribute('width',Math.max(3,right-x));mark.setAttribute('height',3);mark.setAttribute('rx','.6');mark.setAttribute('opacity',.45+clamp(n.velocity/127,0,1)*.55);svg.append(mark);
  }
  strip.append(svg);strip.onclick=()=>{selectChannel(channel.id,true);if(windows.items.has('pianoWindow'))windows.show('pianoWindow');};return strip;
}
function renderRack() {
  if(mobile?.active&&mobile.panel!=='rack')return;
  const pattern=currentPattern();$('rackRows').replaceChildren();
  for(const c of project.channels.filter(c=>c.sourceType!==5)) {
    const row=element('div','rack-row'+(c.id===selectedChannel?' selected':''));row.style.setProperty('--channel',c.color);row.dataset.channel=c.id;
    const mute=element('button','mute-dot'+(c.muted?' muted':''));mute.title='Включить / выключить '+c.name;mute.setAttribute('aria-label',mute.title);
    mute.onclick=()=>{snapshot(false);c.muted=!c.muted;changed();};
    mute.setAttribute('aria-pressed',String(!c.muted));
    const levels=element('div','rack-levels');
    for(const [prop,label,min,max,initial] of [['pan','Панорама',-1,1,0],['volume','Громкость',0,1.5,1]]){
      const input=element('input','rack-level '+prop);input.type='range';input.min=min;input.max=max;input.step=.01;input.value=c[prop]??initial;input.setAttribute('aria-label',`${label} канала ${c.name}`);
      const describe=()=>{input.title=label+': '+(prop==='volume'?Math.round(Number(input.value)*100)+'%':Number(input.value)===0?'центр':Math.round(Math.abs(Number(input.value))*100)+'% '+(Number(input.value)<0?'L':'R'));};describe();
      input.onpointerdown=()=>snapshot(false);input.onkeydown=e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))snapshot(false);};input.oninput=()=>{c[prop]=Number(input.value);describe();engine.updateMix(project);};input.onchange=()=>render();levels.append(input);
    }
    const route=element('input','rack-route');route.type='number';route.min=0;route.max=125;route.step=1;route.value=c.mixerInsert??0;route.title='Канал микшера: 0 = Master';route.setAttribute('aria-label','Канал микшера '+c.name);
    route.onchange=()=>{snapshot(false);c.mixerInsert=clamp(Math.round(Number(route.value)||0),0,125);project.mixer||={inserts:[]};project.mixer.inserts||=[];if(c.mixerInsert&&!project.mixer.inserts.some(insert=>insert.id===c.mixerInsert))project.mixer.inserts.push({id:c.mixerInsert,name:'Insert '+c.mixerInsert,volume:1,pan:0,enabled:true,effects:[]});changed();};
    const name=element('button','channel-name',c.name);name.title=c.name+(c.samplePath?'\n'+c.samplePath:'')+'\nДвойной щелчок — инструмент';name.onclick=()=>selectChannel(c.id,true);
    name.ondblclick=()=>openInstrument(c.id);
    const sample=element('button','sample-btn mini','♪');sample.title='Назначить сэмпл: '+c.name;sample.setAttribute('aria-label',sample.title);sample.onclick=()=>requestSample(c.id);
    const steps=element('div','steps');
    for(let i=0;i<16;i++) {
      const tick=rackBar*project.ppq*4+i*project.ppq/4;
      const found=pattern.notes.filter(n=>n.channel===c.id&&Math.abs(n.start-tick)<1);
      const step=element('button','step'+(found.length?' on':''));step.title=`${c.name} · шаг ${i+1}`;step.setAttribute('aria-label',step.title);step.dataset.step=i;step.dataset.stepLabel=i+1;
      step.onclick=()=>{
        snapshot();if(found.length)pattern.notes=pattern.notes.filter(n=>!found.includes(n));
        else pattern.notes.push({id:uid('n'),channel:c.id,start:tick,length:project.ppq/4,key:c.rootKey??60,velocity:100,pan:0,finePitch:120});
        pattern.length=Math.max(pattern.length,(rackBar+1)*project.ppq*4);selectedChannel=c.id;changed();
      };steps.append(step);
    }
    const settings=element('button','sample-btn mini','⚙');settings.title='Инструмент: '+c.name;settings.setAttribute('aria-label',settings.title);settings.onclick=()=>openInstrument(c.id);
    const notes=pattern.notes.filter(n=>n.channel===c.id),defaultPiano=notes.some(n=>Math.abs(n.length-project.ppq/4)>1||n.key!==(c.rootKey??60)||Math.abs(n.start/(project.ppq/4)-Math.round(n.start/(project.ppq/4)))>.001);
    const piano=(rackViews.get(c.id)??(defaultPiano?'piano':'steps'))==='piano';
    const toggle=element('button','rack-view mini',piano?'♫':'▦');toggle.title=(piano?'Показать шаги: ':'Показать ноты: ')+c.name;toggle.setAttribute('aria-label',toggle.title);toggle.setAttribute('aria-pressed',String(piano));toggle.onclick=()=>{rackViews.set(c.id,piano?'steps':'piano');renderRack();};
    const actions=element('div','rack-actions');actions.append(settings,sample);
    row.classList.toggle('notes-mode',piano);row.append(mute,levels,route,name,actions,toggle,piano?rackNoteStrip(c,notes):steps);
    row.ondragover=e=>{e.preventDefault();row.classList.add('dragover');};row.ondragleave=()=>row.classList.remove('dragover');
    row.ondrop=async e=>{e.preventDefault();e.stopPropagation();row.classList.remove('dragover');await dropInRack(e.dataTransfer);};
    $('rackRows').append(row);
  }
}
function setupCanvas(canvas,width,height) {canvas.width=Math.ceil(width);canvas.height=Math.ceil(height);return canvas.getContext('2d');}
// Draw only the viewport so scrolling a long project does not recreate a huge
// bitmap. Coordinates and project ticks remain unchanged on every host.
function editorCanvas(canvas,width,height,scroller){
  const holder=canvas.parentElement;
  const x=scroller.scrollLeft,y=scroller.scrollTop,w=Math.max(1,scroller.clientWidth-(canvas.id==='pianoCanvas'?58:0)),h=Math.max(1,scroller.clientHeight),dpr=Math.min(2,devicePixelRatio||1);
  holder.style.width=width+'px';holder.style.height=height+'px';
  Object.assign(canvas.style,{position:'absolute',left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
  canvas.dataset.originX=x;canvas.dataset.originY=y;
  const ctx=setupCanvas(canvas,w*dpr,h*dpr);ctx.scale(dpr,dpr);ctx.translate(-x,-y);return ctx;
}
function pianoWidth() {return Math.min(mobile?.active?1000000:24000,Math.max($('pianoScroll').clientWidth-58,Math.ceil(currentPattern().length/project.ppq/4)*4*zoom+zoom));}
function noteBox(n) {return {x:n.start/project.ppq*zoom,y:RULER+(HIGH-n.key)*ROW,w:Math.max(3,n.length/project.ppq*zoom),h:ROW-2};}
function renderPiano() {
  if(mobile?.active&&mobile.panel!=='piano')return;
  const scroller=$('pianoScroll');
  if(!mobile?.active&&scroller.clientHeight){
    // Fit a typical melodic phrase and keep the same pitch centred on resize.
    const row=clamp(Math.floor((scroller.clientHeight-RULER)/15),12,16);
    const previousHeight=Number(scroller.dataset.visibleHeight)||scroller.clientHeight;
    if(row!==ROW||previousHeight!==scroller.clientHeight){
      const offset=(scroller.clientHeight-RULER)/2;
      scroller.scrollTop=(scroller.scrollTop+(previousHeight-RULER)/2)*row/ROW-offset;
      ROW=row;
    }
    scroller.dataset.visibleHeight=scroller.clientHeight;
  }
  const canvas=$('pianoCanvas'),width=pianoWidth(),height=(HIGH-LOW+1)*ROW+RULER;
  const ctx=editorCanvas(canvas,width,height,$('pianoScroll')),keys=setupCanvas($('keysCanvas'),58,height);
  ctx.fillStyle='#28343a';ctx.fillRect(0,0,width,height);keys.fillStyle='#37454b';keys.fillRect(0,0,58,height);
  for(let key=HIGH;key>=LOW;key--) {
    const y=RULER+(HIGH-key)*ROW,black=[1,3,6,8,10].includes(key%12);
    ctx.fillStyle=black?'#263137':'#2c383e';ctx.fillRect(0,y,width,ROW);
    ctx.fillStyle=key%12===0?'#59686e':'#344349';ctx.fillRect(0,y+ROW-1,width,1);
    keys.fillStyle=black?'#283137':'#b8c1be';keys.fillRect(0,y,black?38:58,ROW-1);
    keys.font=(mobile?.active?'14px':'11px')+' Segoe UI';keys.fillStyle=black?'#879ba5':'#425359';if(key%12===0)keys.fillText(noteName(key),mobile?.active?27:34,y+(mobile?.active?17:10));
  }
  const sub=Number($('snap').value),step=zoom*sub,origin=$('pianoScroll').scrollLeft,right=origin+Math.max(1,$('pianoScroll').clientWidth-58);
  for(let x=Math.floor(origin/step)*step;x<right;x+=step) {
    const beat=Math.round(x/zoom*1000)/1000;
    ctx.fillStyle=beat%4===0?'#62727a':Number.isInteger(beat)?'#46565e':'#35444b';ctx.fillRect(Math.round(x),RULER,1,height);
  }
  const rulerY=$('pianoScroll').scrollTop;
  const paintRuler=()=>{
    ctx.fillStyle='#39474e';ctx.fillRect(origin,rulerY,right-origin,RULER);ctx.font='12px Consolas';
    for(let bar=Math.floor(origin/(zoom*4))+1,x=(bar-1)*zoom*4;x<right;x+=zoom*4,bar++){ctx.fillStyle='#bdd1da';ctx.fillText(String(bar),x+6,rulerY+15);}
    keys.fillStyle='#39474e';keys.fillRect(0,rulerY,58,RULER);keys.fillStyle='#a8bec9';keys.font='10px Segoe UI';keys.fillText(t('Ноты').toUpperCase(),6,rulerY+15,46);
  };
  const pattern=currentPattern(),visible=pattern.notes.filter(n=>n.key>=LOW&&n.key<=HIGH&&n.start/project.ppq*zoom<right&&n.start/project.ppq*zoom+n.length/project.ppq*zoom>=origin&&RULER+(HIGH-n.key+1)*ROW>=$('pianoScroll').scrollTop&&RULER+(HIGH-n.key)*ROW<=$('pianoScroll').scrollTop+$('pianoScroll').clientHeight).sort((a,b)=>Number(a.channel===selectedChannel)-Number(b.channel===selectedChannel));
  for(const n of visible) {
    const own=n.channel===selectedChannel,b=noteBox(n),c=project.channels.find(c=>c.id===n.channel);
    ctx.globalAlpha=own?1:.18;ctx.fillStyle=own?(n.id===selectedNote?'#a1ffc3':activeNoteColor(c?.color)):'#84949c';ctx.beginPath();ctx.roundRect(b.x+1,b.y+1,b.w-1,b.h,2);ctx.fill();
    if(own){ctx.strokeStyle='#e8efdb';ctx.lineWidth=.7;ctx.stroke();}
    if(own&&b.w>28){ctx.fillStyle='#1c282c';ctx.font=(mobile?.active?'14px':ROW<14?'10px':'11px')+' Segoe UI';ctx.fillText(noteName(n.key),b.x+5,b.y+Math.floor(ROW/2)+(mobile?.active?5:4),b.w-8);}
    if(own){ctx.fillStyle='#27342b99';ctx.fillRect(b.x+b.w-3,b.y+4,1,6);}
    if(n.slide||n.flags&8){ctx.fillStyle='#f0e4b8';ctx.beginPath();ctx.moveTo(b.x+3,b.y+3);ctx.lineTo(b.x+11,b.y+3);ctx.lineTo(b.x+3,b.y+11);ctx.fill();}
  }ctx.globalAlpha=1;paintRuler();
  const ownCount=pattern.notes.filter(n=>n.channel===selectedChannel).length;
  $('noteSummary').textContent=ownCount?`${ownCount} нот · активный канал · ${Math.round(pattern.length/project.ppq*100)/100} beats`:'У канала нет нот в этом паттерне · серые ноты принадлежат другим каналам';
  const selected=pattern.notes.find(n=>n.id===selectedNote);
  const remembered=noteMemory.get(selectedChannel),defaults=selected||(remembered?{...noteDefaults(),...remembered}:null);
  showNoteDefaults(remembered?{...noteDefaults(),...remembered}:selected);
  slideToggle.classList.toggle('active',defaults?!!(defaults.slide||defaults.flags&8):newSlide);portaToggle.classList.toggle('active',defaults?!!defaults.portamento:newPorta);noteColor.value=defaults?.colorGroup??newColor;
}
function centerPiano() {
  const notes=currentPattern().notes.filter(n=>n.channel===selectedChannel),scroll=$('pianoScroll');
  let low=HIGH,high=LOW;
  for(const n of notes){low=Math.min(low,n.key);high=Math.max(high,n.key);}
  const visible=scroll.clientHeight-RULER;
  if(visible<=0)return;
  const radius=Math.max(0,visible/ROW/2-1);
  let middle=notes.length?(low+high)/2:60;
  if(notes.length&&(high-low+1)*ROW>visible)middle=clamp(middle,notes[0].key-radius,notes[0].key+radius);
  scroll.scrollTop=(HIGH-middle+.5)*ROW-visible/2;
}
function renderVelocity() {
  if(mobile?.active&&mobile.panel!=='piano')return;
  const canvas=$('velocityCanvas'),w=canvas.clientWidth||600,h=canvas.clientHeight||96,ctx=setupCanvas(canvas,w,h),scroll=$('pianoScroll').scrollLeft;
  ctx.fillStyle='#263238';ctx.fillRect(0,0,w,h);
  for(let i=0;i<5;i++){const y=VELOCITY_PADDING+(h-2*VELOCITY_PADDING)*i/4;ctx.fillStyle=i===4?'#53656c':'#324249';ctx.fillRect(0,Math.round(y),w,1);}
  for(let i=0;i<w+zoom;i+=zoom){ctx.fillStyle='#3c4d55';ctx.fillRect(Math.round(i-scroll%zoom),0,1,h);}
  const markers=velocityMarkers(currentPattern().notes,selectedChannel,project.ppq,zoom,scroll,w,h).sort((a,b)=>Number(a.note.id===selectedNote)-Number(b.note.id===selectedNote));
  for(const {note:n,x,y,cap} of markers){
    const active=n.id===selectedNote;ctx.fillStyle=active?'#a1ffc3':activeNoteColor(currentChannel().color);
    ctx.globalAlpha=active?1:.85;ctx.fillRect(Math.round(x),Math.round(y),active?2:1,h-VELOCITY_PADDING-y);ctx.fillRect(Math.round(x),Math.round(y),cap,1);
    if(mobile?.active){ctx.beginPath();ctx.arc(Math.round(x),Math.round(y),active?7:5,0,Math.PI*2);ctx.fill();}
    else ctx.fillRect(Math.round(x)-2,Math.round(y)-2,active?5:4,active?5:4);
  }
  ctx.globalAlpha=1;const n=currentPattern().notes.find(n=>n.id===selectedNote&&n.channel===selectedChannel);
  $('velocityLaneValue').textContent=n?`${n.velocity} · ${noteName(n.key)}`:'0–128';canvas.setAttribute('aria-valuenow',n?.velocity??Number($('velocity').value));
  canvas.setAttribute('aria-valuetext',n?`${noteName(n.key)}, Velocity ${n.velocity}`:'Выберите ноту или её линию Velocity');
}
function renderPlaylist() {
  if(mobile?.active&&mobile.panel!=='playlist')return;
  const panel=$('playlistCanvas').closest('.playlist-scroll');
  const max=project.clips.reduce((n,c)=>Math.max(n,c.start+c.length),project.ppq*32);
  const width=Math.min(mobile?.active?1000000:20000,Math.max(playlistDropWidth,panel.clientWidth,PL+12+Math.ceil(max/project.ppq/4+2)*4*PB));
  const maxTrack=Math.min(499,Math.max(3,playlistDropTrack,Math.ceil((panel.clientHeight-PR)/PT)-1,...project.clips.map(c=>c.track)));
  const height=Math.min(mobile?.active?1000000:24000,Math.max(panel.clientHeight,PR+(maxTrack+1)*PT));
  if(playlistFocus){const holder=$('playlistHolder');holder.style.width=width+'px';holder.style.height=height+'px';panel.scrollLeft=Math.max(0,playlistFocus.start/project.ppq*PB);panel.scrollTop=playlistFocus.track*PT;playlistFocus=null;}
  const ctx=editorCanvas($('playlistCanvas'),width,height,panel);
  ctx.fillStyle='#29343a';ctx.fillRect(0,0,width,height);
  const firstTrack=Math.max(0,Math.floor(panel.scrollTop/PT));
  const lastTrack=Math.min(maxTrack,Math.floor((panel.scrollTop+panel.clientHeight-PR)/PT));
  for(let track=firstTrack;track<=lastTrack;track++) {
    const y=PR+track*PT;ctx.fillStyle=track%2?'#2c373d':'#29343a';ctx.fillRect(0,y,width,PT);ctx.fillStyle='#38474f';ctx.fillRect(0,y+PT-1,width,1);
    ctx.fillStyle='#35434b';ctx.fillRect(0,y,PL-1,PT-1);ctx.fillStyle='#b9c9d2';ctx.font=(mobile?.active?'14px':'12px')+' Segoe UI';ctx.fillText(t('Track')+' '+(track+1),6,y+PT/2+4,PL-10);
  }
  const origin=panel.scrollLeft,right=origin+panel.clientWidth;
  const gridBeats=Number($('snap').value);
  for(let cell=Math.max(0,Math.floor((origin-PL)/(PB*gridBeats)));PL+cell*gridBeats*PB<right;cell++) {const beat=cell*gridBeats;ctx.fillStyle=beat%4===0?'#4a5c64':Number.isInteger(beat)?'#38484f':'#314047';ctx.fillRect(Math.round(PL+beat*PB),PR,1,height);}

  for(const clip of project.clips) {
    const pattern=project.patterns.find(p=>p.id===clip.ref),c=project.channels.find(c=>c.id===clip.ref);
    const color=clip.kind==='pattern'?pattern?.color:c?.color;
    const x=PL+clip.start/project.ppq*PB,y=PR+2+clip.track*PT,w=Math.max(6,clip.length/project.ppq*PB),h=PT-5;
    if(x+w<origin||x>right||y+h<panel.scrollTop||y>panel.scrollTop+panel.clientHeight)continue;
    ctx.fillStyle=clip.id===selectedClip?'#72ef9b':color||'#9ab987';ctx.beginPath();ctx.roundRect(x,y,w-2,h,3);ctx.fill();
    ctx.fillStyle='#14233230';ctx.fillRect(x,y+16,w-2,h-16);
    ctx.save();ctx.beginPath();ctx.rect(x,y,w-3,h);ctx.clip();ctx.fillStyle='#20322a';ctx.font=(mobile?.active?'14px':'12px')+' Segoe UI';ctx.fillText(clip.kind==='pattern'?pattern?.name||'Pattern':c?.name||'Audio',x+5,y+13);
    if(clip.kind==='pattern'){
      const notes=(pattern?.notes||[]).slice(0,200);
      let low=HIGH,high=LOW;
      for(const n of notes){low=Math.min(low,n.key);high=Math.max(high,n.key);}
      ctx.fillStyle='#142232a6';
      for(const n of notes)ctx.fillRect(x+(n.start-(clip.offset||0))/project.ppq*PB,y+17+Math.round((high-n.key)*(h-20)/Math.max(1,high-low)),Math.max(2,n.length/project.ppq*PB-1),mobile?.active?2:1);
    }
    if(clip.kind==='automation'){
      const lane=project.automation?.find(a=>a.channel===clip.ref);ctx.strokeStyle='#263e52';ctx.lineWidth=1.5;ctx.beginPath();let first=true;
      for(const p of lane?.points||[]){const local=p.tick-(clip.offset||0);if(local<0||local>clip.length)continue;const px=x+local/project.ppq*PB,py=y+h-1-p.value*(h-11);if(first){ctx.moveTo(px,py);first=false;}else ctx.lineTo(px,py);}ctx.stroke();
    }
    ctx.restore();
  }
  const rulerY=panel.scrollTop;
  ctx.fillStyle='#39484f';ctx.fillRect(origin,rulerY,right-origin,PR);ctx.fillStyle='#bdd1da';ctx.font='12px Consolas';
  for(let bar=Math.max(0,Math.floor((origin-PL)/(PB*4)));PL+bar*4*PB<right;bar++)ctx.fillText(bar+1,PL+4+bar*4*PB,rulerY+15);

}

function renderMixer() {
  if(mobile?.active&&mobile.panel!=='mixer')return;
  $('mixerStrips').replaceChildren();
  const inserts=mixerView==='inserts'&&project.mixer?.inserts?.length,rows=inserts?project.mixer.inserts:project.channels.filter(c=>![3,5].includes(c.sourceType));
  for(const c of rows) {
    const strip=element('div','mix-strip'+(c.id===selectedChannel?' selected':''));strip.style.setProperty('--channel',c.color);
    const title=element('div','mix-title');title.append(element('span','',String(c.id+(inserts?0:1)).padStart(2,'0')),element('strong','',c.name));title.title=c.name;title.onclick=()=>inserts?openRouting(c.id):selectChannel(c.id,document.body.dataset.view!=='mixer'||mobile?.active);
    const buttons=element('div','mix-buttons');const output=element('span','',c.volume===0?'−∞':(20*Math.log10(c.volume)).toFixed(1)+'dB');
    for(const [prop,label] of [['muted','M'],['solo','S']]) {const active=prop==='muted'&&inserts?c.enabled===false:c[prop],b=element('button',active?'active':'',label);b.title=(prop==='solo'?'Solo ':'Mute ')+c.name;b.onclick=()=>{snapshot(false);if(prop==='muted'&&inserts)c.enabled=c.enabled===false;else c[prop]=!c[prop];render();};buttons.append(b);}
    buttons.append(output);
    const vol=element('input','volume');vol.type='range';vol.min=0;vol.max=1.5;vol.step=.01;vol.value=c.volume;vol.setAttribute('aria-label','Громкость '+(inserts?'Insert '+c.id+' · ':'')+c.name);
    vol.onpointerdown=()=>snapshot(false);vol.oninput=()=>{c.volume=Number(vol.value);engine.updateMix(project);output.textContent=c.volume===0?'−∞':(20*Math.log10(c.volume)).toFixed(1)+'dB';};vol.onchange=()=>render();
    vol.onkeydown=e=>{if(!e.repeat&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))snapshot(false);};
    const pan=element('input','pan');pan.type='range';pan.min=-1;pan.max=1;pan.step=.01;pan.value=c.pan||0;pan.title='Панорама';pan.setAttribute('aria-label','Панорама '+(inserts?'Insert '+c.id+' · ':'')+c.name);
    pan.onpointerdown=()=>snapshot(false);pan.oninput=()=>{c.pan=Number(pan.value);engine.updateMix(project);};
    pan.onkeydown=vol.onkeydown;pan.onchange=()=>render();
    const fx=element('button','mixer-fx',`FX ${inserts?(c.effects?.length||0):''}`);fx.title='Эффекты '+c.name;fx.setAttribute('aria-label','Эффекты '+c.name);fx.onclick=()=>openMixerEffects(inserts?c.id:c.mixerInsert||0);
    strip.append(title,buttons,vol,pan,fx);$('mixerStrips').append(strip);
    if(inserts){const routes=element('button','mixer-route',`↗ ${(c.routes||[]).map(r=>(r.kind==='sidechain'?'SC ':'')+r.to).join(', ')||'нет sends'}`);routes.title='Маршруты и обход FX';routes.onclick=()=>openRouting(c.id);const meter=element('div','insert-meter');meter.dataset.insertMeter=c.id;meter.append(element('i'));strip.append(routes,meter);}
  }
  engine.updateMix(project);
}

function openRouting(id){routingInsert=id;const insert=project.mixer?.inserts?.find(i=>i.id===id);if(!insert)return;
  routingWindow ||= windows.create({id:'routing-editor',title:'Mixer · маршруты',width:560,height:480});
  windows.updateTitle(routingWindow,`Mixer · Insert ${id} · ${insert.name}`);renderMixerRouting(routingWindow.body,project.mixer,insert,{snapshot,changed,liveChanged:liveMixerChange,refresh:()=>openRouting(id),error:message=>toast(message,true),sampleRate:engine.context?.sampleRate||48000});windows.show(routingWindow.id);
}
function openAutomation(){
  automationWindow ||= windows.create({id:'automation-editor',title:'Автоматизация',width:690,height:500});
  renderAutomationEditor(automationWindow.body,project,{snapshot,changed,refresh:openAutomation,add:()=>{
    if(project.channels.length>=512)return toast('Достигнут лимит каналов.',true);snapshot();const id=Math.max(...project.channels.map(c=>c.id))+1,p=currentPattern(),target=currentChannel();
    project.channels.push({id,kind:'unsupported',sourceType:5,name:'Automation '+id,color:'#9abed7',volume:0,pan:0,muted:true});project.automation ||= [];
    project.automation.push({id:uid('a'),channel:id,name:'Automation '+id,enabled:true,minRaw:0,maxRaw:12800,links:[{target:{scope:'channel',id:target.id,parameter:'volume'},supported:true,manual:true}],points:[{tick:0,value:1,curve:'linear'},{tick:p.length,value:1,curve:'linear'}]});
    if(!project.clips.some(c=>c.kind==='pattern'))project.clips.push({id:uid('c'),kind:'pattern',ref:p.id,start:0,length:p.length,offset:0,track:0});
    project.clips.push({id:uid('c'),kind:'automation',ref:id,start:0,length:p.length,offset:0,track:Math.min(499,Math.max(0,...project.clips.map(c=>c.track))+1)});mode='song';changed();openAutomation();
  }});windows.show(automationWindow.id);
}
const autoButton=element('button','','Auto');autoButton.title='Автоматизация проекта';autoButton.setAttribute('aria-label','Автоматизация проекта');autoButton.onclick=openAutomation;$('mixerFxBtn').after(autoButton);
const mixerToggle=element('button','','Inserts / Channels');mixerToggle.onclick=()=>{mixerView=mixerView==='inserts'?'channels':'inserts';renderMixer();};document.querySelector('.mixer .panel-title').append(mixerToggle);
const slideToggle=element('button','','Slide'),portaToggle=element('button','','Porta'),noteColor=element('select');slideToggle.setAttribute('aria-label','Slide выбранной или новой ноты');portaToggle.setAttribute('aria-label','Portamento выбранной или новой ноты');noteColor.setAttribute('aria-label','Цветовая группа нот');
for(let i=0;i<16;i++){const option=element('option','',`Color ${i+1}`);option.value=i;noteColor.append(option);}
slideToggle.onclick=()=>{const n=currentPattern().notes.find(n=>n.id===selectedNote);if(n){snapshot();n.slide=!(n.slide||n.flags&8);n.flags=(n.flags||0)&~8|(n.slide?8:0);}else{const prior=noteMemory.get(selectedChannel);newSlide=!(prior?(prior.slide||prior.flags&8):newSlide);noteMemory.update(selectedChannel,{slide:newSlide,flags:(prior?.flags??0x4000)&~8|(newSlide?8:0)});}changed();};
portaToggle.onclick=()=>{const n=currentPattern().notes.find(n=>n.id===selectedNote);if(n){snapshot();n.portamento=!n.portamento;}else{newPorta=!(noteMemory.get(selectedChannel)?.portamento??newPorta);noteMemory.update(selectedChannel,{portamento:newPorta});}changed();};
noteColor.onchange=()=>{const n=currentPattern().notes.find(n=>n.id===selectedNote);if(n){snapshot();n.colorGroup=Number(noteColor.value);}else{newColor=Number(noteColor.value);noteMemory.update(selectedChannel,{colorGroup:newColor});}changed();};document.querySelector('.piano .panel-title').append(slideToggle,portaToggle,noteColor);

function pianoPoint(e) {const r=$('pianoCanvas').getBoundingClientRect();return {x:e.clientX-r.left+Number($('pianoCanvas').dataset.originX||0),y:e.clientY-r.top+Number($('pianoCanvas').dataset.originY||0)};}
function findNote(x,y) {return [...currentPattern().notes].reverse().find(n=>{if(n.channel!==selectedChannel)return false;const b=noteBox(n);return x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;});}
function touchTransaction(e){return e.pointerType==='touch'?{undo:undoStack.slice(),redo:redoStack,selectedNote,selectedClip,patternId,patternLength:currentPattern().length,memory:noteMemory.get(selectedChannel)}:null;}
function cancelTouchEdit(){
  if(!drag?.transaction)return;
  const d=drag,t=d.transaction;drag=null;engine.stopPreview();
  if(d.type==='note'){
    const p=currentPattern(),n=p.notes.find(n=>n.id===d.id);
    if(d.created)p.notes=p.notes.filter(n=>n.id!==d.id);else if(n)Object.assign(n,{start:d.start,key:d.key,length:d.length});
    p.length=t.patternLength;if(t.memory)noteMemory.remember(t.memory);else noteMemory.channels.delete(selectedChannel);
  }else if(d.type==='clip'){
    const clip=project.clips.find(c=>c.id===d.id);if(clip)Object.assign(clip,{start:d.start,track:d.track,length:d.length});
  }else if(d.type==='seek')selectStart(t.startTick,d.end);
  undoStack=t.undo;redoStack=t.redo;selectedNote=t.selectedNote;selectedClip=t.selectedClip;patternId=t.patternId;
  render();
}
$('pianoCanvas').oncontextmenu=e=>e.preventDefault();
$('pianoCanvas').onpointerdown=e=>{
  if(e.isPrimary===false)return;
  const {x,y}=pianoPoint(e);
  if(y-$('pianoScroll').scrollTop<RULER){if(e.button===0){e.preventDefault();selectStart(Math.round(x/zoom*project.ppq/snapTicks())*snapTicks());}return;}
  const hit=findNote(x,y);
  if(e.button===2) {if(hit){snapshot();currentPattern().notes=currentPattern().notes.filter(n=>n!==hit);selectedNote=null;changed();}return;}
  if(e.button!==0)return;
  if(!hit&&mobile?.active&&mobile.tool==='resize')return;
  const transaction=touchTransaction(e);snapshot();const pattern=currentPattern();let note=hit;
  if(!note) {
    const key=clamp(HIGH-Math.floor((y-RULER)/ROW),LOW,HIGH),start=Math.max(0,Math.floor(x/zoom*project.ppq/snapTicks())*snapTicks());
    note=noteMemory.create({id:uid('n'),channel:selectedChannel,start,key},noteDefaults());
    pattern.notes.push(note);pattern.length=Math.max(pattern.length,Math.ceil((note.start+note.length)/(project.ppq*4))*project.ppq*4);
  }
  rememberNote(note);selectedNote=note.id;selectedClip=null;drag={type:'note',transaction,created:!hit,pointerId:e.pointerId,id:note.id,x,y,start:note.start,key:note.key,length:note.length,resize:!!hit&&(mobile?.active?mobile.tool==='resize':x>=noteBox(hit).x+noteBox(hit).w-Math.min(8,Math.max(2,noteBox(hit).w/4)))};
  if(!drag.resize)engine.preview(project,currentChannel(),note.key,note).catch(ex=>toast(ex.message,true));
  $('pianoCanvas').style.cursor=drag.resize?'ew-resize':'grabbing';$('pianoCanvas').setPointerCapture(e.pointerId);renderPiano();renderVelocity();mobile?.update();
};
$('pianoCanvas').onpointermove=e=>{
  if(drag?.type!=='note'||drag.pointerId!==e.pointerId)return;const point=pianoPoint(e),n=currentPattern().notes.find(n=>n.id===drag.id);if(!n)return;
  if(drag.resize)n.length=clamp(dragGridTick(drag.length,point.x-drag.x,zoom,project.ppq,snapTicks(),e.altKey),e.altKey?1:snapTicks(),project.ppq*128);
  else {
    const start=clamp(pointerGridTick(drag.start,point.x/zoom*project.ppq,drag.x/zoom*project.ppq,snapTicks(),e.altKey),0,project.ppq*256),key=clamp(drag.key-(Math.floor((point.y-RULER)/ROW)-Math.floor((drag.y-RULER)/ROW)),LOW,HIGH);
    const moved=start!==n.start||key!==n.key;n.start=start;n.key=key;
    if(moved)engine.preview(project,currentChannel(),key,n).catch(ex=>toast(ex.message,true));
  }
  renderPiano();renderVelocity();
};
function finishNoteDrag(e){if(drag?.type==='note'&&e?.pointerId!==drag.pointerId)return;if(drag?.type==='note'){if(e?.type==='pointerup')$('pianoCanvas').onpointermove(e);engine.stopPreview();$('pianoCanvas').style.cursor='';const p=currentPattern();rememberNote(p.notes.find(n=>n.id===drag.id));p.length=Math.max(p.length,Math.ceil(Math.max(...p.notes.map(n=>n.start+n.length),1)/(project.ppq*4))*project.ppq*4);drag=null;render();}}
$('pianoCanvas').onpointerup=finishNoteDrag;
$('pianoCanvas').onpointercancel=finishNoteDrag;
$('pianoCanvas').onlostpointercapture=finishNoteDrag;
$('keysCanvas').onpointerdown=e=>{const r=$('keysCanvas').getBoundingClientRect(),y=e.clientY-r.top;if(y-$('pianoScroll').scrollTop<RULER)return;const key=HIGH-Math.floor((y-RULER)/ROW);if(key>=LOW&&key<=HIGH)engine.preview(project,currentChannel(),key).catch(ex=>toast(ex.message,true));};
let editorScrollFrame=0;
function redrawScrolledEditors(){cancelAnimationFrame(editorScrollFrame);editorScrollFrame=requestAnimationFrame(()=>{renderPiano();renderPlaylist();renderVelocity();});}
$('pianoScroll').onscroll=redrawScrolledEditors;document.querySelector('.playlist-scroll').addEventListener('scroll',redrawScrolledEditors,{passive:true});
let velocityDrag=null;
function velocityPoint(e){const r=$('velocityCanvas').getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top,width:r.width,height:r.height};}
function applyVelocity(note,value){
  note.velocity=value;rememberNote(note);selectedNote=note.id;$('velocity').value=value;$('velocityValue').textContent=value;renderPiano();renderVelocity();mobile?.update();
}
const velocityCanvas=$('velocityCanvas');velocityCanvas.oncontextmenu=e=>e.preventDefault();
velocityCanvas.onpointerdown=e=>{
  if(e.button!==0&&e.button!==2)return;const p=velocityPoint(e),markers=velocityMarkers(currentPattern().notes,selectedChannel,project.ppq,zoom,$('pianoScroll').scrollLeft,p.width,p.height),note=(mobile?.active?velocityTouchHit:velocityHit)(markers,p.x,p.y,selectedNote);
  if(!note)return;e.preventDefault();snapshot();selectedClip=null;
  if(e.button===2){applyVelocity(note,100);render();return;}
  velocityDrag={id:note.id,pointer:e.pointerId};velocityCanvas.focus();velocityCanvas.setPointerCapture(e.pointerId);applyVelocity(note,velocityAt(p.y,p.height));
};
velocityCanvas.onpointermove=e=>{
  const p=velocityPoint(e);
  if(velocityDrag?.pointer===e.pointerId){const n=currentPattern().notes.find(n=>n.id===velocityDrag.id);if(n)applyVelocity(n,velocityAt(p.y,p.height));return;}
  const note=velocityHit(velocityMarkers(currentPattern().notes,selectedChannel,project.ppq,zoom,$('pianoScroll').scrollLeft,p.width,p.height),p.x,p.y,selectedNote);
  velocityCanvas.style.cursor=note?'ns-resize':'default';velocityCanvas.title=note?`${noteName(note.key)} · Velocity ${note.velocity} · ЛКМ — изменить, ПКМ — 100`:'Перетащите верхнюю ручку Velocity нужной ноты';
};
function finishVelocityDrag(){if(!velocityDrag)return;velocityDrag=null;render();}
velocityCanvas.onpointerup=finishVelocityDrag;velocityCanvas.onpointercancel=finishVelocityDrag;velocityCanvas.onlostpointercapture=finishVelocityDrag;
velocityCanvas.onkeydown=e=>{
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;const n=currentPattern().notes.find(n=>n.id===selectedNote&&n.channel===selectedChannel);if(!n)return;
  e.preventDefault();e.stopPropagation();snapshot();applyVelocity(n,e.key==='Home'?0:e.key==='End'?128:clamp(n.velocity+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?10:1),0,128));render();
};
$('velocity').onpointerdown=()=>{if(selectedNote)snapshot();};
$('velocity').oninput=()=>{const value=Number($('velocity').value),n=currentPattern().notes.find(n=>n.id===selectedNote);if(n){n.velocity=value;rememberNote(n);}else noteMemory.update(selectedChannel,{velocity:value});$('velocityValue').textContent=value;renderVelocity();};
$('velocity').onchange=()=>render();
$('noteLength').onchange=()=>noteMemory.update(selectedChannel,{length:project.ppq*Number($('noteLength').value)});

function playlistPoint(e){const r=$('playlistCanvas').getBoundingClientRect();return{x:e.clientX-r.left+Number($('playlistCanvas').dataset.originX||0),y:e.clientY-r.top+Number($('playlistCanvas').dataset.originY||0)};}
function clipAt(x,y){return [...project.clips].reverse().find(c=>y>=PR+c.track*PT&&y<PR+(c.track+1)*PT&&x>=PL+c.start/project.ppq*PB&&x<PL+(c.start+c.length)/project.ppq*PB);}
function movePlaylistCursor(x,final=false){
  selectStart((x-PL)/PB*project.ppq,drag.end,false);drag.tick=seekTick;
  if(engine.playing&&(final||performance.now()-drag.lastSeek>=100)){
    try{engine.seek(seekTick);drag.lastSeek=performance.now();}catch(ex){stop(false);toast(ex.message,true);}
  }updatePlayheads();
}
$('playlistCanvas').oncontextmenu=e=>e.preventDefault();
$('playlistCanvas').onpointerdown=e=>{
  if(e.isPrimary===false)return;
  if(samplePlacement?.tap){
    if(e.button===0&&playlistDropPosition(e)){
      e.preventDefault();samplePlacement.pointer=e.pointerId;
      $('playlistCanvas').setPointerCapture(e.pointerId);showSampleDrop(e);return;
    }
    return;
  }
  const {x,y}=playlistPoint(e);if(x<PL)return;
  if(y-document.querySelector('.playlist-scroll').scrollTop<PR&&e.button===0){e.preventDefault();const transaction=touchTransaction(e);if(transaction)transaction.startTick=startTick();drag={type:'seek',transaction,pointerId:e.pointerId,lastSeek:-Infinity,end:planProject(project,mode,patternId).end};$('playlistCanvas').setPointerCapture(e.pointerId);movePlaylistCursor(x);return;}
  const clip=clipAt(x,y);if(!clip)return;
  if(e.button===2){snapshot();project.clips=project.clips.filter(c=>c!==clip);selectedClip=null;render();return;}
  const transaction=touchTransaction(e);snapshot();selectedClip=clip.id;selectedNote=null;if(clip.kind==='pattern')patternId=clip.ref;
  drag={type:'clip',transaction,pointerId:e.pointerId,id:clip.id,x,y,start:clip.start,track:clip.track,length:clip.length,resize:mobile?.active&&mobile.tool==='resize'};$('playlistCanvas').setPointerCapture(e.pointerId);render();
};
$('playlistCanvas').onpointermove=e=>{
  if(samplePlacement?.tap&&samplePlacement.pointer===e.pointerId){showSampleDrop(e);return;}
  if(drag?.type==='seek'){if(e.pointerId===drag.pointerId)movePlaylistCursor(playlistPoint(e).x);return;}
  $('playlistCanvas').style.cursor=playlistPoint(e).y-document.querySelector('.playlist-scroll').scrollTop<PR?'ew-resize':'default';
  if(drag?.type!=='clip'||drag.pointerId!==e.pointerId)return;const {x,y}=playlistPoint(e),clip=project.clips.find(c=>c.id===drag.id);if(!clip)return;
  if(drag.resize)clip.length=clamp(dragGridTick(drag.length,x-drag.x,PB,project.ppq,snapTicks(),e.altKey),e.altKey?1:snapTicks(),project.ppq*16384);
  else{clip.start=pointerGridTick(drag.start,(x-PL)/PB*project.ppq,(drag.x-PL)/PB*project.ppq,snapTicks(),e.altKey);clip.track=clamp(drag.track+Math.floor((y-PR)/PT)-Math.floor((drag.y-PR)/PT),0,499);}$('playlistCanvas').style.cursor=drag.resize?'ew-resize':'grabbing';renderPlaylist();
};
function finishPlaylistDrag(e){
  if(samplePlacement?.tap&&samplePlacement.pointer===e.pointerId){
    samplePlacement.pointer=null;
    if(e.type==='pointerup')placeSelectedSample(e);else hideSampleDrop();
  }
  if(drag?.type==='seek'&&e.pointerId===drag.pointerId){movePlaylistCursor(e.type==='pointercancel'?PL+drag.tick/project.ppq*PB:playlistPoint(e).x,true);drag=null;updatePlayheads();}
  else if(drag?.type==='clip'&&drag.pointerId===e.pointerId){if(e.type==='pointerup')$('playlistCanvas').onpointermove(e);drag=null;$('playlistCanvas').style.cursor='';render();}
  if($('playlistCanvas').hasPointerCapture(e.pointerId))$('playlistCanvas').releasePointerCapture(e.pointerId);
}
$('playlistCanvas').onpointerup=finishPlaylistDrag;$('playlistCanvas').onpointercancel=finishPlaylistDrag;
$('playlistCanvas').onlostpointercapture=e=>{
  if(samplePlacement?.tap&&e.pointerId===samplePlacement.pointer){samplePlacement.pointer=null;hideSampleDrop();}
  if(drag?.type==='seek'&&e.pointerId===drag.pointerId){selectStart(drag.tick,drag.end);drag=null;updatePlayheads();}
};
$('playlistCanvas').ondblclick=e=>{
  if(samplePlacement?.tap)return;
  const position=playlistDropPosition(e);if(!position)return;
  const {x,y}=playlistPoint(e),clip=clipAt(x,y);
  if(clip){selectedClip=clip.id;mobileCommand('openClip','playlist');return;}
  insertPattern(currentPattern(),position);
};

function insertPattern(pattern,{start,track},reveal=false){
  snapshot();
  const clip={id:uid('c'),kind:'pattern',ref:pattern.id,start,length:pattern.length,track,offset:0};
  project.clips.push(clip);
  selectedClip=clip.id;selectedNote=null;patternId=pattern.id;mode='song';
  if(reveal)playlistFocus=clip;
  render();
}

const PATTERN_DRAG='application/x-vital-pattern';
let draggedPattern=null;
function renderPatternBank(){
  const bank=$('patternBank');
  const signature=JSON.stringify(project.patterns.map(p=>[p.id,p.name,p.color,p.notes.length]));
  if(bank.dataset.signature===signature){
    const current=bank.querySelector('[aria-pressed=true]');
    if(current?.dataset.id===String(patternId))return;
    current?.setAttribute('aria-pressed','false');
    const next=[...bank.children].find(b=>b.dataset.id===String(patternId));
    next?.setAttribute('aria-pressed','true');next?.scrollIntoView({block:'nearest'});
    return;
  }
  bank.dataset.signature=signature;
  const focused=bank.contains(document.activeElement);
  bank.replaceChildren(...project.patterns.map(p=>{
    const b=element('button','bank-item');
    b.dataset.id=p.id;
    b.append(studioIcon('piano'),element('span','',p.name));
    b.style.setProperty('--pattern',p.color||'#accb98');
    b.title=p.name+' · '+p.notes.length+' нот';
    b.setAttribute('aria-pressed',String(p.id===patternId));
    b.onclick=()=>{$('patternSelect').value=p.id;$('patternSelect').onchange();};
    b.draggable=true;
    b.ondragstart=e=>{
      clearSamplePlacement();draggedPattern=project.patterns.find(item=>item.id===p.id);
      e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData(PATTERN_DRAG,String(p.id));
    };
    b.ondragend=()=>{draggedPattern=null;hideSampleDrop();};
    return b;
  }));
  const current=bank.querySelector('[aria-pressed=true]');
  if(focused)current?.focus({preventScroll:true});
  current?.scrollIntoView({block:'nearest'});
}
$('bankNew').onclick=()=>$('newPattern').click();
$('insertPattern').onclick=()=>mobileCommand('addClip');

async function playPause() {
  if(engine.playing){seekTick=engine.tick();stop(false,true,PAUSE_FADE_SECONDS);return;}
  if(busy)return;busy=true;$('status').textContent='Подготовка аудио…';
  try {
    selectStart(startTick(),planProject(project,mode,patternId).end,false);
    const result=await engine.play(project,mode,patternId,seekTick);
    if(result.cancelled)return;
    $('playBtn').textContent='Ⅱ';$('playBtn').classList.add('running');$('playBtn').setAttribute('aria-label','Пауза');$('audioStatus').textContent='AUDIO RUNNING';
    $('sampleRate').textContent=`${engine.context.sampleRate.toLocaleString()} Hz · stereo`;
    if(result.failures.length)toast('Не прочитаны сэмплы ('+result.failures.length+'): '+result.failures.slice(0,3).join('; ')+(result.failures.length>3?'; остальные — в отчёте импорта.':''),true);
    else toast(mode==='song'?'Воспроизведение аранжировки':'Воспроизведение паттерна');
  }catch(ex){stop(false);toast(ex.message,true);}finally{busy=false;}
}
engine.onEnded=()=>{stop();$('status').textContent='Воспроизведение завершено';};
engine.onError=error=>{stop(false);toast(error.message,true);};
let audioDiagnosticBusy=false;
async function saveAudioDiagnostics(){
  if(audioDiagnosticBusy)return;audioDiagnosticBusy=true;const control=$('engineStats'),title=control.title;
  control.setAttribute('aria-busy','true');
  try{
    const data={version:APP_VERSION,time:new Date().toISOString(),userAgent:navigator.userAgent,
      runtime:engine.getDiagnostics?.()||{native:!!engine.native,diagnostics:{...engine.diagnostics}},
      state:{mode,patternId,selectedChannel},project:structuredClone(project)};
    if(engine.captureDiagnostics){
      if(engine.playing)toast('Собираю диагностику звука: 4 секунды…');
      data.capture=await engine.captureDiagnostics();data.runtime=engine.getDiagnostics();
    }
    // A user-requested local file only; omit encoded media, not live controls.
    const text=JSON.stringify(data,(key,value)=>['sampleData','impulseWave','sourcePluginState','sourceState'].includes(key)||typeof value==='string'&&/^data:/i.test(value)?'[omitted]':value,2);
    if(await download(new Blob([text],{type:'application/json'}),'ML-audio-diagnostics.json')===false)return;
    toast(data.capture?.status==='not-playing'?'Диагностика сохранена без воспроизведения. Для проверки звука запустите Play.':'Диагностика звука сохранена');
  }catch(error){toast('Диагностика: '+error.message,true);}
  finally{audioDiagnosticBusy=false;control.removeAttribute('aria-busy');control.title=title;}
}
$('engineStats').tabIndex=0;$('engineStats').setAttribute('role','button');
$('engineStats').title='Записать 4 секунды диагностики и скачать JSON (без встроенных аудиоданных)';
$('engineStats').onclick=saveAudioDiagnostics;
$('engineStats').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();saveAudioDiagnostics();}};
function updatePlayheads() {
  if(!project)return;const tick=drag?.type==='seek'?seekTick:engine.playing?engine.tick():seekTick;
  $('position').textContent=transportDisplayMode==='seconds'
    ?formatElapsedTime(transportClock.get(project,mode,patternId,engine.playing&&engine.project===project?engine.clock:null).secondsAt(tick))
    :formatMusicalPosition(tick,project.ppq);
  movePlayhead($('pianoPlayhead'),mode==='pattern',tick/project.ppq*zoom);
  movePlayhead($('songPlayhead'),mode==='song',PL+tick/project.ppq*PB);
  for(const [id,visible,left] of [['pianoStart',mode==='pattern',startTick()/project.ppq*zoom],['songStart',mode==='song',PL+startTick()/project.ppq*PB]]){
    movePlayhead($(id),visible&&Math.abs(tick-startTick())>.01,left);
  }
}
function movePlayhead(element,visible,x){
  const display=visible?'block':'none';if(element.style.display!==display)element.style.display=display;
  if(!visible)return;
  element.style.left='0px';element.style.transform=`translateX(${x}px)`;
}
function animate() {
  updatePlayheads();const peak=engine.level();$('masterMeter').style.height=clamp(peak*100,0,100)+'%';
  if(engine.context){const pdc=(engine.buses.mixerGraph?.latencySamples||0)/engine.context.sampleRate*1000;$('engineStats').textContent=engine.native?`Native live · ${engine.renderRate} Hz`:`${engine.diagnostics.scheduled} notes · ${engine.diagnostics.late} late · PDC ${pdc.toFixed(2)} ms`;$('audioStatus').textContent=engine.native?(engine.playing?'NATIVE LIVE':'NATIVE READY'):engine.playing?'AUDIO RUNNING':engine.context.state==='running'?'AUDIO READY':'AUDIO SUSPENDED';if(engine.native)$('sampleRate').textContent=`${engine.renderRate.toLocaleString()} Hz · stereo`;}
  if(performance.now()-lastMeterTime>100){lastMeterTime=performance.now();
    // Read visibility before changing bars; offscreen inserts need no UI meter.
    const bounds=$('mixerStrips').getBoundingClientRect();
    const meters=[...document.querySelectorAll('[data-insert-meter]')].filter(meter=>{
      const rect=meter.getBoundingClientRect();return rect.width>0&&rect.height>0&&rect.right>bounds.left&&rect.left<bounds.right&&rect.bottom>0&&rect.top<innerHeight;
    });
    for(const meter of meters){
      const analyser=engine.buses.mixerGraph?.inserts.get(Number(meter.dataset.insertMeter))?.analyser;let peak=0;
      if(analyser){analyser.vitalData??=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(analyser.vitalData);for(const x of analyser.vitalData)peak=Math.max(peak,Math.abs(x));}
      meter.firstChild.style.width=Math.min(100,peak*100)+'%';meter.classList.toggle('over',peak>1);
    }
  }
  requestAnimationFrame(animate);
}

async function loadLibrary(more=false) {
  more=more===true;
  const filterKey=[libraryKind,$('librarySearch').value,libraryPack].join('\u0000');
  if(more&&filterKey!==libraryFilterKey)return;
  if(more&&(libraryLoading||!libraryHasMore||libraryFailed))return;
  const generation=more?libraryGeneration:++libraryGeneration;
  const offset=more?$('libraryList').children.length:0;
  libraryLoading=true;libraryFailed=false;libraryRetryMore=more;$('libraryRetry').hidden=true;
  $('libraryLoadStatus').textContent=more?'Загружаем следующие звуки…':'Загрузка библиотеки…';
  if(!more){libraryFilterKey=filterKey;libraryHasMore=false;$('libraryList').replaceChildren();$('libraryList').scrollTop=0;}
  try {
    const kind=libraryKind,query=$('librarySearch').value,pack=libraryPack;
    const response=await api(`/api/library?kind=${kind}&q=${encodeURIComponent(query)}&pack=${kind==='sample'?pack:''}&offset=${offset}`);
    if(generation!==libraryGeneration||kind!==libraryKind||query!==$('librarySearch').value||pack!==libraryPack)return;
    if(!more){$('packSelect').replaceChildren(element('option','','Все звуки'),...response.packs.map(p=>{const o=element('option','',p.name==='VITAL Core'?'ML Core':p.name);o.value=p.id;return o;}));$('packSelect').options[0].value='';$('packSelect').value=libraryPack;}
    $('addPack').disabled=!libraryPack||kind!=='sample';
    const shown=offset+response.items.length;
    $('libraryCount').textContent=`${response.total} ${kind==='sample'?'звуков':kind==='score'?'партитур':'проектов'}${shown<response.total?` · показано ${shown}`:''}`;
    libraryHasMore=shown<response.total&&response.items.length>0;
    for(const item of response.items) {
      const row=element('div','library-item');row.title=item.relative;row.draggable=kind==='sample';row.tabIndex=0;
      row.append(element('span','file-symbol',kind==='sample'?'♫':kind==='score'?'♩':'▦'),element('span','library-name',item.name));
      if(kind==='sample') {
        const audio=element('button','mobile-audio-add','Clip');audio.title='Перенести звук в Playlist';audio.setAttribute('aria-label',`Перенести ${item.name} в Playlist`);
        bindSamplePlacementHandle(audio,item);row.append(audio);
        const assign=element('button','', '＋');assign.title='Добавить новый канал';assign.setAttribute('aria-label',`Добавить ${item.name}`);assign.onclick=e=>{e.stopPropagation();addLibraryItems([item]);};row.append(assign);
        row.onclick=async()=>{try{const asset=await api('/api/library/open',{id:item.id});await engine.preview({...project,mixer:null},{id:-1,kind:'sample',sample:asset,rootKey:60,oneShot:true,volume:.55,pan:0,muted:false,solo:false},60);}catch(ex){toast(ex.message,true);}};
        row.ondragstart=e=>{
          if(mobile?.active&&samplePlacement?.pointer!=null){e.preventDefault();return;}
          clearSamplePlacement();nativeSample={item,target:project};
          e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData(SAMPLE_DRAG,item.id);
          e.dataTransfer.setDragImage?.(sampleDragImage(item.name),12,12);
        };
      } else row.onclick=async()=>{try{$('status').textContent='Импорт…';inspectProject(await api('/api/library/open',{id:item.id}));}catch(ex){toast(ex.message,true);}};
      row.onkeydown=e=>{if(e.key==='Enter')row.click();};$('libraryList').append(row);
    }
    if(!response.ready)setTimeout(loadLibrary,1500);
    $('libraryLoadStatus').textContent=libraryHasMore?'Прокрутите ниже — звуки загрузятся автоматически':response.total?'Все звуки загружены':'Ничего не найдено';
  }catch(ex){if(generation!==libraryGeneration)return;libraryFailed=true;$('libraryLoadStatus').textContent='Не удалось загрузить библиотеку';$('libraryRetry').hidden=false;toast(ex.message,true);}
  finally{if(generation===libraryGeneration){libraryLoading=false;if(!libraryFailed)requestAnimationFrame(maybeLoadLibrary);}}
}
function maybeLoadLibrary(){const list=$('libraryList');if(list.clientHeight&&list.scrollHeight-list.scrollTop-list.clientHeight<220&&libraryHasMore&&!libraryLoading&&!libraryFailed)loadLibrary(true);}
$('libraryList').addEventListener('scroll',maybeLoadLibrary,{passive:true});
new ResizeObserver(maybeLoadLibrary).observe($('libraryList'));
$('libraryRetry').onclick=()=>{libraryFailed=false;loadLibrary(libraryRetryMore);};
async function addLibraryItems(items,placement=null,knownDurations=null,target=project) {
  try {
    const isCurrent=()=>project===target;
    if(!isCurrent()||!items.length)return false;
    const checkCapacity=()=>{
      if(target.channels.length+items.length>512)throw new Error('Проект ограничен 512 каналами. Выберите меньше звуков.');
      if(placement&&target.clips.length+items.length>20000)throw new Error('Проект ограничен 20 000 клипами.');
    };
    checkCapacity();
    const samples=[];
    for(const item of items)samples.push(await api('/api/library/open',{id:item.id}));
    if(!isCurrent())return false;
    const durations=knownDurations?[...knownDurations]:[],decoded=new Map();
    if(placement&&!knownDurations){
      let decoder=engine.context;
      for(const sample of samples){
        const cached=engine.buffer({kind:'sample',sample});
        if(cached){durations.push(cached.duration);continue;}
        const bytes=await fetchSampleBytes(sample.url,{isCurrent});
        if(!isCurrent())return false;
        decoder??=new OfflineAudioContext(1,1,48000);
        const sampleAudio=await decodeSample(bytes,decoder);
        if(decoder===engine.context)decoded.set(sample.url,sampleAudio);
        durations.push(sampleAudio.buffer.duration);
      }
    }
    if(!isCurrent())return false;
    checkCapacity();
    snapshot();
    for(const [url,{buffer,metadata}] of decoded){
      engine.cache.set(url,buffer);
      engine.sampleMetadata.set(url,metadata);
    }
    for(const [i,sample] of samples.entries()) {
      const id=Math.max(-1,...project.channels.map(c=>c.id))+1;
      project.channels.push(normalizeChannel({id,name:sample.name.replace(/\.[^.]+$/,''),kind:'sample',sample,samplePath:sample.path,sampleData:null,rootKey:sample.rootKey??60,volume:.75,pan:0,muted:false,solo:false,color:['#b6d982','#7dc5db','#d8ae78'][id%3]}));selectedChannel=id;
      if(placement)project.clips.push({id:uid('c'),kind:'audio',ref:id,start:placement.start,length:placement.length??Math.max(1,Math.round(durations[i]*project.bpm/60*project.ppq)),track:Math.min(499,placement.track+i),offset:0});
    }
    if(placement)mode='song';changed();toast(`Добавлено ${samples.length} ${placement?'аудиоклипов':'каналов в Rack. Включите шаги или добавьте ноты'}`);return true;
  }catch(ex){if(project===target)toast(ex.message,true);return false;}
}
const audioFile=f=>/\.(wav|ogg|mp3|flac|aif|aiff|m4a|wv)$/i.test(f.name);
async function uploadSampleFiles(files) {
  files=[...files].filter(f=>audioFile(f)||/\.zip$/i.test(f.name));
  if(!files.length)throw new Error('Нет поддерживаемых аудиофайлов / ZIP.');
  if(files.length>512||files.reduce((n,f)=>n+f.size,0)>256*1024*1024)throw new Error('Импорт ограничен 512 файлами / 256 МБ.');
  let group=null,last=null;const items=[];const label=(files[0].webkitRelativePath||'').split('/')[0]|| (files.length>1?'Imported sounds':files[0].name.replace(/\.[^.]+$/,''));
  for(const [i,file] of files.entries()) {
    if(file.size>64*1024*1024)throw new Error(file.name+': больше 64 МБ.');
    $('status').textContent=`Импорт звуков ${i+1} / ${files.length}…`;
    const zipped=/\.zip$/i.test(file.name),headers={'Content-Type':'application/octet-stream','X-Filename':encodeURIComponent(file.webkitRelativePath||file.name),'X-Pack-Name':encodeURIComponent(zipped?file.name.replace(/\.zip$/i,''):label)};
    if(group&&!zipped)headers['X-Upload-Group']=group;
    const response=await fetch('/api/library/upload',{method:'POST',headers,body:file});last=await response.json();if(!response.ok)throw new Error(last.error);
    if(!zipped)group=last.uploadGroup;
    items.push(...last.items);
  }
  last.items=[...new Map(items.map(i=>[i.id,i])).values()];libraryPack=last.pack.id;libraryKind='sample';$('librarySearch').value='';
  document.querySelectorAll('[data-kind]').forEach(b=>b.classList.toggle('active',b.dataset.kind==='sample'));
  await loadLibrary();return last;
}
async function dropSampleFiles(transfer,placement=null) {
  const target=project,transferredFiles=[...transfer.files];
  try {
    const entries=[...transfer.items].filter(i=>i.kind==='file').map(i=>i.webkitGetAsEntry?.()||i.getAsFile()).filter(Boolean);
    let files=[];
    async function walk(entry) {
      if(files.length>=512)throw new Error('Перенос ограничен 512 файлами. Импортируйте большую папку по пути.');
      if(entry instanceof File)files.push(entry);
      else if(entry.isFile){const file=await new Promise((resolve,reject)=>entry.file(resolve,reject));Object.defineProperty(file,'webkitRelativePath',{value:entry.fullPath.replace(/^\//,'')});files.push(file);}
      else if(entry.isDirectory){const reader=entry.createReader();while(true){const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));if(!batch.length)break;for(const child of batch)await walk(child);}}
    }
    if(entries.length)for(const entry of entries)await walk(entry);else files=transferredFiles;
    if(project!==target)return;
    if(files.length===1&&(/\.(flp|flm|fsc|json|dawproject|als|midi?)$/i.test(files[0].name)||await hasProjectFile(files[0]))){
      if(project===target)return importFile(files[0]);
      return;
    }
    const result=await uploadSampleFiles(files);await addLibraryItems(result.items.filter(item=>item.kind==='sample'),placement,null,target);
  }catch(ex){toast(ex.message,true);}
}
const playlistDropArea=$('playlistHolder').parentElement,playlistDropMarker=$('playlistDropMarker');
const samplePlacementBar=$('playlistSamplePlacement');
const touchSampleLabel=element('div','sample-drag-label');
touchSampleLabel.hidden=true;touchSampleLabel.setAttribute('aria-hidden','true');document.body.append(touchSampleLabel);
let nativeSample=null,samplePlacement=null,sampleDropPointer=null,sampleDropFrame=0;
const acceptsSampleDrop=transfer=>transfer?.types.includes(SAMPLE_DRAG)||transfer?.types.includes('Files');

function dropInRack(transfer){
  const id=transfer.getData(SAMPLE_DRAG);
  if(!id)return dropSampleFiles(transfer);
  const source=nativeSample;
  if(source?.item.id===id)return addLibraryItems([source.item],null,null,source.target);
}

function sampleDragImage(name){
  const badge=document.createElement('canvas');
  const label='♫  '+(name.length>42?name.slice(0,41)+'…':name);
  const ctx=badge.getContext('2d');
  ctx.font='13px Segoe UI';badge.width=Math.ceil(ctx.measureText(label).width)+18;badge.height=25;
  ctx.fillStyle='#303e43';ctx.fillRect(0,0,badge.width,badge.height);
  ctx.strokeStyle='#7b9386';ctx.strokeRect(.5,.5,badge.width-1,badge.height-1);
  ctx.fillStyle='#e0ebd8';ctx.font='13px Segoe UI';ctx.fillText(label,9,17);
  return badge;
}

function playlistDropPosition(event){
  if(!project||!playlistDropArea.clientWidth||!playlistDropArea.clientHeight)return null;
  const rect=playlistDropArea.getBoundingClientRect();
  const x=event.clientX-rect.left-playlistDropArea.clientLeft,y=event.clientY-rect.top-playlistDropArea.clientTop;
  if(x<0||x>=playlistDropArea.clientWidth||y<PR||y>=playlistDropArea.clientHeight)return null;
  const hit=document.elementFromPoint(event.clientX,event.clientY);
  if(!playlistDropArea.contains(hit)||x+playlistDropArea.scrollLeft<PL)return null;
  const track=Math.floor((y+playlistDropArea.scrollTop-PR)/PT);
  const tick=(x+playlistDropArea.scrollLeft-PL)/PB*project.ppq;
  const step=snapTicks();
  const start=event.altKey?Math.round(tick):Math.floor(tick/step)*step;
  if(track>499||start>project.ppq*100000)return null;
  return {start,track};
}

function paintSampleDrop(position,free){
  playlistDropMarker.hidden=!position;
  if(!position)return;
  playlistDropMarker.style.left=PL+position.start/project.ppq*PB+'px';
  playlistDropMarker.style.top=PR+position.track*PT+2+'px';
  playlistDropMarker.style.width=(free?3:Math.max(5,snapTicks()/project.ppq*PB))+'px';
  playlistDropMarker.style.height=PT-5+'px';
}

function scrollSampleDrop(){
  sampleDropFrame=0;
  const pointer=sampleDropPointer;
  const position=pointer&&playlistDropPosition(pointer);
  if(!position){paintSampleDrop(null);return;}
  const area=playlistDropArea,rect=area.getBoundingClientRect();
  const x=pointer.clientX-rect.left-area.clientLeft,y=pointer.clientY-rect.top-area.clientTop;
  const edge=24;
  const velocity=(distance)=>Math.ceil(clamp(1-distance/edge,0,1)*12);
  const dx=velocity(area.clientWidth-x)-(area.scrollLeft?velocity(x):0);
  const dy=velocity(area.clientHeight-y)-(area.scrollTop?velocity(y-PR):0);
  if(!dx&&!dy)return;
  let grow=false;
  if(dx>0&&area.scrollWidth-area.clientWidth-area.scrollLeft<edge&&area.scrollWidth<(mobile?.active?1000000:20000)){
    playlistDropWidth=area.scrollWidth+PB*16;grow=true;
  }
  if(dy>0&&area.scrollHeight-area.clientHeight-area.scrollTop<edge&&position.track<499&&area.scrollHeight<PR+500*PT){
    playlistDropTrack=Math.min(499,position.track+5);grow=true;
  }
  if(grow)renderPlaylist();
  const left=area.scrollLeft,top=area.scrollTop;
  area.scrollLeft+=dx;area.scrollTop+=dy;
  if(area.scrollLeft!==left||area.scrollTop!==top){
    paintSampleDrop(playlistDropPosition(pointer),pointer.altKey);
    sampleDropFrame=requestAnimationFrame(scrollSampleDrop);
  }
}

function showSampleDrop(event){
  const position=playlistDropPosition(event);
  sampleDropPointer={clientX:event.clientX,clientY:event.clientY,altKey:event.altKey};
  paintSampleDrop(position,event.altKey);
  if(!sampleDropFrame)sampleDropFrame=requestAnimationFrame(scrollSampleDrop);
  return position;
}

function hideSampleDrop(){
  sampleDropPointer=null;cancelAnimationFrame(sampleDropFrame);sampleDropFrame=0;
  playlistDropMarker.hidden=true;touchSampleLabel.hidden=true;
}

function clearSamplePlacement(){
  const pointer=samplePlacement?.pointer;
  samplePlacement=null;nativeSample=null;hideSampleDrop();samplePlacementBar.hidden=true;
  if(pointer==null)return;
  for(const owner of [document.body,$('playlistCanvas')]){
    if(owner.hasPointerCapture(pointer))owner.releasePointerCapture(pointer);
  }
}

function openSamplePlacement(item,target){
  samplePlacement={item,target,tap:true,pointer:null};
  $('playlistSampleName').textContent=`Выберите место для «${item.name}»`;
  samplePlacementBar.hidden=false;
  if(mobile?.active)mobile.show('playlist');
  else if(document.body.dataset.view||windows.items.get('playlistWindow')?.minimized)studioView('playlist');
}

function placeSelectedSample(event){
  const position=playlistDropPosition(event),selection=samplePlacement;
  if(!position||!selection){hideSampleDrop();return false;}
  clearSamplePlacement();addLibraryItems([selection.item],position,null,selection.target);return true;
}

function bindSamplePlacementHandle(button,item){
  button.onpointerdown=e=>{
    if(!mobile?.active||e.isPrimary===false||e.button!==0)return;
    clearSamplePlacement();
    samplePlacement={item,target:project,pointer:e.pointerId,x:e.clientX,y:e.clientY,tap:false,dragging:false};
    document.body.setPointerCapture(e.pointerId);
  };
  button.onclick=e=>{e.stopPropagation();clearSamplePlacement();openSamplePlacement(item,project);};
}

window.addEventListener('pointermove',e=>{
  const selection=samplePlacement;
  if(!selection||selection.tap||selection.pointer!==e.pointerId)return;
  if(!selection.dragging){
    if(Math.hypot(e.clientX-selection.x,e.clientY-selection.y)<9)return;
    selection.dragging=true;mobile?.show('playlist');
    touchSampleLabel.textContent='♫  '+selection.item.name;
  }
  touchSampleLabel.hidden=false;
  const labelWidth=touchSampleLabel.offsetWidth;
  touchSampleLabel.style.left=clamp(e.clientX+14,4,Math.max(4,innerWidth-labelWidth-4))+'px';
  touchSampleLabel.style.top=Math.max(4,e.clientY-40)+'px';
  showSampleDrop(e);
});

window.addEventListener('pointerup',e=>{
  const selection=samplePlacement;
  if(!selection||selection.tap||selection.pointer!==e.pointerId)return;
  if(selection.dragging&&placeSelectedSample(e))return;
  // A touch tap or a release outside the grid stays in explicit placement mode.
  clearSamplePlacement();openSamplePlacement(selection.item,selection.target);
});
window.addEventListener('pointercancel',e=>{if(samplePlacement?.pointer===e.pointerId)clearSamplePlacement();});
document.body.addEventListener('lostpointercapture',e=>{
  if(e.target===document.body&&samplePlacement?.pointer===e.pointerId)clearSamplePlacement();
});
window.addEventListener('blur',clearSamplePlacement);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(samplePlacement||nativeSample))clearSamplePlacement();});
$('cancelPlaylistSample').onclick=clearSamplePlacement;

playlistDropArea.ondragover=e=>{
  if(!acceptsSampleDrop(e.dataTransfer)&&!(draggedPattern&&e.dataTransfer.types.includes(PATTERN_DRAG)))return;
  e.preventDefault();e.dataTransfer.dropEffect=showSampleDrop(e)?'copy':'none';
};
playlistDropArea.ondragleave=e=>{
  if(!playlistDropArea.contains(e.relatedTarget))hideSampleDrop();
};
playlistDropArea.ondrop=e=>{
  if(draggedPattern&&e.dataTransfer.types.includes(PATTERN_DRAG)){
    e.preventDefault();e.stopPropagation();
    const position=playlistDropPosition(e),pattern=draggedPattern;
    draggedPattern=null;hideSampleDrop();
    if(position&&project.patterns.includes(pattern))insertPattern(pattern,position);
    return;
  }
  if(!acceptsSampleDrop(e.dataTransfer))return;
  e.preventDefault();e.stopPropagation();
  const placement=playlistDropPosition(e);
  const id=e.dataTransfer.getData(SAMPLE_DRAG),source=nativeSample;
  clearSamplePlacement();
  if(!placement){
    const files=e.dataTransfer.files;
    if(files.length===1&&/\.(flp|flm|fsc|json|dawproject|als|midi?)$/i.test(files[0].name))importFile(files[0]);
    return;
  }
  if(id){if(source?.item.id===id)addLibraryItems([source.item],placement,null,source.target);}
  else dropSampleFiles(e.dataTransfer,placement);
};
document.addEventListener('dragend',clearSamplePlacement);
$('packSelect').onchange=()=>{libraryPack=$('packSelect').value;loadLibrary();};
$('addPack').onclick=async()=>{try{const pack=await api('/api/library/pack',{id:libraryPack});await addLibraryItems(pack.items);}catch(ex){toast(ex.message,true);}};
$('importPack').onclick=()=>windows.show('packDialog');
$('pickPackFiles').onclick=()=>$('packFiles').click();$('pickPackFolder').onclick=()=>$('packFolder').click();
for(const id of ['packFiles','packFolder'])$(id).onchange=async e=>{try{const result=await uploadSampleFiles(e.target.files);windows.close('packDialog');toast(`В библиотеку добавлен пак ${result.pack.name}: ${result.items.length} звуков. ＋ пак — добавить каналы в проект.`);}catch(ex){toast(ex.message,true);}finally{e.target.value='';}};
$('openPackPath').onclick=async()=>{try{const result=await api('/api/library/import-path',{path:$('packPath').value});libraryPack=result.pack.id;libraryKind='sample';$('librarySearch').value='';document.querySelectorAll('[data-kind]').forEach(b=>b.classList.toggle('active',b.dataset.kind==='sample'));await loadLibrary();windows.close('packDialog');toast(`Пак добавлен: ${result.pack.name}, ${result.items.length} звуков.`);}catch(ex){toast(ex.message,true);}};
$('refreshLibrary').onclick=async()=>{try{const info=await api('/api/library/refresh',{});await loadLibrary();toast('Локальная библиотека Meat Loops обновлена.');}catch(ex){toast(ex.message,true);}};
async function prepareSamples(target,files){
  let decoder;
  return planRelink(target,files,async file=>{
    decoder??=new OfflineAudioContext(1,1,48000);
    await decodeSample(await file.arrayBuffer(),decoder);
    return dataUrl(new Blob([file],{type:/^audio\/[a-z0-9.+-]+$/i.test(file.type)?file.type:'audio/wav'}));
  },MAX_AUDIO_BYTES);
}
function attachSamples(target,changes){
  for(const {sample,src,filename} of changes){
    sample.sampleData=src;sample.samplePath=filename;
    sample.sample={name:filename,resolved:true,path:''};
  }
  const refs=sampleReferences(target),missing=refs.filter(({sample:s})=>!s.sampleData&&!s.sample?.url);
  target.report.samples={resolved:refs.length-missing.length,missing:missing.length,missingNames:missing.map(({sample:s})=>s.sample?.name||s.samplePath)};
  target.report.warnings=(target.report.warnings||[]).filter(w=>!w.startsWith('Не найдены сэмплы:')&&!w.startsWith('ZIP · missing / ambiguous'));
}
async function relinkSamples(target,files){
  if(!files.length||target!==project)return;
  try{
    const changes=await prepareSamples(target,files);
    if(project!==target)return;
    if(!changes.length)return toast('0 · '+t('Сэмплы найдены'),true);
    snapshot(true);attachSamples(target,changes);
    changed();renderReport();toast(t('Сэмплы найдены')+' · '+changes.length);
  }catch(error){toast(error.message,true);}
}
function renderReport() {
  const root=$('reportContent');root.replaceChildren();const r=project.report||{};
  root.append(element('p','', 'Импорт — частичный. Неподдерживаемые данные перечислены ниже; исходный файл не меняется.'));
  for(const [name,value] of [['Файл',r.source||project.name],['Формат',displayFormat(r.format)],[['DAWproject','MIDI','ALS','FLM'].includes(r.format)?'Версия':'Версия FL',r.version||'—'],['Нот',project.patterns.reduce((s,p)=>s+p.notes.length,0)],['Паттернов',project.patterns.length],['Клипов',project.clips.length],['PPQ',project.ppq]]) {
    const row=element('div','report-stat');row.append(element('span','',name),element('strong','',value));root.append(row);
  }
  if(r.samples){const row=element('div','report-stat');row.append(element('span','','Сэмплы найдены'),element('strong','',`${r.samples.resolved} / ${r.samples.resolved+r.samples.missing}`));root.append(row);}
  if(r.samples?.missing){
    const target=project,input=element('input'),pick=element('button','',t('Выбрать файл')+' · Audio × '+r.samples.missing);
    input.type='file';input.multiple=true;input.accept='audio/*,.wav,.ogg,.mp3,.flac,.aiff,.aif,.m4a';
    input.onchange=()=>relinkSamples(target,[...input.files]);pick.onclick=()=>input.click();
    root.append(pick,element('p','',(r.samples.missingNames||[]).slice(0,20).join(' · ')));
  }
  if(r.playlist?.status==='empty')root.append(element('p','','Playlist исходного файла пуст. Для сохранённых нот автоматически выбран режим PAT.'));
  if(r.stepNotes)root.append(element('p','',`Шаговых нот: ${r.stepNotes}. Ширина 1/16 служит для редактирования; длительность сэмпла определяется настройками его огибающей.`));
  if(project.mixer?.inserts?.some(i=>i.effects?.length)){root.append(element('h3','','Импортированные эффекты'));for(const insert of project.mixer.inserts)for(const fx of insert.effects||[])root.append(element('p','',`${insert.id===0?'Master':`Insert ${insert.id}`} · ${fx.sourcePlugin||fx.name||fx.type} → ${fx.audioProcessing===false?'заметки проекта; звуковой обработки нет':fx.type==='unsupported'?'не исполнен':fx.implementationStatus==='partial'?'частичная независимая реализация; ограничения в окне FX':'независимая реализация Meat Loops; точность DSP не подтверждена'}`));}
  for(const warning of [...(r.warnings||[]),...mixerRouting(project.mixer?.inserts||[]).warnings])root.append(element('div','report-warning',warning));
  if(r.dependencies?.length){root.append(element('h3','','Исходные инструменты FLP'));for(const c of r.dependencies)root.append(element('p','',c.name+' → '+c.plugin));}
  if(['DAWproject','MIDI','ALS','FLM'].includes(r.format))return;
  root.append(element('h3','', 'Что поддержано'),element('p','', 'Ноты и slide по цветовым группам; сэмплеры, основные каналы, BPM/PPQ; известные Playlist clips, цели автоматизации, шины и sends микшера. Неизвестные параметры и DSP плагинов остаются неподдержанными.'));
  const ignored=Object.entries(r.unknownEventCounts||{});if(ignored.length){const details=element('details');details.append(element('summary','','Дополнительные события файла'),element('p','',ignored.map(([id,n])=>`${id} × ${n}`).join(' · ')));root.append(details);}
}

$('playBtn').onclick=playPause;$('stopBtn').onclick=()=>stop(true,true,PAUSE_FADE_SECONDS);$('undoBtn').onclick=()=>undo();$('redoBtn').onclick=()=>undo(true);
function updateTransportModeLabel(){
  const seconds=transportDisplayMode==='seconds',label=seconds?'Время: минуты, секунды, сотые. Нажмите для тактов и долей.':'Позиция: такты, доли, сотые доли. Нажмите для времени в секундах.';
  $('transportClock').title=label;$('transportClock').setAttribute('aria-label',label);$('transportClock').setAttribute('aria-pressed',String(seconds));
}
$('transportClock').onclick=()=>{transportDisplayMode=nextTransportMode(transportDisplayMode);saveTransportMode(transportDisplayMode);updateTransportModeLabel();updatePlayheads();};
updateTransportModeLabel();
$('patternMode').onclick=()=>{stop();mode='pattern';seekTick=startTick();render();};$('songMode').onclick=()=>{if(!project.clips.length)return toast('Playlist пуст: добавьте паттерн двойным щелчком.');stop();mode='song';seekTick=startTick();render();};
$('patternSelect').onchange=()=>{stop();patternId=Number($('patternSelect').value);seekTick=startTick();selectedNote=null;rackBar=0;render();centerPiano();};
$('newPattern').onclick=()=>{snapshot();patternId=Math.max(...project.patterns.map(p=>p.id))+1;project.patterns.push({id:patternId,name:'Pattern '+patternId,color:currentChannel().color,length:project.ppq*4,notes:[]});rackBar=0;changed();};
$('addSynth').onclick=()=>{snapshot();selectedChannel=Math.max(...project.channels.map(c=>c.id))+1;project.channels.push(normalizeChannel({id:selectedChannel,name:'ML Analog',kind:'synth',instrument:normalizeInstrument('init'),color:'#b3a4dc',rootKey:60,volume:.5,pan:0,muted:false,solo:false}));changed();openInstrument(selectedChannel);};
$('bpm').onchange=()=>{const value=Number($('bpm').value);if(value>=10&&value<=999){snapshot();project.bpm=value;changed();}else $('bpm').value=project.bpm;};
$('masterVolume').oninput=()=>{engine.masterLevel=Number($('masterVolume').value);engine.updateMix(project);$('masterDb').textContent=engine.masterLevel===0?'−∞ dB':(20*Math.log10(engine.masterLevel)).toFixed(1)+' dB';};
$('zoomIn').onclick=()=>{zoom=Math.min(150,zoom*1.25);renderPiano();renderVelocity();};$('zoomOut').onclick=()=>{zoom=Math.max(20,zoom/1.25);renderPiano();renderVelocity();};$('snap').onchange=()=>{renderPiano();renderPlaylist();};
$('prevBar').onclick=()=>{rackBar=Math.max(0,rackBar-1);renderRack();$('rackBar').textContent='BAR '+(rackBar+1);};$('nextBar').onclick=()=>{rackBar=Math.min(63,rackBar+1);renderRack();$('rackBar').textContent='BAR '+(rackBar+1);};
$('importBtn').onclick=()=>windows.show('importDialog');$('pathBtn').onclick=()=>windows.show('importDialog');$('projectFile').onchange=e=>importFile(e.target.files[0]);
$('openPath').onclick=async()=>{try{const result=await api('/api/import-path',{path:$('projectPath').value});windows.close('importDialog');inspectProject(result);}catch(ex){toast(ex.message,true);}};
$('sampleFile').onchange=async e=>{if(assignChannel===null){try{const result=await uploadSampleFiles(e.target.files);await addLibraryItems(result.items);}catch(ex){toast(ex.message,true);}}else await assignSample(e.target.files[0],assignChannel);e.target.value='';};$('addSampleBtn').onclick=()=>{assignChannel=null;$('sampleFile').click();};
$('demoBtn').onclick=async()=>{try{setProject(await api('/api/demo'));}catch(ex){toast(ex.message,true);}};$('saveBtn').onclick=openSaveFormats;
function exchangeExtension(format){
  if(format.endsWith('zip'))return '.zip';
  if(format.startsWith('als'))return '.als';
  if(format.startsWith('midi'))return '.mid';
  return format==='flp'?'.flp':'.dawproject';
}
function refreshExchange(){
  const stats=$('exchangeStats'),button=$('exchangeSave');
  stats.replaceChildren();button.disabled=true;
  const format=$('exchangeType').value,midi=format.startsWith('midi');
  button.querySelector('strong').textContent=$('exchangeType').selectedOptions[0].textContent;
  button.querySelector('span').textContent=exchangeExtension(format);
  $('exchangeInfo').textContent=format.startsWith('als')?'ALS · Alpha · '+t('Без плагинов и сложной автоматизации. Сэмплы включены только в ZIP.'):format.startsWith('flp')?(format==='flpzip'?'ZIP · audio ≤ 40 MiB · ':'FLP · ')+t('Без плагинов и сложной автоматизации. Сэмплы включены только в ZIP.'):midi?'MIDI · BPM · CC · Pitch Bend · Sustain':format==='audio'?'Playlist · WAV (PCM / Float) · 40 MiB · BPM':losses;
  try{
    const scope=$('exchangeScope').value;
    if(format.startsWith('flp')||midi){
      const pats=scope==='song'?project.patterns:[currentPattern()];
      const muted=new Set(project.channels.filter(c=>c.muted).map(c=>c.id));
      const notes=midi?planProject(project,scope,patternId).events.filter(e=>e.type==='note'&&e.key<=127&&!muted.has(e.channel)).length:
        pats.reduce((n,p)=>n+p.notes.length,0);
      const audio=!midi&&scope==='song'?project.clips.filter(c=>c.kind==='audio'&&!c.muted):[];
      if(!notes&&!audio.length)throw new Error('Нет поддерживаемых нот.');
      stats.textContent=t('Нот')+' · '+notes+' / '+(midi?t('Без аудиоклипов'):'Audio · '+audio.length);
      if(!midi){
        const ids=new Set(audio.map(c=>c.ref));
        for(const pat of pats)for(const note of pat.notes)ids.add(note.channel);
        const channels=project.channels.filter(c=>ids.has(c.id));
        const skipped=channels.filter(c=>c.kind!=='sample'||c.sampleMap?.zones?.length).length;
        if(skipped)stats.append(element('span','omitted','Synth / Multisample × '+skipped));
      }
      button.disabled=false;return;
    }
    const wave=format==='audio'||format==='alszip';
    const {tracks,stats:counts}=collectArrangement(project,scope,patternId,wave);
    const badge=(label,count,omitted=false)=>stats.append(element('span',omitted?'omitted':'',t(label)+' · '+count));
    badge('Дорожки',tracks.length);badge('Клипов',counts.clips);badge('Нот',counts.notes);
    if(counts.audio)badge(wave?'WAV':'Без аудиоклипов',counts.audio,!wave);
    if(counts.skipped)badge('Пропущено нот',counts.skipped,true);
    button.disabled=false;
  }catch(error){stats.textContent=t(error.message);}
}
function openSaveFormats(){
  if(!project)return;
  $('exchangeScope').options[0].disabled=!project.clips.length;
  $('exchangeScope').value=project.clips.length?mode:'pattern';
  $('exchangeInfo').textContent=losses;
  refreshExchange();
  $('saveFormats').showModal();
}
$('exchangeType').onchange=$('exchangeScope').onchange=refreshExchange;
$('closeFormats').onclick=()=>$('saveFormats').close();
$('nativeSave').onclick=()=>{$('saveFormats').close();saveProject();};
$('exchangeSave').onclick=async()=>{
  try{
    const scope=$('exchangeScope').value;
    $('exchangeSave').disabled=true;
    const format=$('exchangeType').value,midi=format.startsWith('midi');
    let blob;
    if(format==='flpzip'||format.startsWith('als')){
      const source=project;
      blob=format==='flpzip'?await exportFlpZip(source,scope,patternId):
        await exportAls(project,scope,patternId,format==='als11'?11:12,format==='alszip');
      if(project!==source||!$('saveFormats').open||format!==$('exchangeType').value||scope!==$('exchangeScope').value)return;
    }else if(format==='flp')blob=exportFlp(project,scope,patternId);
    else if(midi)blob=writeMidi(project,scope,patternId,Number(format.at(-1)));
    else{
      const data=collectArrangement(project,scope,patternId,format==='audio');
      const withWav=format==='audio'&&scope==='song'&&project.clips.length>0;
      blob=exportDawproject(withWav?await embedAudio(data,project):data,APP_VERSION);
      if(!$('saveFormats').open||format!==$('exchangeType').value||scope!==$('exchangeScope').value)return;
    }
    const name=scope==='song'?project.name:project.name+' - '+currentPattern().name;
    $('saveFormats').close();
    await download(blob,name.replace(/[<>:"/\\|?*]/g,'_')+(exchangeExtension(format)));
  }catch(error){$('saveFormats').close();toast(error.message,true);}
};
const wavExport=mountWavExport($('wavExportContent'),{getState:()=>({project,mode,patternId}),
  render:async(snapshot,renderMode,selectedPattern,options,sink)=>{if(busy)throw new Error('Дождитесь завершения текущей операции.');busy=true;stop(false);try{return await engine.renderToSink(snapshot,renderMode,selectedPattern,options,sink);}finally{busy=false;}},
  download,notice:(message,error)=>toast(message,error)});
$('wavBtn').onclick=()=>{if(busy)return;wavExport.refresh();windows.show('wavExportPanel');};
$('reportBtn').onclick=()=>{renderReport();windows.show('reportDrawer');};$('helpBtn').onclick=()=>windows.show('helpDialog');
document.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{libraryKind=button.dataset.kind;document.querySelectorAll('[data-kind]').forEach(b=>b.classList.toggle('active',b===button));loadLibrary();});
$('librarySearch').oninput=()=>{clearTimeout(libraryTimer);libraryTimer=setTimeout(loadLibrary,200);};
document.addEventListener('keydown',e=>{
  const target=e.target,editing=target.isContentEditable||target.closest('textarea,select,input:not([type=range]):not([type=checkbox]):not([type=radio])');
  if(e.defaultPrevented||editing||$('midiPicker').open||$('saveFormats').open)return;
  if(e.code==='Space'){if(target.closest('button,a,summary,input,select'))return;e.preventDefault();playPause();}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();undo(true);}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'&&(selectedNote||selectedClip)){e.preventDefault();mobileCommand('copy');}
  if(e.key==='Delete'&&!target.closest('input,button,select')&&(selectedNote||selectedClip)){snapshot();if(selectedNote)currentPattern().notes=currentPattern().notes.filter(n=>n.id!==selectedNote);if(selectedClip)project.clips=project.clips.filter(c=>c.id!==selectedClip);selectedNote=null;selectedClip=null;render();}
});
document.addEventListener('dragover',e=>{
  if(e.dataTransfer?.types.includes('Files')||(nativeSample&&e.target.closest('.rack')))e.preventDefault();
});
document.addEventListener('drop',e=>{
  if(e.defaultPrevented||!acceptsSampleDrop(e.dataTransfer))return;
  e.preventDefault();
  if(e.target.closest('.rack'))dropInRack(e.dataTransfer);
  else if(!e.dataTransfer.getData(SAMPLE_DRAG))dropSampleFiles(e.dataTransfer);
});
window.addEventListener('resize',()=>{if(project)render();});
window.addEventListener('error',e=>toast('Ошибка интерфейса: '+e.message,true));
window.addEventListener('unhandledrejection',e=>toast('Ошибка: '+(e.reason?.message||e.reason),true));
function setupWindows(){
  for(const [id,title,width,height] of [['wavExportPanel','Экспорт WAV',480,590],['recordPanel','Запись · микрофон / линейный вход',540,700],['reportDrawer','Совместимость проекта',420,530],['effectPanel','Meat Loops · Mixer FX',470,540],['importDialog','Открыть проект',520,390],['packDialog','Добавить набор звуков',540,510],['helpDialog','Управление Meat Loops',550,520]])windows.adopt($(id),{title,width,height});
  const panels=[['.browser','browserWindow','Browser',350,550],['.rack','rackWindow','Channel rack',640,310],['.playlist','playlistWindow','Playlist',800,360],['.piano','pianoWindow','Piano roll',850,460],['.mixer','mixerWindow','Mixer',850,260]];
  const actions=[];
  for(const [selector,id,title,width,height] of panels){
    const panel=document.querySelector('main '+selector),open=()=>{
      const name=selector.slice(1);
      if(mobile?.active)return mobile.show(name);
      if(document.body.dataset.view===name)studioView('overview');
      windows.detach(panel,{id,title,width,height});
    };
    const button=element('button','mini detach-panel','↗');button.type='button';button.title='Открыть отдельным окном';button.setAttribute('aria-label','Отдельное окно: '+title);button.onclick=open;panel.querySelector('.panel-title').append(button);actions.push({title,open});
  }
  const menu=$('windowsMenu'),closeMenu=()=>{menu.classList.add('hidden');$('windowsBtn').setAttribute('aria-expanded','false');};
  $('windowsBtn').onclick=()=>{
    if(!menu.classList.contains('hidden'))return closeMenu();menu.replaceChildren();
    const command=(title,fn)=>{const b=element('button','',title);b.type='button';b.title=title;b.onclick=()=>{fn();closeMenu();};menu.append(b);};
    menu.append(element('strong','','Рабочие панели'));for(const a of actions)command(a.title,a.open);
    menu.append(element('strong','','Расположение'));command('Упорядочить открытые окна',()=>windows.tile());command('Сбросить расположение',()=>windows.reset());command('Вернуть панели в рабочую область',()=>{for(const w of [...windows.items.values()])if(w.kind==='workspace')windows.close(w.id);});
    const open=[...windows.items.values()].filter(w=>w.open);if(open.length){menu.append(element('strong','','Открытые окна'));for(const w of open)command((w.minimized?'▱ ':'')+w.title,()=>windows.show(w.id));}
    menu.classList.remove('hidden');$('windowsBtn').setAttribute('aria-expanded','true');
  };
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target)&&!$('windowsBtn').contains(e.target))closeMenu();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.classList.contains('hidden')){e.preventDefault();e.stopPropagation();closeMenu();$('windowsBtn').focus();}},{capture:true});
}
// Keep the panel DOM, event handlers and song state when expanding an editor.
const viewBar=element('nav','studio-views');
viewBar.setAttribute('aria-label','Рабочая область');
const viewNames={overview:['Обзор','Escape'],playlist:['Playlist','F5'],rack:['Channel rack','F6'],piano:['Piano roll','F7'],mixer:['Mixer','F9']};
function studioView(name){
  if(mobile?.active)return;
  const view=name==='overview'?'':name;
  if(view&&windows.items.get(view+'Window')?.open)windows.close(view+'Window');
  document.body.dataset.view=view;
  for(const b of viewBar.children)b.setAttribute('aria-pressed',String(b.dataset.view===(view||'overview')));
  if(project)requestAnimationFrame(()=>{
    renderPlaylist();renderPiano();renderVelocity();updatePlayheads();
    if(view==='playlist')renderPatternBank();
    if(view==='piano'||!view)centerPiano();
  });
}
for(const [name,[label,key]] of Object.entries(viewNames)){
  const b=element('button','view-toggle');b.dataset.view=name;b.title=label+' · '+key;
  b.setAttribute('aria-label',label);b.setAttribute('aria-keyshortcuts',key);
  b.append(studioIcon(name),element('span','',label));
  b.onclick=()=>studioView(document.body.dataset.view===name?'overview':name);
  viewBar.append(b);
}
document.querySelector('.transport .undo').before(viewBar);
studioView('overview');
for(const [id,icon] of [['importBtn','folder'],['saveBtn','save'],['wavBtn','wave'],['instrumentBtn','piano'],['mixerFxBtn','mixer'],['undoBtn','undo'],['redoBtn','redo']]){
  const b=$(id);
  if(id==='undoBtn'||id==='redoBtn')b.replaceChildren(studioIcon(icon));
  else b.prepend(studioIcon(icon));
}
autoButton.prepend(studioIcon('auto'));
// All creation commands share the same project/undo and file handlers.
const addMenu=element('div','creation-menu'),addButton=element('button','creation-toggle','Добавить');
addButton.id='addButton';addMenu.id='creationMenu';addMenu.hidden=true;
addButton.prepend(studioIcon('plus'));addButton.setAttribute('aria-controls',addMenu.id);
addButton.setAttribute('aria-expanded','false');
$('demoBtn').before(addButton);document.body.append(addMenu);
function toggleCreation(open){
  addButton.setAttribute('aria-expanded',String(open));addMenu.hidden=!open;
  if(open){
    const r=addButton.getBoundingClientRect();
    addMenu.style.left=Math.max(6,Math.min(r.left,innerWidth-addMenu.offsetWidth-6))+'px';
    addMenu.style.top=Math.max(6,Math.min(r.bottom+5,innerHeight-addMenu.offsetHeight-6))+'px';
    addMenu.querySelector('button').focus({preventScroll:true});
  }
}
addButton.onclick=()=>toggleCreation(addMenu.hidden);
for(const [label,icon,action] of [
  ['Новый паттерн','piano',()=>$('newPattern').click()],
  ['Паттерн в Playlist','playlist',()=>{if(mobile.active)mobile.show('playlist');else studioView('playlist');mobileCommand('addClip');}],
  ['Синтезатор','rack',()=>$('addSynth').click()],
  ['Сэмпл из файла…','wave',()=>$('addSampleBtn').click()],
  ['Запись голоса…','record',()=>$('voiceBtn').click()],
  ['Эффекты микшера…','mixer',()=>$('mixerFxBtn').click()],
  ['Автоматизация…','auto',()=>autoButton.click()]
]){
  const b=element('button','',label);b.prepend(studioIcon(icon));
  b.onclick=()=>{toggleCreation(false);if(project)action();};addMenu.append(b);
}
document.addEventListener('pointerdown',e=>{
  if(!addMenu.hidden&&!addButton.contains(e.target)&&!addMenu.contains(e.target))toggleCreation(false);
});
document.addEventListener('keydown',e=>{
  if(addMenu.hidden)return;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();toggleCreation(false);addButton.focus();}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const items=[...addMenu.children],i=items.indexOf(document.activeElement);
    items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
  }
},true);
addMenu.addEventListener('focusout',e=>{if(e.relatedTarget&&!addMenu.contains(e.relatedTarget)&&e.relatedTarget!==addButton)toggleCreation(false);});
window.addEventListener('resize',()=>toggleCreation(false));
const locate=element('button','mini locate-notes');locate.title='Показать ноты канала';locate.setAttribute('aria-label',locate.title);locate.id='locateNotes';
locate.append(studioIcon('center'));locate.onclick=()=>{centerPiano();renderPiano();};
$('zoomIn').after(locate);
const playlistSnap=$('snap').cloneNode(true);
playlistSnap.id='playlistSnap';
playlistSnap.setAttribute('aria-label','Сетка Playlist');
playlistSnap.onchange=()=>{$('snap').value=playlistSnap.value;$('snap').dispatchEvent(new Event('change'));};
$('snap').addEventListener('change',()=>{playlistSnap.value=$('snap').value;});
const snapLabel=element('label','playlist-snap','Сетка');
snapLabel.append(playlistSnap);$('insertPattern').before(snapLabel);
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.repeat||mobile?.active||!project||e.altKey||e.shiftKey||
    e.target.closest('input,textarea,select,[contenteditable=true],.floating-window,dialog'))return;
  if(e.ctrlKey||e.metaKey){
    const action={KeyS:'saveBtn',KeyO:'importBtn'}[e.code];
    if(action){e.preventDefault();if(e.code==='KeyS')saveProject();else $(action).click();}
    return;
  }
  const entry=Object.entries(viewNames).find(([,v])=>v[1]===e.key);
  if(!entry||e.key==='Escape'&&(!document.body.dataset.view||[...windows.items.values()].some(w=>w.open&&!w.minimized)))return;
  e.preventDefault();viewBar.querySelector('[data-view="'+entry[0]+'"]').click();
});
setupWindows();
document.addEventListener('ml-language',()=>{if(project){renderPlaylist();renderPiano();}});
const voiceUI=mountVoiceRecorder($('recordPanel'),{
  contextProvider:()=>engine.context?.state==='running'?engine.context:null,
  onStarted:info=>{
    let tick=seekTick;
    if(engine.playing){const elapsed=Math.max(0,info.context.currentTime-info.time),seconds=Math.max(0,engine.context.currentTime-elapsed-engine.startTime);tick=engine.clock?engine.clock.tickAt(engine.clock.secondsAt(engine.fromTick)+seconds):engine.tick();}
    return {project,tick};
  },
  onSave:async(file,take,{destination,track,offsetMs})=>{
    if(destination==='playlist'&&take.anchor?.project!==project)throw new Error('Проект изменён после записи. Выберите Channel rack или скачайте WAV.');
    let placement=null;
    if(destination==='playlist'){
      const clock=tempoClock(project,compileAutomation(automationSegments(project,'song',patternId))),start=Math.max(0,clock.tickAt(clock.secondsAt(take.anchor.tick)+offsetMs/1000));
      placement={start,track,length:clock.tickAt(clock.secondsAt(start)+take.duration)-start};
    }
    const target=project,result=await uploadSampleFiles([file]);
    if(project!==target)throw new Error('Проект изменён. Запись сохранена в библиотеку; добавьте её оттуда.');
    if(!await addLibraryItems(result.items,placement,[take.duration]))throw new Error('Запись есть в библиотеке. Не удалось добавить её в проект.');
  },
  onDownload:download,onIndicator:recording=>$('voiceBtn').classList.toggle('recording-active',recording),
});
voiceRecorder=voiceUI.recorder;
windows.items.get('recordPanel').onClose=()=>voiceRecorder.stop();
$('voiceBtn').onclick=()=>{windows.show('recordPanel');voiceUI.open();};
function mobileCommand(action,value){
  if(!project)return;
  if(action==='channel'){selectChannel(value,true);return;}
  if(action==='center'){centerPiano();renderPiano();return;}
  if(action==='instrument'){openInstrument();return;}
  const note=value==='playlist'?null:currentPattern().notes.find(n=>n.id===selectedNote&&n.channel===selectedChannel),clip=value==='piano'?null:project.clips.find(c=>c.id===selectedClip);
  if(action==='openClip'&&clip){
    if(clip.kind==='pattern'){patternId=clip.ref;const first=currentPattern().notes[0];if(first)selectedChannel=first.channel;selectedClip=selectedNote=null;if(mobile.active)mobile.show('piano');else studioView('piano');render();centerPiano();}
    else if(clip.kind==='automation')openAutomation();else openInstrument(clip.ref);return;
  }
  if(action==='addClip'){
    const track=Math.max(-1,...project.clips.map(c=>c.track))+1;
    if(track>499)return toast('Нет свободной дорожки в конце Playlist',true);
    insertPattern(currentPattern(),{start:Math.floor(seekTick/snapTicks())*snapTicks(),track},true);
    return;
  }
  if(!note&&!clip)return;snapshot();
  if(action==='delete'){if(note)currentPattern().notes=currentPattern().notes.filter(n=>n!==note);if(clip)project.clips=project.clips.filter(c=>c!==clip);selectedNote=selectedClip=null;}
  if(action==='copy'){const source=note||clip,copy=cloneEvent(source,uid(note?'n':'c'),{start:source.start+source.length});if(note){rememberNote(copy);currentPattern().notes.push(copy);currentPattern().length=Math.max(currentPattern().length,copy.start+copy.length);selectedNote=copy.id;}else{project.clips.push(copy);selectedClip=copy.id;}}
  render();
}
const liveInput=new LiveInput(engine,{onError:error=>{performanceView?.stop();toast(error.message,true);}});
performanceView=mountPerformance({live:liveInput,getContext:()=>({project,channel:project&&currentChannel(),snap:project?snapTicks():24,velocity:Number($('velocity').value)}),onChannel:id=>selectChannel(id),onError:message=>toast(message,true),onStart:()=>stop(false,true),onCommit:take=>{
  if(take.project!==project||!project.channels.some(c=>c.id===take.channel)){toast('Проект или инструмент изменён. Партия не добавлена.',true);return false;}
  if(project.patterns.length>=2048||project.clips.length>=20000||project.patterns.reduce((n,p)=>n+p.notes.length,0)+take.notes.length>100000){toast('Достигнут лимит нот, клипов или паттернов проекта.',true);return false;}
  snapshot();const id=Math.max(0,...project.patterns.map(p=>p.id))+1,channel=project.channels.find(c=>c.id===take.channel),start=Math.floor(playbackMarkers.get('song',patternId)/(project.ppq*4))*project.ppq*4;
  project.patterns.push({id,name:`${channel.name} · Live`,color:channel.color,length:take.length,notes:take.notes.map(n=>({...n,id:uid('n')}))});
  project.clips.push({id:uid('c'),kind:'pattern',ref:id,start,length:take.length,offset:0,track:Math.min(499,Math.max(-1,...project.clips.map(c=>c.track))+1)});
  patternId=id;selectedChannel=channel.id;mode='song';selectedNote=selectedClip=null;seekTick=startTick();render();mobile?.show('playlist');toast(`Добавлено ${take.notes.length} нот в Playlist`);return true;
}});
mobile=mountMobileUI({windows,onCancelEdit:cancelTouchEdit,onPanel:name=>{if(name!=='playlist'&&samplePlacement?.tap)clearSamplePlacement();performanceView.show(name==='perform');},getSelection:name=>!!project&&(name==='piano'?currentPattern().notes.some(n=>n.id===selectedNote&&n.channel===selectedChannel):project.clips.some(c=>c.id===selectedClip)),onCommand:mobileCommand,onLayout:center=>{
  requestAnimationFrame(()=>{const active=mobile?.active;ROW=active?24:14;PT=active?56:34;PB=active?32:22;if(project){render();if(center)centerPiano();}});
}});
// Small observable API for local integration checks and future native-shell integration.
window.vital={engine,recorder:voiceRecorder,liveInput,performance:performanceView,get mobile(){return mobile;},get project(){return project;},get state(){return{mode,patternId,selectedChannel,seekTick,startTick:startTick()};},setProject,plan:()=>planProject(project,mode,patternId),validateOwnProject};
try {setProject(await api('/api/demo'));await loadLibrary();requestAnimationFrame(animate);}catch(ex){toast('Не удалось запустить приложение: '+ex.message,true);}
