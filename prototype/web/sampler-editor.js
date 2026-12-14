import {sampleSettings,sampleSettingsOverrides,sampleChannelAt} from './sampler.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function renderSamplerEditor(root,channel,{snapshot,changed}){
  const firstZone=channel.sampleMap?.zones?.[0],mapped=!!firstZone;
  const display=mapped?sampleChannelAt(channel,firstZone.rootKey,firstZone.lowVelocity??0):channel;
  const settings=sampleSettings(display||channel),grid=node('div');grid.className='instrument-grid sampler-controls';
  root.append(node('h3','Sampler · обработка'),grid);
  const save=(object,key)=>{
    if(mapped){
      const overrides=sampleSettingsOverrides(channel);
      channel.sampleSettings=object===settings.envelope?{...overrides,envelope:{...overrides.envelope,[key]:object[key]}}:{...overrides,[key]:object[key]};
    }else channel.sampleSettings=settings;
    changed();
  };
  const toggle=(object,key,title)=>{
    const label=node('label'),input=node('input');input.type='checkbox';input.checked=object[key];input.setAttribute('aria-label',title);
    input.onchange=()=>{snapshot();object[key]=input.checked;save(object,key);};label.append(input,node('span',' '+title));grid.append(label);
  };
  const number=(object,key,title,min,max,step)=>{
    const label=node('label'),input=node('input');label.className='instrument-control';input.type='number';
    Object.assign(input,{min,max,step,value:object[key]});input.setAttribute('aria-label',title);
    input.onchange=()=>{const value=Number(input.value);if(!Number.isFinite(value)){input.value=object[key];return;}
      snapshot();object[key]=Math.max(min,Math.min(max,value));input.value=object[key];save(object,key);};
    label.append(node('span',title),input);grid.append(label);
  };
  for(const [key,title] of [['reverse','Reverse'],['swapStereo','Swap L/R'],['invertPolarity','Invert polarity'],['removeDC','Remove DC'],['normalize','Normalize'],['loop','WAV loop points']])toggle(settings,key,title);
  number(settings,'trimStart','Start, с',0,3600,.001);number(settings,'trimEnd','End, с · 0 = конец',0,3600,.001);
  number(settings,'cut','Cut group',0,65535,1);number(settings,'cutBy','Cut by',0,65535,1);
  number(settings,'declick','Declick, с',0,.1,.001);
  const env=settings.envelope;toggle(env,'enabled','Огибающая Meat Loops');
  for(const [key,title] of [['delay','Delay'],['attack','Attack'],['hold','Hold'],['decay','Decay'],['release','Release']])number(env,key,title+', с',0,30,.001);
  number(env,'sustain','Sustain',0,1,.01);
  const note=node('p',channel.sampler?.volumeEnvelopeEnabled?
    'FL: импортирован режим gate. Время и кривизна исходной огибающей ещё не подтверждены. Включённая огибающая Meat Loops заменяет её параметрами в секундах.':
    'Обработка применяется к новым нотам и WAV-экспорту. Loop использует точки зоны или forward-loop из WAV.');note.className='instrument-notice';if(mapped)note.textContent+=' Показаны значения первой зоны. Изменённый параметр применяется ко всем зонам; остальные сохраняются.';root.append(note);
}
