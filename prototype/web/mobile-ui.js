import {MOBILE_PANELS,mobileLayout,mobilePreference,panPosition} from './mobile-layout.js';
import {TwoFingerPan} from './touch-pan.js';

const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text)e.textContent=text;return e;};
const button=(text,label,fn)=>{const b=el('button','',text);b.type='button';b.setAttribute('aria-label',label);b.title=label;b.onclick=fn;return b;};
// Small, local SVG icons; no font glyphs, remote assets or icon runtime.
const icons={menu:'M4 6h16M4 12h16M4 18h16',record:'M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14',
  playlist:'M3 4h18v16H3z M3 9h18M3 15h18 M9 4v5m6 0v6m-8 0v5',
  piano:'M3 5h18v14H3z M9 5v14m6-14v14 M7.5 5v7h3V5m3 0v7h3V5',
  rack:'M3 4h6v5H3z M3 15h6v5H3z M13 5v3m4-3v3m4-3v3M13 16v3m4-3v3m4-3v3',
  mixer:'M5 3v10m0 4v4M3 13h4v4H3zM12 3v4m0 4v10M10 7h4v4h-4zM19 3v8m0 4v6M17 11h4v4h-4z',
  browser:'M2 6h8l2 2h10v12H2z M6 16v-3m4 4v-6m4 5v-3m4 2v-1',
  perform:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  overview:'M3 4h18v16H3z M9 4v16m0-8h12',
  loop:'M3 11V9a3 3 0 0 1 3-3h14m-4-4 4 4-4 4M21 13v2a3 3 0 0 1-3 3H4m4-4-4 4 4 4',
  save:'M4 3h12l4 4v14H4z M8 3v6h7V3M8 21v-8h8v8',
  folder:'M3 18V5h7l2 2h8v3M3 19l3-9h16l-3 9z',
  wave:'M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-9v4',
  auto:'M3 18h4v4H3zM17 2h4v4h-4zM7 20C18 20 6 4 17 4',
  redo:'m16 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12',
  center:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m5-3h8m-4-4v8',
  edit:'m4 16-1 5 5-1L20 8l-4-4Z M14 6l4 4',pan:'M8 11V5a2 2 0 0 1 4 0v6 M12 10V4a2 2 0 0 1 4 0v7 M16 10V7a2 2 0 0 1 4 0v8c0 4-2 7-6 7h-2c-3 0-4-2-6-5l-3-5c-1-2 1-4 3-2l2 2Z',
  resize:'M3 12h18 M7 8l-4 4 4 4 M17 8l4 4-4 4',undo:'M8 5 3 10l5 5 M3 10h11a6 6 0 0 1 0 12',
  more:'M5 12h1 M11 12h1 M17 12h1',minus:'M5 12h14',plus:'M5 12h14 M12 5v14',
  filter:'M3 5h18l-7 8v7l-4-2v-5Z',upload:'M12 16V3 M7 8l5-5 5 5 M4 15v6h16v-6',refresh:'M20 7v5h-5 M4 17v-5h5 M5 7a8 8 0 0 1 13-3l2 3 M4 17l2 3a8 8 0 0 0 13-3',
  chevron:'m8 10 4 4 4-4',close:'m6 6 12 12 M6 18 18 6'};
