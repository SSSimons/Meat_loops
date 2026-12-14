import {mixerRouting} from './mixer-routing.js';
import {normalizeDynamics} from './dynamics-dsp.js';
import {describeMixer} from './mixer.js';
import {renderInsertEQ} from './insert-eq.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function renderMixerRouting(root,mixer,insert,{snapshot,changed,liveChanged=changed,refresh,error,sampleRate=48000}){
  root.replaceChildren();root.append(node('p','Post-fader sends. Обратная связь исполняется с задержкой и защитой уровня; пустой список отключает выход.'));
  const pdc=node('input');pdc.type='checkbox';pdc.checked=mixer.pdc!==false;pdc.setAttribute('aria-label','Компенсация задержек PDC');
  pdc.onchange=()=>{snapshot();mixer.pdc=pdc.checked;changed();refresh();};const pdcLabel=node('label');pdcLabel.append(pdc,node('span',' Автоматическая компенсация задержек (PDC)'));root.append(pdcLabel);
  let layout;try{layout=describeMixer(mixer,sampleRate);const plan=layout.compensation;root.append(node('p',`Insert: DSP ${layout.latencies.get(insert.id)||0} samples · выравнивание входа ${plan.localDelay(insert.id)} samples. Общая задержка PDC: ${plan.latencySamples} samples (${(plan.latencySamples/sampleRate*1000).toFixed(2)} ms).`));}catch(ex){root.append(node('p',ex.message));}
  const eq=node('div');root.append(eq);renderInsertEQ(eq,insert,{snapshot,changed:liveChanged,refresh});
  for(const warning of mixerRouting(mixer.inserts).warnings)root.append(node('p',warning));
  const bypass=node('input');bypass.type='checkbox';bypass.checked=insert.effectsEnabled!==false;bypass.setAttribute('aria-label','Эффекты Insert '+insert.id);
  bypass.onchange=()=>{snapshot();insert.effectsEnabled=bypass.checked;changed();};const label=node('label');label.append(bypass,node('span',' Эффекты включены'));root.append(label);
  const add=node('button','＋ Sidechain compressor');add.onclick=()=>{
    insert.effects||=[];if(insert.effects.length>=32)return;snapshot();
    const slot=Math.max(-1,...insert.effects.map((e,n)=>e.slot??n))+1;
    insert.effects.push(normalizeDynamics({name:'ML Sidechain',slot,enabled:true,wet:1}));changed();refresh();
  };root.append(add,node('p','SC передаёт сигнал детектору без подмешивания в основной звук. Источник и параметры компрессора — в FX.'));
  if(insert.id===0){root.append(node('p','Master направлен на выход устройства.'));return;}
  const routed=new Set((insert.routes||[{to:0,amount:1}]).map(r=>typeof r==='number'?r:r.to));
  for(const target of mixer.inserts.slice().sort((a,b)=>Number(routed.has(b.id))-Number(routed.has(a.id))||a.id-b.id)){
    const row=node('label'),toggle=node('input'),amount=node('input'),output=node('output');row.className='send-row';
    let route=(insert.routes||[{to:0,amount:1}]).find(r=>(typeof r==='number'?r:r.to)===target.id);
    toggle.type='checkbox';toggle.checked=!!route;toggle.setAttribute('aria-label',`Send ${insert.id} → ${target.id}`);
    const planned=layout?.routing.edges.find(e=>e.from===insert.id&&e.to===target.id);
    amount.type='range';amount.min=0;amount.max=planned?.feedback?.95:2;amount.step=.01;amount.value=Math.min(Number(amount.max),route?.amount??1);amount.disabled=!route||route.kind==='sidechain';amount.setAttribute('aria-label',`Уровень send ${insert.id} → ${target.id}`);
    output.textContent=Number(amount.value).toFixed(2);
    toggle.onchange=()=>{
      const previous=insert.routes;const routes=[...(previous||[{to:0,amount:1}])].filter(r=>(typeof r==='number'?r:r.to)!==target.id);
      if(toggle.checked)routes.push({to:target.id,amount:Number(amount.value)});
      snapshot();insert.routes=routes;changed();refresh();
    };
    let editing=false;const record=()=>{if(!editing){snapshot();editing=true;}};amount.onpointerdown=record;amount.onkeydown=record;
    amount.oninput=()=>{record();insert.routes??=[{to:0,amount:1}];const existing=insert.routes.find(r=>r.to===target.id);if(existing)existing.amount=Number(amount.value);output.textContent=Number(amount.value).toFixed(2);liveChanged();};amount.onchange=()=>editing=false;
    const mode=node('select');mode.setAttribute('aria-label',`Режим send ${insert.id} → ${target.id}`);
    for(const [value,text] of [['audio','Audio'],['sidechain','SC']]){const option=node('option',text);option.value=value;mode.append(option);}mode.value=route?.kind||'audio';mode.disabled=!route;
    mode.onchange=()=>{snapshot();const r=insert.routes.find(r=>r.to===target.id);r.kind=mode.value;r.amount=mode.value==='sidechain'?0:1;changed();refresh();};
    row.append(toggle,node('span',`${target.id} · ${target.name||'Insert'}`),mode,amount,output);root.append(row);
    if(route){const feedback=node('input');feedback.type='checkbox';feedback.checked=!!planned?.feedback;feedback.disabled=!!planned?.automaticFeedback;feedback.setAttribute('aria-label',`Обратная связь send ${insert.id} → ${target.id}`);
      feedback.onchange=()=>{snapshot();route.feedback=feedback.checked;if(route.feedback)route.amount=Math.min(.95,route.amount??.5);changed();refresh();};
      const feedbackLabel=node('label');feedbackLabel.append(feedback,node('span',planned?.automaticFeedback?' Feedback · цикл обнаружен автоматически':' Feedback · задержка и защита'));root.append(feedbackLabel);
      if(planned?.feedback){const delay=node('input');delay.type='number';delay.min=5;delay.max=2000;delay.step=1;delay.value=planned.feedbackDelayMs;delay.setAttribute('aria-label',`Задержка feedback ms ${insert.id} → ${target.id}`);
        delay.onchange=()=>{const value=Number(delay.value);if(!Number.isFinite(value)){error('Некорректная задержка.');return;}snapshot();route.feedbackDelayMs=Math.max(5,Math.min(2000,value));changed();refresh();};const field=node('label');field.append(node('span','Feedback delay, ms (+ квант цикла браузера) '),delay);root.append(field);
      }
    }
  }
}
