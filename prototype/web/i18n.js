// UI strings only. Never change document values, project data, or audio settings.
export const languages = Object.freeze({
  en:'English', ru:'Русский', tr:'Türkçe', es:'Español', fr:'Français',
  de:'Deutsch', it:'Italiano', zh:'简体中文', 'zh-TW':'繁體中文', ja:'日本語',
  ko:'한국어', pt:'Português', vi:'Tiếng Việt', th:'ไทย'
});
const valid = lang => Object.hasOwn(languages,lang);
export function browserLanguage(tags) {
  for (const tag of tags) {
    const parts=tag.toLowerCase().split('-'), code=parts[0];
    if (code==='zh' && (parts.includes('hant') || (!parts.includes('hans') && parts.some(p=>['tw','hk','mo'].includes(p))))) return 'zh-TW';
    if (valid(code)) return code;
  }
  return 'en';
}

let catalog=new Map(), patterns=[];
const original=new WeakMap();
const attributes=['title','aria-label','placeholder','aria-description'];
const skip='script,style,svg,[translate=no],textarea,[contenteditable=true],#projectName,#patternSelect,#mobileChannelSelect,#pianoChannel,#instrumentBadge,#packSelect option:not([value=""]),.library-item,.mix-title,.bank-item span,#voiceDevice,.fx-target select,.fx-catalog strong';
const dynamicPrefixes=['Инструмент ·','Инструмент:','Громкость','Панорама','Эффекты','Переместить окно:','Изменить размер:','Восстановить окно:','Развернуть:','Отдельное окно:','Канал микшера','Назначить сэмпл:','Показать ноты:','Показать шаги:','Включить / выключить','Сэмпл не прочитан:','Ошибка:','WAV сохранён:','Закрыть','Свернуть','Развернуть','Восстановить размер','Вернуть в рабочую область'];
export function setCatalog(strings) {
  catalog=new Map(Object.entries(strings));
  patterns=[];
  for(const [key,value] of catalog){
    if(!key.includes('{}'))continue;
    const tokens=key.split('{}');
    // Match literal delimiters, with no arbitrary regexes over project text.
    if(tokens.slice(1,-1).some(s=>!s))continue;
    patterns.push({tokens,value});
  }
}
function interpolate(s,{tokens,value}){
  if(!s.startsWith(tokens[0])||!s.endsWith(tokens.at(-1)))return;
  let start=tokens[0].length;
  const args=[];
  for(let i=1;i<tokens.length;i++){
    const end=i===tokens.length-1?s.length-tokens[i].length:s.indexOf(tokens[i],start);
    if(end<=start)return;
    args.push(s.slice(start,end));
    start=end+tokens[i].length;
  }
  return value.replace(/\{\}/g,()=>args.shift());
}
function phrase(s,depth){
  if(catalog.has(s))return catalog.get(s);
  if(!s||depth>3||s.length>2048||!/[A-Za-zА-Яа-яё]/.test(s))return s;
  if(/^AUDIO [A-Z]+$/.test(s))return catalog.get('Audio '+s.slice(6).toLowerCase())||s;
  if(/^BAR \d+$/.test(s))return t('Bar')+' '+s.slice(4);
  if(/^\d+ (звуков|проектов|партитур|нот)$/.test(s))return s.replace(/ (.+)$/,(_,k)=>' '+t(k));
  if(/[а-яё]/i.test(s)||s.startsWith('Color ')||s.endsWith(' PPQ')){
    for(const pattern of patterns){
      const translated=interpolate(s,pattern);
      if(translated)return translated;
    }
    for(const action of ['Закрыть','Свернуть','Развернуть','Вернуть в рабочую область','Восстановить размер']){
      if(s.startsWith(action+': '))return t(action)+': '+phrase(s.slice(action.length+2),depth+1);
    }
    for(const prefix of dynamicPrefixes){
      if(s.startsWith(prefix+' ')){
        const suffix=s.slice(prefix.length+1);
        return (catalog.get(prefix)||prefix)+' '+(prefix.endsWith(':')?phrase(suffix,depth+1):suffix);
      }
    }
  }
  if(s.includes(' · ')||s.includes('\n'))return s.split(/( · |\n)/).map((part,i)=>i%2?part:phrase(part,depth+1)).join('');
  return s;
}
export function t(source){
  const key=source.trim();
  return key?source.replace(key,()=>phrase(key,0)):source;
}

