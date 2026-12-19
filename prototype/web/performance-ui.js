import {t} from './i18n.js';
import {PerformanceTake,countInBeat,performanceKeys} from './performance-take.js';
import {noteName} from './music.js';
import {renderPianoKeyboard} from './piano-keyboard.js';

const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text)e.textContent=text;return e;};
const button=(text,label,fn)=>{const b=el('button','',text);b.type='button';b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;return b;};

export function mountPerformance({live,getContext,onChannel,onCommit,onError,onStart}){
  const root=el('section','perform panel');root.setAttribute('aria-label','Клавиши и пэды');
  const top=el('div','perform-toolbar'),channel=el('select','perform-channel');channel.setAttribute('aria-label','Инструмент для игры');
  channel.onchange=()=>onChannel(Number(channel.value));
  const keys=button('Клавиши','Играть на клавишах',()=>setMode('keys')),pads=button('Пэды','Играть на пэдах',()=>setMode('pads'));top.append(channel,keys,pads);
  const controls=el('div','perform-controls'),record=button('● Запись','Записать ноты с отсчётом',()=>arm()),stop=button('■','Остановить запись нот',()=>finish()),commit=button('＋ В трек','Добавить сыгранный паттерн в Playlist',()=>save());
  const metro=button('♩','Метроном записи',()=>{metronome=!metronome;metro.classList.toggle('active',metronome);metro.setAttribute('aria-pressed',String(metronome));});metro.classList.add('active');metro.setAttribute('aria-pressed','true');
  const quantize=el('input','');quantize.type='checkbox';quantize.checked=true;quantize.setAttribute('aria-label','Привязать записанные ноты к сетке');
  const quantLabel=el('label','perform-quantize','Сетка');quantLabel.prepend(quantize);controls.append(record,stop,metro,quantLabel,commit);
  const info=el('div','perform-info'),status=el('span','','Выберите инструмент и играйте'),octave=el('span',''),octDown=button('−','Октава ниже',()=>shift(-12)),octUp=button('＋','Октава выше',()=>shift(12));
  info.append(status,octDown,octave,octUp);
  const surface=el('div','perform-surface'),count=el('output','perform-count');count.hidden=true;count.setAttribute('aria-live','polite');
  const hint=el('p','perform-hint','Клавиши и пэды записывают ноты выбранного инструмента. Готовую партию можно добавить в трек.');root.append(top,controls,info,surface,count,hint);document.querySelector('main .workspace').append(root);
  let active=false,ready=false,loading=false,arming=false,preparing=0,context=null,take=null,finished=null,mode='keys',base=60,timer=null,nextClick=0,metronome=true;
  const held=new Map();let disposeKeyboard=null;
  const velocity=()=>{const value=Number(getContext().velocity);return Number.isFinite(value)?Math.max(0,Math.min(128,value)):100;};
  function draw(){
    disposeKeyboard?.();disposeKeyboard=null;surface.replaceChildren();surface.classList.toggle('is-pads',mode==='pads');
    keys.classList.toggle('active',mode==='keys');pads.classList.toggle('active',mode==='pads');keys.setAttribute('aria-pressed',String(mode==='keys'));pads.setAttribute('aria-pressed',String(mode==='pads'));
    if(mode==='keys')disposeKeyboard=renderPianoKeyboard(surface,base);
    else for(const n of performanceKeys(base).slice(0,8)){const b=button(noteName(n.key),`Сыграть ${noteName(n.key)}`,()=>{});b.dataset.key=n.key;b.className='perform-pad';surface.append(b);}
    octave.textContent=`${noteName(base)}–${noteName(base+(mode==='keys'?12:7))}`;octDown.disabled=base<=12;octUp.disabled=base>=108;
  }
  function setMode(value){releaseAll();mode=value;draw();}
  function shift(amount){releaseAll();base=Math.max(12,Math.min(108,base+amount));draw();}
  function update(){
    const c=getContext();if(!c.project)return;
    const signature=c.project.channels.map(v=>v.id+'\0'+v.name).join('\n');
    if(channel.dataset.signature!==signature){channel.replaceChildren(...c.project.channels.map(v=>{const o=el('option','',v.name);o.value=v.id;return o;}));channel.dataset.signature=signature;}
    channel.value=c.channel.id;
    if(active&&(context?.project!==c.project||context?.channel.id!==c.channel.id||(!ready&&!loading))){
      const projectChanged=context&&context.project!==c.project;reset(!!projectChanged);context=c;base=Math.max(12,Math.min(108,Math.floor((c.channel.rootKey??60)/12)*12));draw();prepare(c);
    }
  }
  async function prepare(c){
    const generation=++preparing;ready=false;loading=true;record.disabled=true;status.textContent='Загрузка инструмента…';
    try{const ok=await live.prepare(c.project,c.channel);if(generation!==preparing||!active)return;loading=false;ready=ok;record.disabled=!ok;status.textContent=finished?.notes.length?`${finished.notes.length} нот · готово к добавлению`:ok?'Готово · удерживайте несколько нот':'Инструмент не готов';}
    catch(error){if(generation!==preparing)return;loading=false;status.textContent=error.message;onError(error.message);}
  }
  function show(value){
    if(active===value)return;active=value;
    if(active){update();}else{finish();releaseAll();live.close();ready=loading=false;preparing++;}
  }
  function release(id){
    const value=held.get(id);if(!value)return;held.delete(id);live.off(id);take?.off(id,live.time);
    value.classList.toggle('pressed',[...held.values()].includes(value));
  }
  function releaseAll(){for(const id of [...held.keys()])release(id);}
  surface.addEventListener('pointerdown',e=>{
    const b=e.target.closest('[data-key]');if(!b||e.button!==0||!ready)return;
    e.preventDefault();const value=velocity();
    try{if(!live.on(e.pointerId,Number(b.dataset.key),value))return;held.set(e.pointerId,b);b.classList.add('pressed');take?.on(e.pointerId,Number(b.dataset.key),value,live.time);surface.setPointerCapture(e.pointerId);}catch(error){onError(error.message);}
  });
  surface.addEventListener('pointermove',e=>{
    if(!held.has(e.pointerId))return;const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-key]');
    if(!b||!surface.contains(b)||held.get(e.pointerId)===b)return;release(e.pointerId);
    try{const value=velocity();if(live.on(e.pointerId,Number(b.dataset.key),value)){held.set(e.pointerId,b);b.classList.add('pressed');take?.on(e.pointerId,Number(b.dataset.key),value,live.time);}}catch(error){onError(error.message);}
  });
  surface.addEventListener('keydown',e=>{
    if(!['Enter',' '].includes(e.key))return;const b=e.target.closest('[data-key]');if(!b)return;e.preventDefault();e.stopPropagation();if(e.repeat||!ready)return;
    const id='keyboard-'+b.dataset.key,value=velocity();
    try{if(live.on(id,Number(b.dataset.key),value)){held.set(id,b);b.classList.add('pressed');take?.on(id,Number(b.dataset.key),value,live.time);}}catch(error){onError(error.message);}
  });
  surface.addEventListener('keyup',e=>{if(!['Enter',' '].includes(e.key))return;e.preventDefault();e.stopPropagation();release('keyboard-'+e.target.closest('[data-key]')?.dataset.key);});
  surface.addEventListener('focusout',e=>{const b=e.target.closest('[data-key]');if(b)release('keyboard-'+b.dataset.key);});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])surface.addEventListener(type,e=>release(e.pointerId));
  function updateCount(){
    if(!take)return;
    const time=live.time,beat=countInBeat(time,take.startTime,take.bpm);count.hidden=!beat;if(beat)count.value=String(beat);
    status.textContent=beat?'Отсчёт · приготовьтесь':`Запись · ${Math.max(0,Math.floor((time-take.startTime)*take.bpm/60)+1)} доля · ${take.notes.length+take.active.size} нот`;
    while(nextClick<time+.1){if(metronome&&nextClick>=time-.01)live.click(Math.max(time,nextClick),Math.round((nextClick-take.startTime)/(60/take.bpm))%4===0);nextClick+=60/take.bpm;}
    if(time>=take.startTime+take.maxSeconds)finish();
  }
  async function arm(){
    if(take){finish();return;}if(!ready||arming)return;
    if(finished?.notes.length&&!globalThis.confirm(t('Начать новую запись? Предыдущую партию можно сначала добавить в трек.')))return;
    arming=true;try{await live.resume();}catch(error){onError(error.message);return;}finally{arming=false;}
    if(!active||!ready||document.hidden)return;
    onStart();releaseAll();finished=null;commit.disabled=true;
    const c=getContext();context=c;const start=live.time+.05;
    take=new PerformanceTake({ppq:c.project.ppq,bpm:c.project.bpm,channel:c.channel.id,quantum:quantize.checked?c.snap:0,startTime:start+4*60/c.project.bpm,maxSeconds:Math.min(300,4096*60/c.project.bpm)});
    nextClick=start;record.classList.add('recording');record.textContent='● Идёт запись';record.setAttribute('aria-pressed','true');channel.disabled=quantize.disabled=true;
    updateCount();timer=setInterval(updateCount,25);
  }
  function finish(){
    if(!take)return;releaseAll();const captured=take;finished={notes:captured.finish(live.time),length:captured.length,project:context.project,channel:context.channel.id};take=null;
    clearInterval(timer);timer=null;live.cancelClicks();count.hidden=true;record.classList.remove('recording');record.textContent='● Запись';record.setAttribute('aria-pressed','false');channel.disabled=quantize.disabled=false;commit.disabled=!finished.notes.length;
    status.textContent=finished.notes.length?`${finished.notes.length} нот · готово к добавлению`:'Запись без нот';
  }
  function save(){
    finish();if(!finished?.notes.length)return;
    if(onCommit(finished)){finished=null;commit.disabled=true;status.textContent='Партия добавлена в Playlist';}
  }
  function reset(discard=true){finish();releaseAll();live.close();ready=loading=false;preparing++;take=null;if(discard){finished=null;context=null;commit.disabled=true;}}
  function suspend(){finish();releaseAll();live.silence();}
  window.addEventListener('blur',suspend);document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();});
  stop.disabled=false;commit.disabled=true;record.disabled=true;record.setAttribute('aria-pressed','false');draw();
  return{root,show,update,reset,stop:suspend,get recording(){return!!take;},get ready(){return ready;}};
}
