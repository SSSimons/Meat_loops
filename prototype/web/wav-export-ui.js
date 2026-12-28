import {streamWavArchive} from './dawproject-zip.js';
import {planProject,audibleChannels} from './music.js';
import {mixerRouting} from './mixer-routing.js';
import {createDiskWavSink} from './wav-stream.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};

export function stemList(project,mode,patternId,kind){
 const active=audibleChannels(project),played=new Set(planProject(project,mode,patternId).events.map(e=>e.channel));
 const sources=project.channels.filter(c=>active.has(c.id)&&played.has(c.id)&&!c.midiOut&&![3,5].includes(c.sourceType));
 if(kind==='channel')return sources.map(c=>({id:c.id,name:c.name,kind}));
 const inserts=project.mixer?.inserts||[],routing=mixerRouting(inserts);
 const ids=new Set(sources.map(c=>c.mixerInsert||0));
 const eligible=i=>i.id&&i.enabled!==false&&(!routing.audible||routing.audible.has(i.id));
 const enabled=new Set(inserts.filter(eligible).map(i=>i.id));
 for(const id of ids){
  if(!enabled.has(id))continue;
  for(const e of routing.edges)if(e.from===id&&e.kind!=='sidechain'&&enabled.has(e.to))ids.add(e.to);
 }
 return inserts.filter(i=>ids.has(i.id)&&enabled.has(i.id)).map(i=>({id:i.id,name:'Insert '+i.id+' '+(i.name||''),kind}));
}

export async function renderStemZip(project,mode,patternId,kind,options,encoding,render,progress,createSink=createDiskWavSink){
 const stems=stemList(project,mode,patternId,kind);
 if(!stems.length)throw new Error(kind==='insert'?'0 Inserts · Master':'0 WAV');
 const archive=await createSink({});
 let writer;
 try{
  writer=await archive.storage.create('stems.zip');
  const zip=streamWavArchive(writer);
  let frames,clippedSamples=0;
  for(const [i,stem] of stems.entries()){
   const sink=await createSink({...encoding,normalize:false,onProgress:info=>progress(i,stems.length,info)});
   try{
    const result=await render(project,mode,patternId,{...options,stem},sink);
    frames??=result.frames;
    if(result.frames!==frames||result.sampleRate!==options.sampleRate)throw new Error('WAV · alignment');
    clippedSamples+=result.clippedSamples;
    await zip.append(stem.name,result.file);
   }finally{await sink.abort();}
  }
  const bytes=await zip.finish();
  return {file:await archive.storage.read('stems.zip'),duration:frames/options.sampleRate,bytes,count:stems.length,clippedSamples};
 }catch(error){
  await writer?.abort().catch(()=>{});
  await archive.abort().catch(()=>{});
  throw error;
 }
}

