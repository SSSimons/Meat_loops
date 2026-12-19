import {t} from './i18n.js';
import {EFFECT_CATALOG,catalogEffects} from './effect-catalog.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function renderEffectPicker(root,mixer,{selectedInsertId=0,selectInsert,add}){
 const target=node('label','Канал микшера'),select=node('select');select.setAttribute('aria-label','Канал для эффектов');
 for(const insert of mixer.inserts){const option=node('option',`${insert.id===0?'Master':insert.id+' · '+insert.name} · FX ${insert.effects?.length||0}`);option.value=insert.id;select.append(option);}select.value=selectedInsertId;
 select.onchange=()=>selectInsert(Number(select.value));target.className='fx-target';target.append(select);root.append(target);
 const details=node('details'),summary=node('summary','＋ Добавить эффект');details.className='fx-picker';details.append(summary);root.append(details);
 const search=node('input');search.type='search';search.placeholder='Найти эффект…';search.setAttribute('aria-label','Поиск эффектов');
 const category=node('select');category.setAttribute('aria-label','Категория эффектов');const all=node('option','Все категории');all.value='';category.append(all);
 for(const name of new Set(EFFECT_CATALOG.map(e=>e.category))){const option=node('option',name);option.value=name;category.append(option);}
 const tools=node('div');tools.className='fx-picker-tools';tools.append(search,category);details.append(tools);
 const list=node('div');list.className='fx-catalog';details.append(list);
 const fill=()=>{list.replaceChildren();for(const item of catalogEffects(search.value,category.value,t)){
  const button=node('button'),name=node('strong',item.name),description=node('small',item.description);button.type='button';button.append(name,description);button.onclick=()=>add(item.id);list.append(button);
 }if(!list.children.length)list.append(node('p','Ничего не найдено.'));};search.oninput=fill;category.onchange=fill;fill();
 details.ontoggle=()=>{if(details.open)search.focus();};
}
