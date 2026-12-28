import {targetKey} from './automation.js';
import {NIGHT_FX_TYPES,nightFxParameters} from './night-fx-model.js';
import {compilePatcherControls} from './patcher-control-graph.js';
import {DELAY2_FIELDS} from './classic-fx-controls.js';
import {BANK_LEVELS} from './delay-bank-dsp.js';
import {XY_TYPES,XY_CONTROLS} from './effector-dsp.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function automationChoices(project){
  const rows=[];
  for(const c of project.channels.filter(c=>c.instrument?.engine==='flex'))rows.push({target:{scope:'channel',id:c.id,parameter:'flexCutoff'},label:`Channel ${c.id} · ${c.name} · FLEX Cutoff`});
  for(const c of project.channels.filter(c=>![3,5].includes(c.sourceType)))for(const parameter of ['volume','pan','highpass','timbre'])rows.push({target:{scope:'channel',id:c.id,parameter},label:`Channel ${c.id} · ${c.name} · ${parameter}`});
  for(const i of project.mixer?.inserts||[]){
    for(const parameter of ['volume','pan'])rows.push({target:{scope:'insert',id:i.id,parameter},label:`Insert ${i.id} · ${i.name} · ${parameter}`});
    for(const r of i.routes||[])rows.push({target:{scope:'send',id:i.id,to:r.to,parameter:'amount'},label:`Send ${i.id} → ${r.to}`});
    for(const [n,e] of (i.effects||[]).entries())if(e.type!=='unsupported'){
      const slot=e.slot??n;
      if(XY_TYPES.includes(e.type))for(const parameter of Object.keys(XY_CONTROLS)){
        rows.push({target:{scope:'effect',id:i.id,slot,parameter},
          label:`Insert ${i.id} · Slot ${slot+1} · Effector ${e.type.slice(8)} · ${parameter.toUpperCase()}`});
      }
      for(const parameter of ['wet','enabled'])rows.push({target:{scope:'effect',id:i.id,slot,parameter},label:`Insert ${i.id} · Slot ${slot+1} · ${e.name||e.type} · ${parameter}`});
      if(NIGHT_FX_TYPES.has(e.type))for(const parameter of nightFxParameters(e.type))rows.push({target:{scope:'effect',id:i.id,slot,parameter},label:`Insert ${i.id} · Slot ${slot+1} · ${e.name||e.type} · ${parameter}`});
      for(const parameter of e.type==='delayBank'?BANK_LEVELS:e.type==='delay2'?DELAY2_FIELDS:e.type==='patcherGain'&&(e.sourcePlugin||e.name)==='Fruity Balance'?['volume']:[])rows.push({target:{scope:'effect',id:i.id,slot,parameter},label:`Insert ${i.id} · Slot ${slot+1} · ${e.name||e.type} · ${parameter}`});
      if(e.type==='parametricEQ')for(let band=0;band<(e.bands||[]).length;band++)for(const parameter of ['frequency','gainDb'])rows.push({target:{scope:'effect',id:i.id,slot,band,parameter},label:`Insert ${i.id} · EQ ${slot+1} · Band ${band+1} · ${parameter}`});
      if(e.type==='patcher')for(const macro of compilePatcherControls(e.graph).macros)rows.push({target:{scope:'effect',id:i.id,slot,parameter:macro.key},label:`Insert ${i.id} · Patcher ${slot+1} · ${macro.name}`});
    }
  }return rows;
}
export function renderAutomationEditor(root,project,{snapshot,changed,refresh,add}){
  root.replaceChildren();root.append(node('p','Automation clips играют в SONG; записанные Events — вместе с паттерном. Значения 0–1. Неизвестную цель можно назначить явно; исходный tag сохраняется.'));
  const create=node('button','＋ Дорожка автоматизации');create.onclick=add;root.append(create);
  const choices=automationChoices(project);
  for(const lane of project.automation||[]){
    const section=node('section'),enabled=node('input');enabled.type='checkbox';enabled.checked=lane.enabled!==false;enabled.setAttribute('aria-label','Автоматизация '+lane.name);
    if(lane.links?.some(l=>l.target?.approximate))section.append(node('small','Приближённая замена макроса FLEX → фильтр Meat Loops'));
    enabled.onchange=()=>{snapshot();lane.enabled=enabled.checked;changed();};section.append(enabled,node('strong',lane.name));
    const select=node('select');select.setAttribute('aria-label','Цель '+lane.name);const unknown=node('option','Не назначена / неизвестный FL-параметр');unknown.value='';select.append(unknown);
    const currentKey=targetKey(lane.links?.find(l=>l.supported&&l.target)?.target),selected=choices.find(c=>targetKey(c.target)===currentKey);
    if(selected){const option=node('option',selected.label);option.value=currentKey;select.append(option);}select.value=currentKey;
    let loaded=false;select.onfocus=()=>{if(loaded)return;loaded=true;const current=select.value;select.replaceChildren(unknown);
      for(const item of choices){const option=node('option',item.label);option.value=targetKey(item.target);select.append(option);}select.value=current;};
    select.onchange=()=>{snapshot();const picked=choices.find(c=>targetKey(c.target)===select.value);lane.links=lane.links?.map(l=>({...l,supported:false,target:null}))||[];
      if(picked)lane.links.push({target:picked.target,supported:true,manual:true});changed();refresh();};section.append(select);
    const details=node('details'),summary=node('summary',`${lane.points.length} точек · ${lane.approximateCurves?'приближённая FL-кривая':'кривая'}`);details.append(summary);
    const table=node('div');table.className='automation-points';
    let rendered=0;const more=node('button','Ещё точки');
    const appendPoints=()=>{for(const [index,p] of lane.points.slice(rendered,rendered+200).entries()){
      for(const [key,title,scale] of [['tick','Beat',project.ppq],['value','Value',1]]){
        const input=node('input');input.type='number';input.min=0;input.max=key==='tick'?100000:1;input.step=key==='tick'?.01:.001;input.value=p[key]/scale;input.setAttribute('aria-label',`${lane.name} ${title} ${rendered+index+1}`);
        input.onchange=()=>{const v=Number(input.value);if(!Number.isFinite(v))return;snapshot();p[key]=Math.max(0,Math.min(Number(input.max),v))*scale;lane.points.sort((a,b)=>a.tick-b.tick);changed();refresh();};table.append(input);
      }
      const remove=node('button','×');remove.setAttribute('aria-label','Удалить точку '+lane.name);remove.onclick=()=>{snapshot();lane.points=lane.points.filter(x=>x!==p);changed();refresh();};table.append(remove);
    }rendered=Math.min(lane.points.length,rendered+200);more.hidden=rendered>=lane.points.length;};
    details.ontoggle=()=>{if(details.open&&!rendered)appendPoints();};more.onclick=appendPoints;
    details.append(table,more);const point=node('button','＋ Точка');point.onclick=()=>{if(lane.points.length>=10000)return;snapshot();lane.points.push({tick:(lane.points.at(-1)?.tick||0)+project.ppq,value:lane.points.at(-1)?.value??1,curve:'linear',tension:0});changed();refresh();};details.append(point);section.append(details);root.append(section);
  }
  for(const p of project.patterns)for(const lane of p.automation||[]){
    const label=node('label'),enabled=node('input');enabled.type='checkbox';enabled.checked=lane.enabled!==false;enabled.setAttribute('aria-label',`Events ${p.name} ${lane.name}`);
    enabled.onchange=()=>{snapshot();lane.enabled=enabled.checked;changed();};label.append(enabled,node('span',` ${p.name} · ${lane.target?.scope==='tempo'?'BPM':lane.name} · ${lane.points.length} Events`));root.append(label);
  }
}
