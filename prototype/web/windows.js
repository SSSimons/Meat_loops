const limit=(n,a,b)=>Math.min(b,Math.max(a,n));
export function fitWindow(rect,viewport){
  const top=48,bottom=30,pad=6,maxWidth=Math.max(200,viewport.width-pad*2),maxHeight=Math.max(100,viewport.height-top-bottom);
  const number=(v,d)=>Number.isFinite(v)?v:d;
  const width=limit(number(rect.width,440),Math.min(300,maxWidth),maxWidth),height=limit(number(rect.height,420),Math.min(170,maxHeight),maxHeight);
  return {x:limit(number(rect.x,30),pad,Math.max(pad,viewport.width-width-pad)),y:limit(number(rect.y,100),top,Math.max(top,viewport.height-height-bottom)),width,height};
}

const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls||'';if(text!==undefined)e.textContent=text;return e;};
export class WindowManager{
  constructor({onLayout=()=>{}}={}){
    this.items=new Map();this.z=100;this.active=null;this.onLayout=onLayout;this.storageKey='vital-window-layout-v1';
    try{this.saved=JSON.parse(localStorage.getItem(this.storageKey)||'{}');if(!this.saved||typeof this.saved!=='object'||Array.isArray(this.saved))this.saved={};}catch{this.saved={};}
    this.tray=el('div','window-tray');this.tray.setAttribute('aria-label','Свёрнутые окна');document.body.append(this.tray);
    window.addEventListener('resize',()=>{cancelAnimationFrame(this.resizeFrame);this.resizeFrame=requestAnimationFrame(()=>{if(document.documentElement.dataset.layout==='mobile'){this.onLayout();return;}for(const w of this.items.values())if(w.open&&!w.minimized){if(w.maximized)this.paint(w,this.maxRect());else this.paint(w,fitWindow(w.rect,this.viewport()));}this.onLayout();});});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented&&this.active?.open&&!this.active.minimized){e.preventDefault();this.close(this.active.id);}});
  }
  viewport(){return {width:window.innerWidth,height:window.innerHeight};}
  maxRect(){return fitWindow({x:6,y:48,width:innerWidth-12,height:innerHeight-78},this.viewport());}
  create({id,title,content,width=440,height=480,kind='tool',onClose=null,onDock=null}){
    if(this.items.has(id))return this.items.get(id);
    const frame=el('section','floating-window hidden');frame.id=id;frame.setAttribute('role','dialog');frame.setAttribute('aria-modal','false');frame.setAttribute('aria-label',title);
    const header=el('header','window-titlebar');header.tabIndex=0;header.setAttribute('aria-label','Переместить окно: '+title);header.title='Перетащите заголовок · стрелки — перемещение · Alt+стрелки — размер · двойной щелчок — развернуть';
    const caption=el('strong','window-caption',title),buttons=el('div','window-actions');header.append(caption,buttons);
    const body=el('div','window-body');if(content)body.append(content);
    const grip=el('button','window-resize');grip.type='button';grip.title='Потяните для изменения размера';grip.setAttribute('aria-label','Изменить размер: '+title);
    frame.append(header,body,grip);document.body.append(frame);
    const offset=(this.items.size%7)*27;
    const rect=fitWindow(this.saved[id]||{x:Math.min(innerWidth-width-20,240+offset),y:122+offset,width,height},this.viewport());
    const w={id,title,frame,header,caption,body,grip,rect,normalRect:rect,open:false,minimized:false,maximized:false,kind,onClose,onDock};this.items.set(id,w);
    const action=(text,name,fn)=>{const b=el('button','',text);b.type='button';b.dataset.actionLabel=name;b.title=name;b.setAttribute('aria-label',name+': '+title);b.onclick=e=>{e.stopPropagation();fn();};buttons.append(b);return b;};
    if(onDock)action('↙','Вернуть в рабочую область',()=>this.close(id));
    action('−','Свернуть',()=>this.minimize(id));w.maxButton=action('□','Развернуть',()=>this.maximize(id));action('×','Закрыть',()=>this.close(id));
    frame.addEventListener('pointerdown',()=>this.front(w),{capture:true});frame.addEventListener('focusin',()=>this.front(w));
    header.addEventListener('dblclick',e=>{if(!e.target.closest('button'))this.maximize(id);});
    this.pointer(w,header,'move');this.pointer(w,grip,'resize');
    header.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||e.target!==header)return;
      e.preventDefault();e.stopPropagation();if(w.maximized)return;
      const step=e.shiftKey?1:12,dx=(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),dy=(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0);
      this.paint(w,fitWindow(e.altKey?{...w.rect,width:w.rect.width+dx,height:w.rect.height+dy}:{...w.rect,x:w.rect.x+dx,y:w.rect.y+dy},this.viewport()));this.save(w);this.onLayout();
    });
    this.paint(w,rect);return w;
  }
  adopt(element,{title,width,height,kind='tool'}={}){
    const id=element.id,oldHeader=element.querySelector('.panel-title,.dialog-header');
    const oldClose=oldHeader?.querySelector('button.mini');const closeId=oldClose?.id;oldHeader?.remove();
    const content=document.createDocumentFragment();while(element.firstChild)content.append(element.firstChild);element.remove();
    const w=this.create({id,title,width,height,kind,content});
    if(closeId)w.header.querySelector('.window-actions button:last-child').id=closeId;
    w.frame.classList.add('window-'+id);for(const form of w.body.querySelectorAll('form'))form.addEventListener('submit',e=>{e.preventDefault();form.querySelector('button.primary')?.click();});
    return w;
  }
  pointer(w,handle,type){
    let state=null;
    handle.addEventListener('pointerdown',e=>{
      if(document.documentElement.dataset.layout==='mobile'||e.button!==0||w.maximized||type==='move'&&e.target.closest('button,input,select'))return;
      e.preventDefault();this.front(w);state={x:e.clientX,y:e.clientY,rect:{...w.rect},pointer:e.pointerId};
      try{handle.setPointerCapture(e.pointerId);}catch{}handle.focus({preventScroll:true});document.body.classList.add('window-dragging');
    });
    handle.addEventListener('pointermove',e=>{if(!state||e.pointerId!==state.pointer)return;const dx=e.clientX-state.x,dy=e.clientY-state.y,r=state.rect;
      this.paint(w,fitWindow(type==='move'?{...r,x:r.x+dx,y:r.y+dy}:{...r,width:r.width+dx,height:r.height+dy},this.viewport()));if(type==='resize')this.onLayout();
    });
    const finish=()=>{if(!state)return;state=null;document.body.classList.remove('window-dragging');this.save(w);this.onLayout();};
    handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);handle.addEventListener('lostpointercapture',finish);
    handle.addEventListener('keydown',e=>{if(type!=='resize'||!e.key.startsWith('Arrow'))return;e.preventDefault();e.stopPropagation();if(w.maximized)return;const step=e.shiftKey?1:12;this.paint(w,fitWindow({...w.rect,width:w.rect.width+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),height:w.rect.height+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)},this.viewport()));this.save(w);this.onLayout();});
  }
  paint(w,rect){w.rect={...rect};Object.assign(w.frame.style,{left:rect.x+'px',top:rect.y+'px',width:rect.width+'px',height:rect.height+'px'});}
  save(w){if(w.maximized)return;this.saved[w.id]=w.rect;try{localStorage.setItem(this.storageKey,JSON.stringify(this.saved));}catch{}}
  front(w){if(this.active===w)return;this.active?.frame.classList.remove('window-active');this.active=w;w.frame.classList.add('window-active');w.frame.style.zIndex=String(++this.z);}
  show(id){const w=this.items.get(id);if(!w)return;w.returnFocus=document.activeElement;w.open=true;w.minimized=false;w.frame.classList.remove('hidden');if(document.documentElement.dataset.layout!=='mobile')this.paint(w,w.maximized?this.maxRect():fitWindow(w.rect,this.viewport()));this.front(w);this.updateTray();this.onLayout();return w;}
  close(id){const w=this.items.get(id);if(!w)return;w.open=false;w.minimized=false;w.frame.classList.add('hidden');w.onClose?.();if(w.onDock){w.onDock();this.destroy(id);}
    if(this.active===w){this.active=null;const last=[...this.items.values()].filter(i=>i.open&&!i.minimized).sort((a,b)=>Number(a.frame.style.zIndex)-Number(b.frame.style.zIndex)).at(-1);if(last)this.front(last);}
    this.updateTray();if(w.returnFocus?.isConnected&&!w.returnFocus.closest('.hidden'))w.returnFocus.focus({preventScroll:true});this.onLayout();
  }
  destroy(id){const w=this.items.get(id);if(!w)return;w.frame.remove();this.items.delete(id);if(this.active===w)this.active=null;this.updateTray();}
  minimize(id){const w=this.items.get(id);if(!w)return;w.minimized=true;w.frame.classList.add('hidden');if(this.active===w)this.active=null;this.updateTray();}
  maximize(id){const w=this.items.get(id);if(!w)return;if(!w.maximized){w.normalRect={...w.rect};w.maximized=true;this.paint(w,this.maxRect());}else{w.maximized=false;this.paint(w,fitWindow(w.normalRect,this.viewport()));this.save(w);}w.maxButton.textContent=w.maximized?'❐':'□';w.maxButton.title=w.maxButton.dataset.actionLabel=w.maximized?'Восстановить размер':'Развернуть';w.maxButton.setAttribute('aria-label',w.maxButton.title+': '+w.title);this.front(w);this.onLayout();}
  updateTitle(w,title){w.title=title;w.caption.textContent=title;w.frame.setAttribute('aria-label',title);w.header.setAttribute('aria-label','Переместить окно: '+title);for(const b of w.header.querySelectorAll('.window-actions button'))b.setAttribute('aria-label',b.dataset.actionLabel+': '+title);w.grip.setAttribute('aria-label','Изменить размер: '+title);this.updateTray();}
  updateTray(){this.tray.replaceChildren();for(const w of this.items.values())if(w.open&&w.minimized){const b=el('button','',w.title);b.type='button';b.setAttribute('aria-label','Восстановить окно: '+w.title);b.onclick=()=>this.show(w.id);this.tray.append(b);}}
  tile(){const visible=[...this.items.values()].filter(w=>w.open&&!w.minimized);if(!visible.length)return;const cols=Math.min(3,Math.ceil(Math.sqrt(visible.length))),rows=Math.ceil(visible.length/cols),width=(innerWidth-18)/cols,height=(innerHeight-180)/rows;
    visible.forEach((w,i)=>{w.maximized=false;w.maxButton.textContent='□';w.maxButton.setAttribute('aria-label','Развернуть: '+w.title);this.paint(w,fitWindow({x:6+(i%cols)*(width+3),y:146+Math.floor(i/cols)*(height+3),width,height},this.viewport()));this.save(w);});this.onLayout();
  }
  reset(){this.saved={};try{localStorage.removeItem(this.storageKey);}catch{}let i=0;for(const w of this.items.values()){w.maximized=false;w.maxButton.textContent='□';w.maxButton.setAttribute('aria-label','Развернуть: '+w.title);this.paint(w,fitWindow({x:30+(i%5)*35,y:105+(i%5)*30,width:460,height:460},this.viewport()));i++;}this.onLayout();}
  detach(panel,{id,title,width=700,height=450}={}){
    if(this.items.has(id)){this.show(id);return;}
    const placeholder=el('div',panel.className+' dock-placeholder'),restore=el('button','','Показать окно «'+title+'»');restore.onclick=()=>this.show(id);placeholder.append(el('span','','Открыто отдельным окном'),restore);panel.replaceWith(placeholder);
    const w=this.create({id,title,width,height,content:panel,kind:'workspace',onDock:()=>placeholder.replaceWith(panel)});w.body.classList.add('window-workspace-body');this.show(id);
  }
}
