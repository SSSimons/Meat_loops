import {createDiskWavSink} from './wav-stream.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function mountWavExport(root,{getState,render,download,notice}){
 const form=node('form');form.className='wav-export-form';root.replaceChildren(form);
 const fields=[];
 const field=(label,input)=>{const row=node('label',label);row.className='export-field';input.setAttribute('aria-label',label);row.append(input);form.append(row);fields.push(input);return input;};
 const select=(label,values)=>{const input=node('select');for(const [value,name] of values){const option=node('option',name);option.value=value;input.append(option);}return field(label,input);};
 const filename=field('Имя файла',node('input'));filename.type='text';filename.required=true;filename.maxLength=160;
 const mode=select('Что сохранить',[['song','Вся аранжировка · SONG'],['pattern','Паттерн · PAT']]);
 const pattern=field('Паттерн',node('select'));
 pattern.translate=false;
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
 const changed=()=>{pattern.disabled=exporting||mode.value!=='pattern';dither.disabled=exporting||format.value==='float32';};mode.onchange=changed;format.onchange=changed;
 const refresh=()=>{if(exporting)return;const state=getState();filename.value=state.project.name;mode.value=state.mode;pattern.replaceChildren();
  for(const p of state.project.patterns){const option=node('option',p.name||`Pattern ${p.id}`);option.value=p.id;pattern.append(option);}pattern.value=state.patternId;changed();};
 form.onsubmit=async event=>{
  event.preventDefault();event.stopImmediatePropagation();if(exporting)return;
  const source=getState(),snapshot=structuredClone(source.project),selectedPattern=Number(pattern.value),renderMode=mode.value;
  const options={sampleRate:Number(rate.value),tail:tail.value},encodeOptions={format:format.value,channels:channels.value,normalize:normalize.checked,dither:dither.checked&&format.value!=='float32'};
  const name=(filename.value.trim()||'Meat Loops').replace(/\.wav$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')+'.wav';
  exporting=true;for(const input of fields)input.disabled=true;submit.disabled=true;progress.hidden=false;status.textContent='Офлайн-рендер… Это может занять время.';
  let sink;
  try{
   sink=await createDiskWavSink({...encodeOptions,onProgress:info=>{progress.max=info.totalFrames;progress.value=info.frames;status.textContent=`${info.phase==='encode'?'Запись WAV':'Офлайн-рендер'} · ${Math.min(100,Math.floor(info.frames/info.totalFrames*100))}%`;}});
   const result=await render(snapshot,renderMode,selectedPattern,options,sink);download(result.file,name);
   status.textContent=`Готово · ${result.duration.toFixed(2)} с · ${(result.bytes/1048576).toFixed(2)} МБ`+(result.rf64?' · RF64':'')+(result.clippedSamples?` · Ограничено значений PCM: ${result.clippedSamples}. Для сохранения пиков выберите float32 или нормализацию.`:'');notice('WAV сохранён: '+name);
  }catch(error){await sink?.abort().catch(()=>{});status.textContent=error.name==='QuotaExceededError'?'Недостаточно свободного места для временного экспорта WAV.':error.message;notice(status.textContent,true);}
  finally{exporting=false;for(const input of fields)input.disabled=false;submit.disabled=false;progress.hidden=true;changed();}
 };
 return {refresh};
}