// Retain the source of each mounted label so changing language never reloads
// an unsaved project. Weak keys let removed rows and dialogs be collected.
function update(node,attr=''){
  const current=attr?node.getAttribute(attr):node.data;
  if(!current)return;
  const record=original.get(node), old=record?.[attr];
  const source=old?.output===current?old.source:current;
  const output=t(source);
  if(output===current&&!old)return;
  const state=record||{};
  state[attr]={source,output};
  if(!record)original.set(node,state);
  if(current!==output){
    if(attr)node.setAttribute(attr,output);
    else node.data=output;
  }
}
function visit(node){
  if(node.nodeType===3){
    if(!node.parentElement?.matches('.channel-name'))update(node);
    return;
  }
  if(node.nodeType!==1||node.matches(skip))return;
  for(const attr of attributes)if(node.hasAttribute(attr))update(node,attr);
  for(const child of node.childNodes)visit(child);
}
function observe(records){
  for(const r of records){
    if(!r.target.isConnected)continue;
    if(['position','engineStats','voiceTime','velocityValue','masterDb'].includes(r.target.id))continue;
    if(r.type==='childList' && !r.addedNodes.length)continue;
    if(r.target.closest(skip))continue;
    if(r.type==='attributes')update(r.target,r.attributeName);
    else for(const child of r.addedNodes)visit(child);
  }
}
export async function initLanguages(){
  const root=document.documentElement;
  const auto=valid(root.dataset.browserLanguage)?root.dataset.browserLanguage:browserLanguage(navigator.languages||[navigator.language]);
  let preference=root.dataset.preference||'';
  try{preference=localStorage.getItem('ml_language')??preference;}catch{}
  if(!valid(preference))preference='';
  const control=document.createElement('label');
  control.className='language-picker';control.translate=false;
  const badge=document.createElement('span');
  badge.setAttribute('aria-hidden','true');
  const select=document.createElement('select');select.id='languageSelect';
  select.append(new Option('Auto',''));
  for(const [code,label] of Object.entries(languages)){
    const opt=new Option(label,code); opt.lang=code;select.append(opt);
  }
  control.append(badge,select);
  (document.querySelector('.compact-topbar')||document.body).append(control);
  let request=0;
  async function apply(choice,persist){
    const lang=choice||auto, ticket=++request;
    const strings=(await import('./lang-'+lang.toLowerCase()+'.js')).default;
    if(ticket!==request)return;
    preference=choice;
    if(persist){
      try{localStorage.setItem('ml_language',choice);}catch{}
      try{document.cookie='ml_language='+choice+'; Path=/; SameSite=Lax; Max-Age='+(choice?31536000:0)+(location.protocol==='https:'?'; Secure':'');}catch{}
    }
    setCatalog(strings);
    root.lang=lang;
    select.value=choice;
    select.options[0].text=t('Авто')+' · '+languages[auto];
    select.setAttribute('aria-label',t('Язык'));
    control.title=t('Язык')+' · '+languages[lang];
    badge.textContent=lang==='zh-TW'?'繁':lang==='zh'?'简':lang.toUpperCase();
    visit(document.body);
    if(document.body.hasAttribute('data-vital-entry'))document.title=t('Meat Loops · доступ');
    document.dispatchEvent(new Event('ml-language'));
  }
  select.onchange=()=>apply(select.value,true).catch(error=>{
    select.value=preference;
    const status=document.querySelector('#toast,#entryStatus');
    if(status){status.textContent=error.message;status.classList.add('visible','error');}
  });
  await apply(preference,false);
  new MutationObserver(observe).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:attributes});
}
