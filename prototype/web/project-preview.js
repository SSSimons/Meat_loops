import {previewModel,auditionSelection,previewSections,previewSection} from './project-transfer.js';
import {t} from './i18n.js';

const $=id=>document.getElementById(id);
const time=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
function overview(canvas,row,end){
  const w=canvas.width=row.blocks.length ? 540 : 1,h=canvas.height=42,ctx=canvas.getContext('2d');
  if(!end||!ctx)return;
  const scale=w/end;
  let budget=6000;
  ctx.fillStyle=row.channel.color;
  for(const {clip,notes,period} of row.blocks){
    ctx.globalAlpha=clip.muted ? .08 : notes ? .18 : .65;
    ctx.fillRect(clip.start*scale,5,Math.max(1,clip.length*scale-1),h-10);
    if(!notes||clip.muted||budget<=0)continue;
    ctx.globalAlpha=1;
    const offset=(clip.offset||0)%period;
    for(let i=-offset;i<clip.length&&budget>0;i+=period){
      for(const note of notes){
        if(--budget<0)break;
        const begin=Math.max(0,i+note.start),stop=Math.min(clip.length,i+note.start+note.length);
        if(stop>begin)ctx.fillRect((clip.start+begin)*scale,h-8-note.key/132*(h-16),Math.max(2,(stop-begin)*scale),4);
      }
    }
  }
}