function icon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.classList.add('mobile-icon');const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',icons[name]||icons.more);svg.append(p);return svg;}
export {icon as studioIcon};
// One set of editors and controls on every host. No duplicate project/audio graph.
export function mountMobileUI({windows,onLayout,onCommand,getSelection,onCancelEdit=()=>{},onPanel=()=>{}}){
  const html=document.documentElement,main=document.querySelector('main');
  let preference='auto',active=false,panel='playlist',tool='edit',menuOpen=false,contextOpen=false;
  try{preference=mobilePreference(localStorage.getItem('vital-layout'));}catch{}
  const query=new URLSearchParams(location.search).get('layout');if(query)preference=mobilePreference(query);
  const panels=new Map(MOBILE_PANELS.map(name=>[name,document.querySelector('main .'+name)]));
  const head=el('header','mobile-head'),context=el('section','mobile-context'),nav=el('nav','mobile-nav');
  head.hidden=context.hidden=nav.hidden=true;
  nav.setAttribute('aria-label','Рабочие экраны');
  const menu=el('section','mobile-home');menu.hidden=true;menu.setAttribute('aria-label','Проект и настройки');
  const menuTitle=el('div','mobile-home-title');menuTitle.append(el('strong','','Meat Loops · Проект'),button('×','Закрыть меню',()=>setMenu(false)));menu.append(menuTitle);
  const content=el('div','mobile-home-content');menu.append(content);
  content.addEventListener('click',e=>{if(e.target.closest('button'))setMenu(false);});
  const projectSlot=el('div','mobile-project');
  const menuButton=button('','Проект и настройки',()=>setMenu(!menuOpen));menuButton.append(icon('menu'));
  const contextToggle=button('','Выбрать паттерн и канал',()=>setContext(!contextOpen));contextToggle.className='mobile-context-toggle';const contextText=el('span','','Meat Loops');contextToggle.append(contextText,icon('chevron'));contextToggle.setAttribute('aria-controls','mobileContext');contextToggle.setAttribute('aria-expanded','false');
  const recordButton=button('','Записать голос',()=>{setMenu(false);document.getElementById('voiceBtn').click();});recordButton.append(icon('record'));
  const modeButton=button('PAT','Режим PAT / SONG',()=>{const song=document.getElementById('songMode').classList.contains('active');document.getElementById(song?'patternMode':'songMode').click();update();});
  const loop=document.getElementById('loopPlayback');
  const loopButton=button('','Повторять воспроизведение',()=>loop.click());loopButton.append(icon('loop'));
  loopButton.className='mobile-loop';
  const syncLoop=()=>loopButton.setAttribute('aria-pressed',String(loop.checked));
  loop.addEventListener('change',syncLoop);
  head.append(menuButton,contextToggle,loopButton,modeButton,recordButton);
  const channel=el('select','mobile-channel');channel.id='mobileChannelSelect';channel.setAttribute('aria-label','Канал Piano roll');channel.onchange=()=>{setContext(false);onCommand('channel',Number(channel.value));};
  const patternSlot=el('div','mobile-pattern');context.id='mobileContext';
  const patternLabel=el('label','mobile-context-field','Паттерн');patternLabel.htmlFor='patternSelect';patternLabel.append(patternSlot);
  const channelLabel=el('label','mobile-context-field','Канал');channelLabel.htmlFor=channel.id;channelLabel.append(channel);
  context.append(projectSlot,patternLabel,channelLabel);patternSlot.addEventListener('change',()=>setContext(false));
  const names={playlist:'Playlist',piano:'Ноты',rack:'Rack',mixer:'Микшер',browser:'Звуки',perform:'Играть'};
  for(const name of MOBILE_PANELS){const b=button('',names[name],()=>show(name));b.dataset.panel=name;b.append(icon(name),el('small','',name==='playlist'?'PlaylistTab':names[name]));nav.append(b);}
  document.body.prepend(head);main.before(context);document.body.append(nav,menu);
  // Reparent existing controls so event handlers, accessibility and state stay shared.
  const moves=[],decorations=[];
  const move=(node,dest)=>{const marker=document.createComment('desktop-control');node.before(marker);moves.push({node,marker,dest});};
  const languages=document.querySelector('.language-picker');
  if(languages)move(languages,head);
  const decorate=(node,name)=>{decorations.push({node,name,title:node.getAttribute('title'),label:node.getAttribute('aria-label'),children:[...node.childNodes]});};
  move(document.querySelector('.project-title'),projectSlot);
  move(document.querySelector('.pattern-picker'),patternSlot);
  for(const node of [document.querySelector('.topbar nav'),document.querySelector('.engine-bar'),document.querySelector('.topbar-tools'),document.querySelector('.transport .undo'),document.getElementById('reportBtn'),document.querySelector('.mode-switch')])move(node,content);
  const layout=el('select','layout-choice');layout.setAttribute('aria-label','Компоновка интерфейса');
  for(const [value,title] of [['auto','Автоматически'],['mobile','Телефон / планшет'],['desktop','Компьютер']]){const o=el('option','',title);o.value=value;layout.append(o);}layout.value=preference;
  const layoutLabel=el('label','layout-label','Интерфейс ');layoutLabel.append(layout);content.append(layoutLabel);
  // Desktop also has a way back to automatic/mobile mode.
  const desktopChoice=layoutLabel.cloneNode(true);const desktopSelect=desktopChoice.querySelector('select');desktopSelect.value=preference;document.getElementById('helpDialog').querySelector('.window-body').append(desktopChoice);
  const choose=value=>{preference=mobilePreference(value);layout.value=desktopSelect.value=preference;try{localStorage.setItem('vital-layout',preference);}catch{}resize();};
  layout.onchange=()=>choose(layout.value);desktopSelect.onchange=()=>choose(desktopSelect.value);
  content.append(el('p','mobile-help','Тап — выбрать или добавить. Два пальца или «Рука» — прокрутка без изменения нот. «Длина» — изменение длительности. Копия и удаление — в панели редактора. Экран «Играть» — пианино, пэды и запись нот.'));
  const bars=[];
  for(const name of ['playlist','piano']){
    const bar=el('div','mobile-edit-tools');bar.hidden=true;bar.setAttribute('aria-label',name==='piano'?'Действия с нотой':'Действия с клипом');
    for(const [id,title] of [['edit','Добавить / переместить'],['pan','Рука: прокрутка'],['resize','Изменить длину']]){const b=button('',title,()=>{closeActions();setTool(id);});b.dataset.tool=id;b.append(icon(id));bar.append(b);}
    const undo=button('','Отменить изменение',()=>document.getElementById('undoBtn').click());undo.append(icon('undo'));bar.append(undo);
    const redo=button('','Повторить изменение',()=>document.getElementById('redoBtn').click());redo.append(icon('redo'));redo.className='quick-redo';bar.append(redo);
    if(name==='playlist'){
      const add=button('','Вставить текущий паттерн на новую дорожку',()=>onCommand('addClip'));
      add.className='quick-clip';add.append(icon('plus'));bar.append(add);
    }
    const actions=el('div','mobile-more-actions');actions.hidden=true;actions.id='mobile-actions-'+name;
    const heading=el('div','mobile-action-heading');heading.append(el('strong','',name==='piano'?'Ноты и инструмент':'Клипы и дорожки'),button('×','Закрыть действия',()=>closeActions()));actions.append(heading);
    const commands=el('div','mobile-action-grid');actions.append(commands);
    const command=(text,label,fn)=>button(text,label,()=>{closeActions(true);fn();});
    let openClip;
    const copy=command('Копия','Дублировать выбранное',()=>onCommand('copy',name)),del=command('Удалить','Удалить выбранное',()=>onCommand('delete',name));commands.append(copy,del);
    const redoAction=command('↷ Повторить','Повторить изменение',()=>document.getElementById('redoBtn').click());
    commands.append(redoAction);
    if(name==='playlist'){
      openClip=command('Открыть клип','Открыть выбранный клип',()=>onCommand('openClip',name));
      commands.append(command('＋ Паттерн','Добавить паттерн в Playlist',()=>onCommand('addClip')),openClip);
      move(document.getElementById('playlistSnap').parentElement,commands);
    }
    else {
      commands.append(command('Найти ноты','Показать ноты канала',()=>onCommand('center')),command('Инструмент','Настройки инструмента',()=>onCommand('instrument')));
      const extra=el('div','mobile-note-settings');actions.append(extra);
      for(const node of [...panels.get('piano').querySelectorAll('.panel-title>label,.panel-title>button:not([id]):not(.detach-panel),.panel-title>select')])move(node,extra);
      for(const [id,svg] of [['zoomOut','minus'],['zoomIn','plus']]){const node=document.getElementById(id);move(node,bar);decorate(node,svg);}
    }
    const more=button('','Действия редактора',()=>{const open=actions.hidden;closeActions();actions.hidden=!open;more.setAttribute('aria-expanded',String(open));});more.append(icon('more'));more.setAttribute('aria-controls',actions.id);more.setAttribute('aria-expanded','false');bar.append(more);
    panels.get(name).querySelector('.panel-title').after(bar,actions);bars.push({name,bar,copy,del,openClip,undo,redo,redoAction,more,actions});
  }
  // Collapse library chrome on short screens. The same file inputs and upload
  // handlers are used; mobile bypasses the desktop pack-settings window.
  const library=panels.get('browser'),libraryTools=el('div','mobile-library-tools'),filters=el('div','mobile-library-filters');filters.hidden=true;
  const filterButton=button('','Наборы и импорт папки',()=>{filters.hidden=!filters.hidden;filterButton.setAttribute('aria-expanded',String(!filters.hidden));});filterButton.append(icon('filter'));filterButton.setAttribute('aria-expanded','false');
  move(library.querySelector('.browser-tabs'),libraryTools);move(library.querySelector('.search'),libraryTools);
  const importButton=document.getElementById('importPack'),refreshButton=document.getElementById('refreshLibrary');
  move(importButton,libraryTools);move(refreshButton,libraryTools);decorate(importButton,'upload');decorate(refreshButton,'refresh');libraryTools.append(filterButton);
  move(document.getElementById('packSelect').parentElement,filters);move(document.getElementById('addSampleBtn'),filters);
  const folderButton=button('Импорт папки','Выбрать папку со звуками',()=>{filters.hidden=true;document.getElementById('packFolder').click();});filters.append(folderButton);
  library.querySelector('.panel-title').after(libraryTools,filters);
  const updateLibrary=()=>{if(!active)return;const kind=library.querySelector('[data-kind].active')?.dataset.kind||'sample';library.dataset.mobileLibraryKind=kind;filterButton.disabled=kind!=='sample';importButton.title=kind==='sample'?'Импорт аудио / ZIP':'FLP / FLM / ALS / FSC / Meat Loops / MIDI / DAWproject';importButton.setAttribute('aria-label',importButton.title);};
  new MutationObserver(updateLibrary).observe(library.querySelector('.browser-tabs'),{subtree:true,attributes:true,attributeFilter:['class']});
  importButton.addEventListener('click',e=>{if(!active)return;e.preventDefault();e.stopImmediatePropagation();filters.hidden=true;document.getElementById(library.dataset.mobileLibraryKind==='sample'?'packFiles':'projectFile').click();},{capture:true});
  function closeActions(returnFocus=false){for(const {actions,more} of bars){if(returnFocus&&!actions.hidden)more.focus({preventScroll:true});actions.hidden=true;more.setAttribute('aria-expanded','false');}}
  function setTool(value){tool=value;html.dataset.touchTool=tool;for(const {bar} of bars)for(const b of bar.querySelectorAll('[data-tool]')){b.classList.toggle('active',b.dataset.tool===tool);b.setAttribute('aria-pressed',String(b.dataset.tool===tool));}}
  function setContext(open){contextOpen=active&&open;context.hidden=!contextOpen;contextToggle.setAttribute('aria-expanded',String(contextOpen));if(open){closeActions();setMenu(false);}}
  function setMenu(open){menuOpen=active&&open;menu.hidden=!menuOpen;head.firstChild.setAttribute('aria-expanded',String(menuOpen));if(open){context.hidden=true;contextOpen=false;contextToggle.setAttribute('aria-expanded','false');}}
  function show(name){if(!MOBILE_PANELS.includes(name))return;panel=name;closeActions();setMenu(false);setContext(false);filters.hidden=true;for(const [key,p] of panels){p.classList.toggle('mobile-current',key===name);}for(const b of nav.children){b.classList.toggle('active',b.dataset.panel===name);b.setAttribute('aria-current',b.dataset.panel===name?'page':'false');}onPanel(active?name:null);if(active){onLayout(true);requestAnimationFrame(()=>onLayout(false));}}
  function resize(){
    const next=mobileLayout({width:innerWidth,height:innerHeight,coarse:matchMedia('(pointer:coarse)').matches,preference});
    html.style.setProperty('--app-height',(window.visualViewport?.height||innerHeight)+'px');
    if(next!==active){
      active=next;html.dataset.layout=active?'mobile':'desktop';
      if(active){for(const w of [...windows.items.values()])if(w.kind==='workspace')windows.close(w.id);for(const m of moves)m.dest.append(m.node);for(const d of decorations)d.node.replaceChildren(icon(d.name));updateLibrary();}
      else{setMenu(false);for(const m of moves)m.marker.after(m.node);for(const d of decorations){d.node.replaceChildren(...d.children);if(d.title===null)d.node.removeAttribute('title');else d.node.title=d.title;if(d.label===null)d.node.removeAttribute('aria-label');else d.node.setAttribute('aria-label',d.label);}}
      head.hidden=nav.hidden=!active;setContext(false);for(const {bar} of bars)bar.hidden=!active;
      if(!active)onPanel(null);
      onLayout(true);requestAnimationFrame(()=>onLayout(true));
    }
    if(active)show(panel);
  }
  function update(project){
    syncLoop();
    if(project){const value=String(project.selectedChannel),signature=project.channels.map(c=>c.id+'\0'+c.name).join('\n');
      if(channel.dataset.signature!==signature){channel.replaceChildren(...project.channels.map(c=>{const o=el('option','',c.name);o.value=c.id;return o;}));channel.dataset.signature=signature;}channel.value=value;
    }
    modeButton.textContent=document.getElementById('songMode').classList.contains('active')?'SONG':'PAT';
    const name=panel==='piano'?channel.selectedOptions[0]?.textContent:panel==='browser'||panel==='mixer'?null:document.getElementById('patternSelect').selectedOptions[0]?.textContent||document.getElementById('projectName').textContent;
    contextText.translate=!name;
    contextText.textContent=name||(panel==='browser'?'Библиотека':panel==='mixer'?'Микшер':'Ноты');
    for(const {name,copy,del,openClip,undo,redo,redoAction} of bars){
      copy.disabled=del.disabled=!getSelection(name);
      if(openClip)openClip.disabled=copy.disabled;
      undo.disabled=document.getElementById('undoBtn').disabled;
      redo.disabled=redoAction.disabled=document.getElementById('redoBtn').disabled;
    }
  }
  // Capture before the editor: panning never creates a note, a clip or history.
  for(const [canvas,scroller] of [[document.getElementById('pianoCanvas'),document.getElementById('pianoScroll')],[document.getElementById('playlistCanvas'),document.querySelector('.playlist-scroll')]]){
    let pan=null;
    const fingers=new TwoFingerPan();
    canvas.addEventListener('pointerdown',e=>{
      if(!active||e.pointerType!=='touch')return;
      const began=fingers.down(e.pointerId,{x:e.clientX,y:e.clientY},{left:scroller.scrollLeft,top:scroller.scrollTop});
      if(began){pan=null;onCancelEdit();}
      if(fingers.locked){e.preventDefault();e.stopImmediatePropagation();canvas.setPointerCapture(e.pointerId);}
    },{capture:true});
    canvas.addEventListener('pointermove',e=>{
      if(e.pointerType!=='touch')return;
      const p=fingers.move(e.pointerId,{x:e.clientX,y:e.clientY});
      if(!fingers.locked)return;e.preventDefault();e.stopImmediatePropagation();if(p)scroller.scrollTo(p.left,p.top);
    },{capture:true});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{
      if(e.pointerType!=='touch')return;const locked=fingers.locked;fingers.up(e.pointerId);
      if(locked){e.preventDefault();e.stopImmediatePropagation();}
    },{capture:true});
    window.addEventListener('blur',()=>{fingers.reset();pan=null;onCancelEdit();});
    canvas.addEventListener('pointerdown',e=>{if(!active||tool!=='pan'||e.button!==0)return;e.preventDefault();e.stopImmediatePropagation();if(e.isPrimary===false)return;pan={pointer:e.pointerId,x:e.clientX,y:e.clientY,left:scroller.scrollLeft,top:scroller.scrollTop};canvas.setPointerCapture(e.pointerId);},{capture:true});
    canvas.addEventListener('pointermove',e=>{if(!pan||pan.pointer!==e.pointerId)return;e.preventDefault();e.stopImmediatePropagation();const p=panPosition(pan,{x:e.clientX,y:e.clientY});scroller.scrollTo(p.left,p.top);},{capture:true});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{if(!pan||pan.pointer!==e.pointerId)return;e.stopImmediatePropagation();pan=null;},{capture:true});
  }
  window.addEventListener('resize',resize);matchMedia('(pointer:coarse)').addEventListener('change',resize);window.visualViewport?.addEventListener('resize',()=>{html.style.setProperty('--app-height',window.visualViewport.height+'px');});
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.mobile-more-actions,.mobile-edit-tools'))closeActions();});
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.mobile-context,.mobile-context-toggle'))setContext(false);if(!e.target.closest('.mobile-library-tools,.mobile-library-filters'))filters.hidden=true;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeActions(true);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menuOpen){e.preventDefault();setMenu(false);}});
  setTool('edit');resize();show(panel);
  return {get active(){return active;},get panel(){return panel;},get tool(){return tool;},show,update,choose};
}