export function mountWavExport(root,{getState,render,download,notice}){
 const form=node('form');form.className='wav-export-form';root.replaceChildren(form);
 const fields=[];
 const field=(label,input)=>{const row=node('label',label);row.className='export-field';input.setAttribute('aria-label',label);row.append(input);form.append(row);fields.push(input);return input;};
 const select=(label,values)=>{const input=node('select');for(const [value,name] of values){const option=node('option',name);option.value=value;input.append(option);}return field(label,input);};
 const filename=field('Имя файла',node('input'));filename.type='text';filename.required=true;filename.maxLength=160;
 const mode=select('Что сохранить',[['song','Вся аранжировка · SONG'],['pattern','Паттерн · PAT']]);
 const pattern=field('Паттерн',node('select'));
 pattern.translate=false;
 const output=select('WAV',[['master','Master · WAV'],['channel','Channel Rack → WAV · ZIP'],['insert','Mixer Inserts → WAV · ZIP']]);
 const format=select('Формат',[['pcm24','WAV · 24-bit PCM'],['pcm16','WAV · 16-bit PCM'],['float32','WAV · 32-bit float']]);
 const rate=select('Частота дискретизации',[['44100','44 100 Hz'],['48000','48 000 Hz'],['96000','96 000 Hz']]);
 const channels=select('Каналы',[['stereo','Stereo'],['mono','Mono · L + R']]);
 const tail=select('После конца трека',[['leave','Сохранить затухание и хвосты эффектов'],['cut','Обрезать по границе трека / паттерна']]);
 const checkbox=label=>{const input=node('input');input.type='checkbox';field(label,input);return input;};
 const normalize=checkbox('Нормализовать пик до −1 dBFS'),dither=checkbox('Dither · TPDF для PCM');
 const status=node('p','Эффекты микшера включены. Экспорт выполняется без воспроизведения.');status.setAttribute('role','status');status.className='export-status';form.append(status);
 const progress=node('progress');progress.hidden=true;progress.setAttribute('aria-label','Экспорт WAV');form.append(progress);
 const submit=node('button','Сохранить WAV');submit.type='submit';submit.className='primary';form.append(submit);
 let exporting=false;
 const changed=()=>{
  const split=output.value!=='master';
  normalize.disabled=exporting||split;
  submit.textContent=split?'ZIP · WAV (< 4 GiB)':'Сохранить WAV';
  pattern.disabled=exporting||mode.value!=='pattern';dither.disabled=exporting||format.value==='float32';};mode.onchange=changed;format.onchange=changed;
 output.onchange=()=>{changed();status.textContent=output.value==='master'?'Эффекты микшера включены. Экспорт выполняется без воспроизведения.':
   output.value==='insert'?'Post FX · Post Fader · Pre Master · ZIP < 4 GiB':'Post Fader · Pre Mixer · ZIP < 4 GiB';};
 const refresh=()=>{if(exporting)return;const state=getState();filename.value=state.project.name;mode.value=state.mode;pattern.replaceChildren();
  for(const p of state.project.patterns){const option=node('option',p.name||`Pattern ${p.id}`);option.value=p.id;pattern.append(option);}pattern.value=state.patternId;output.onchange();};
 form.onsubmit=async event=>{
  event.preventDefault();event.stopImmediatePropagation();if(exporting)return;
  const source=getState(),snapshot=structuredClone(source.project),selectedPattern=Number(pattern.value),renderMode=mode.value;
  const options={sampleRate:Number(rate.value),tail:tail.value},encodeOptions={format:format.value,channels:channels.value,normalize:normalize.checked,dither:dither.checked&&format.value!=='float32'};
  const name=(filename.value.trim()||'Meat Loops').replace(/\.wav$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')+(output.value==='master'?'.wav':'.zip');
  exporting=true;for(const input of fields)input.disabled=true;submit.disabled=true;progress.hidden=false;status.textContent='Офлайн-рендер… Это может занять время.';
  let sink;
  try{
   const update=(i,count,info)=>{
    progress.max=count;progress.value=i+info.frames/info.totalFrames;
    status.textContent=(count>1?(i+1)+' / '+count+' · ':'')+(info.phase==='encode'?'Запись WAV':'Офлайн-рендер')+' · '+Math.floor(100*progress.value/count)+'%';
   };
   let result;
   if(output.value!=='master'){
    result=await renderStemZip(snapshot,renderMode,selectedPattern,output.value,options,encodeOptions,render,update);
   }else{
    sink=await createDiskWavSink({...encodeOptions,onProgress:info=>update(0,1,info)});
    result=await render(snapshot,renderMode,selectedPattern,options,sink);
   }
   await download(result.file,name);
   status.textContent=(result.count?result.count+' WAV · ':'')+`Готово · ${result.duration.toFixed(2)} с · ${(result.bytes/1048576).toFixed(2)} МБ`+(result.rf64?' · RF64':'')+(result.clippedSamples?` · Ограничено значений PCM: ${result.clippedSamples}. Для сохранения пиков выберите float32 или нормализацию.`:'');notice('WAV сохранён: '+name);
  }catch(error){await sink?.abort().catch(()=>{});status.textContent=error.name==='QuotaExceededError'?'Недостаточно свободного места для временного экспорта WAV.':error.message;notice(status.textContent,true);}
  finally{exporting=false;for(const input of fields)input.disabled=false;submit.disabled=false;progress.hidden=true;changed();}
 };
 return {refresh};
}