export function previewProject(value,{makeEngine,beforePlay,apply,cursor,level,fromMidi,prepareSamples,attachSamples}){
  const dialog=$('midiPicker'),list=$('midiParts'),all=$('pvAll'),seek=$('pvSeek');
  if(dialog.open)throw new Error('Дождитесь завершения текущей операции.');
  const section=$('pvSection'),sections=previewSections(value);
  let source=value,model=previewModel(source),loading=false;
  section.hidden=!sections.length;
  section.replaceChildren(new Option(t('Предпросмотр')+' · '+value.name,''),
    ...sections.map((entry,i)=>new Option(entry.name,String(i))));
  section.value='';
  const midi=fromMidi;
  const info=$('pvInfo'),play=$('pvPlay'),controls=new Map();
  const events=new AbortController(),on=(node,event,handler)=>node.addEventListener(event,handler,{signal:events.signal});
  let player=null,frame=0;
  const selected=()=>new Set([...controls].filter(([,box])=>box.checked).map(([id])=>id));
  const position=tick=>{
    seek.value=Math.round(tick/Math.max(1,model.end)*10000);
    const elapsed=time(model.clock.secondsAt(tick));
    if($('pvTime').textContent!==elapsed)$('pvTime').textContent=elapsed;
    seek.setAttribute('aria-valuetext',elapsed);
    list.style.setProperty('--pv-position',seek.value/100+'%');
  };
  const error=message=>{info.className='error';info.textContent=t(message);};
  function stop(){
    cancelAnimationFrame(frame);
    const previous=player;player=null;
    if(previous){
      previous.stop();
      previous.context?.close?.().catch(()=>{});
    }
    play.textContent='▶';play.setAttribute('aria-label',t('Воспроизвести'));
  }
  function update(){
    stop();
    const count=selected().size;
    all.checked=!!count&&count===controls.size;all.indeterminate=!!count&&!all.checked;
    $('pvCount').textContent=t('Дорожки')+' · '+count+'/'+controls.size;
    $('pvMerge').disabled=$('pvPiano').disabled=loading||!count;
    $('pvOpen').disabled=loading||midi&&!count;
    section.disabled=loading;
    play.disabled=loading||!count||!model.end;
    info.className='';info.textContent=t('При добавлении сохраняется микшер текущего проекта.');
  }
  list.replaceChildren();
  $('previewType').textContent=[t('Предпросмотр'),value.report.format||'ML',value.bpm+' BPM',value.ppq+' PPQ'].join('  ·  ');
  $('previewTitle').textContent=value.name;
  $('pvPiano').hidden=!midi&&value.report.format!=='FSC';
  $('pvOrigin').value='zero';$('pvOrigin').lastElementChild.disabled=!cursor;
  $('pvTiming').value='beats';
  $('pvOpen').textContent=t(midi?'Открыть проект':'Открыть целиком');
  const locate=$('pvLocate'),files=$('pvFiles');
  files.value='';
  function rows(){
    $('pvSummary').textContent=t('Нот')+' · '+model.tracks.reduce((n,r)=>n+r.notes,0)+' / '+t('Клипов')+' · '+model.audition.clips.length;
    $('pvLength').textContent=time(model.seconds);
    const keep=controls.size?selected():null;
    const scroll=list.scrollTop;
    controls.clear();list.replaceChildren();
    const missing=model.tracks.reduce((n,r)=>n+r.missing,0);
    locate.hidden=!missing;locate.disabled=false;
    locate.textContent=t('Выбрать файл')+' · Audio × '+missing;
    const warnings=[...value.report.warnings];
    if(missing)warnings.unshift(t('Не найдены сэмплы:')+' '+model.missingNames.slice(0,40).join(' · '));
    $('pvIssues').hidden=!warnings.length;$('pvIssues').open=false;
    $('pvIssueTitle').textContent=t('Совместимость проекта')+' · '+warnings.length;
    $('pvWarnings').replaceChildren(...warnings.slice(0,100).map(w=>{
      const p=document.createElement('p');p.textContent=t(w);return p;
    }));
    for(const row of model.tracks){
      const c=row.channel,label=document.createElement('label'),box=document.createElement('input');
      const div=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');
      const canvas=document.createElement('canvas');
      label.className='pv-row';name.translate=false;name.textContent=c.name;name.title=c.name;
      box.type='checkbox';box.checked=!keep||keep.has(c.id);controls.set(c.id,box);
      meta.textContent=[c.midiChannel!=null?'CH '+(c.midiChannel+1):'',row.notes?'♫ '+row.notes:'',
        row.audio?'Audio × '+row.audio:'',row.missing?'⚠ '+row.missing:'',c.muted?'Mute':'',!row.blocks.length?'PAT':''].filter(Boolean).join(' · ');
      if(row.missing)meta.className='pv-missing';
      canvas.setAttribute('aria-hidden','true');overview(canvas,row,model.end);
      div.append(name,meta);label.append(box,div,canvas);list.append(label);
    }
    if(!controls.size)list.textContent=t('Нет поддерживаемых нот.');
    list.scrollTop=scroll;
  }
  rows();position(0);
  on(section,'change',()=>{
    stop();
    try{
      source=previewSection(value,section.value===''?null:sections[Number(section.value)]);
      model=previewModel(source);
      controls.clear();list.scrollTop=0;rows();position(0);update();
    }catch(ex){error(ex.message);}
  });
  on(locate,'click',()=>files.click());
  on(files,'change',async()=>{
    if(!files.files.length||loading)return;
    const picked=[...files.files];files.value='';
    loading=true;locate.disabled=true;update();info.textContent=t('Подготовка аудио…');
    try{
      const changes=await prepareSamples(value,picked);
      if(events.signal.aborted||!dialog.open)return;
      if(changes.length){
        attachSamples(value,changes);
        model=previewModel(source);rows();
      }
      loading=false;locate.disabled=false;update();
      info.textContent=t('Сэмплы найдены')+' · '+changes.length;
    }catch(ex){
      if(events.signal.aborted||!dialog.open)return;
      loading=false;locate.disabled=false;update();error(ex.message);
    }
  });
  on(all,'change',()=>{for(const box of controls.values())box.checked=all.checked;update();});
  on(list,'change',update);
  on(list,'click',e=>{
    if(e.target.tagName!=='CANVAS')return;
    e.preventDefault();
    const rect=e.target.getBoundingClientRect();
    seek.value=Math.round((e.clientX-rect.left)/rect.width*10000);
    seek.dispatchEvent(new Event('input'));
  });
  on(seek,'input',()=>{
    const tick=Math.round(Number(seek.value)/10000*model.end);
    position(tick);
    if(player?.playing){
      try{player.seek(tick);}catch(ex){stop();error(ex.message);}
    }
  });
  on(play,'click',async()=>{
    if(player){stop();return;}
    let current;
    try{
      beforePlay();
      const keep=selected(),tick=+seek.value>=10000?0:Math.round(+seek.value/10000*model.end);
      const project=auditionSelection(model,keep);
      player=current=makeEngine();current.masterLevel=level();
      current.onError=e=>{if(player===current){stop();error(e.message);}};
      play.textContent='■';play.setAttribute('aria-label',t('■ Остановить'));
      info.textContent=t('Подготовка аудио…');
      const result=await current.play(project,'song',source.patterns[0].id,tick);
      if(current!==player)return;
      if(result.cancelled){stop();return;}
      const requested=Math.round(+seek.value/10000*model.end);
      if(requested!==tick&&requested<model.end)current.seek(requested);
      info.textContent=result.failures?.length?result.failures.slice(0,2).join(' · '):t('Предпросмотр');
      const step=()=>{
        if(current!==player)return;
        if(!current.playing||current.tick()>=model.end){stop();position(0);return;}
        position(current.tick());frame=requestAnimationFrame(step);
      };
      step();
    }catch(ex){if(!current||current===player){stop();error(ex.message);}}
  });
  on($('pvCancel'),'click',()=>dialog.close('cancel'));
  for(const id of ['pvPiano','pvOpen','pvMerge'])on($(id),'click',()=>{
    stop();
    try{
      apply($(id).value,selected(),{source,at:$('pvOrigin').value==='cursor'?cursor:0,timing:$('pvTiming').value});
      dialog.close($(id).value);
    }catch(ex){error(ex.message);}
  });
  on(dialog,'drop',e=>{
    e.preventDefault();e.stopPropagation();
    if(locate.hidden||loading||!e.dataTransfer?.files.length)return;
    files.files=e.dataTransfer.files;files.dispatchEvent(new Event('change'));
  });
  on(dialog,'close',()=>{stop();events.abort();section.replaceChildren();list.replaceChildren();$('pvWarnings').replaceChildren();});
  on(window,'pagehide',stop);
  update();dialog.showModal();
}
