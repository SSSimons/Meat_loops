import {flPostGain,softClipSample} from './master-effects.js';

const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls||'';if(text!==undefined)e.textContent=text;return e;};
const svgNode=(tag,attrs)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};

// The plotted points use the same transfer as the audio WaveShaper table.
export function clipperCurve(effect,steps=96){
  const knee=effect.knee??(effect.thresholdRaw??100)/128,post=effect.postGain??flPostGain(effect.postRaw??128);
  return Array.from({length:steps+1},(_,i)=>{const x=i/steps,wet=effect.wet??1;return {x,y:effect.enabled===false?x:x*(1-wet)+softClipSample(x,knee,post)*wet};});
}

export function renderSoftClipper(root,effect,{snapshot,changed}){
  root.replaceChildren();root.classList.add('softclip-body');
  const face=el('div','softclip-face'),controls=el('div','softclip-controls'),knobs=el('div','softclip-knobs');
  const graph=svgNode('svg',{viewBox:'0 0 160 160',preserveAspectRatio:'none',class:'softclip-graph',role:'img','aria-label':'Передаточная характеристика Soft Clipper: вход и выход'});
  for(let i=0;i<=4;i++){const n=i*40;graph.append(svgNode('path',{d:`M${n} 0V160 M0 ${n}H160`,class:'softclip-grid'}));}
  graph.append(svgNode('path',{d:'M0 160L160 0',class:'softclip-diagonal'}));
  const curve=svgNode('path',{class:'softclip-curve'});graph.append(curve);
  const draw=()=>{curve.setAttribute('d',clipperCurve(effect).map(({x,y},i)=>`${i?'L':'M'}${(x*160).toFixed(2)} ${(160-y*160).toFixed(2)}`).join(' '));graph.setAttribute('aria-label',`Soft Clipper: порог ${((effect.knee??100/128)*100).toFixed(1)}%, выход ${(effect.postGain??1).toFixed(2)}×${effect.enabled===false?', выключен':''}`);};
  const knob=(key,label,max,defaultValue,apply,format)=>{
    const group=el('label','softclip-knob'),dial=el('span','softclip-dial'),input=el('input'),output=el('output','softclip-value');
    input.type='range';input.min=0;input.max=max;input.step=1;input.value=effect[key]??defaultValue;input.setAttribute('aria-label',label==='THRES'?'Soft Clipper Threshold':'Soft Clipper Post gain');
    input.title='Потяните вверх или вниз · стрелки — точно · двойной щелчок — сброс';
    let editing=false,drag=null;
    const record=()=>{if(!editing){snapshot();editing=true;}};
    const display=()=>{const value=Number(input.value);dial.style.setProperty('--knob-angle',`${-135+value/max*270}deg`);output.textContent=format(value);input.setAttribute('aria-valuetext',output.textContent);};
    const update=()=>{record();effect[key]=Number(input.value);apply(effect[key]);display();draw();changed();};
    input.oninput=update;input.onchange=()=>editing=false;
    input.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();input.focus();record();drag={y:e.clientY,value:Number(input.value)};input.setPointerCapture(e.pointerId);};
    input.onpointermove=e=>{if(!drag)return;const value=Math.max(0,Math.min(max,Math.round(drag.value+(drag.y-e.clientY)*(e.shiftKey?.15:.8))));if(value!==Number(input.value)){input.value=value;update();}};
    const end=()=>{drag=null;editing=false;};input.onpointerup=end;input.onpointercancel=end;input.onlostpointercapture=end;
    input.ondblclick=e=>{e.preventDefault();editing=false;input.value=defaultValue;update();editing=false;};
    input.onwheel=e=>{if(document.activeElement!==input)return;e.preventDefault();editing=false;input.value=Math.max(0,Math.min(max,Number(input.value)+(e.deltaY<0?1:-1)));update();editing=false;};
    display();dial.append(input);group.append(dial,el('span','softclip-label',label),output);knobs.append(group);
  };
  knob('thresholdRaw','THRES',127,100,value=>effect.knee=value/128,value=>`${(value/128*100).toFixed(1)}%`);
  knob('postRaw','POST',160,128,value=>effect.postGain=flPostGain(value),value=>value===0?'−∞ dB':`${(20*Math.log10(flPostGain(value))).toFixed(1)} dB`);
  controls.append(knobs,el('strong','softclip-wordmark','SOFT CLIPPER'));face.append(controls,graph);
  const footer=el('div','softclip-footer'),toggle=el('label'),enabled=el('input');enabled.type='checkbox';enabled.checked=effect.enabled!==false;enabled.setAttribute('aria-label','Soft Clipper включён');
  enabled.onchange=()=>{snapshot();effect.enabled=enabled.checked;draw();changed();};toggle.append(enabled,document.createTextNode(' Вкл.'));
  const mixLabel=el('label','softclip-mix','Mix'),mix=el('input'),mixValue=el('output');mix.type='range';mix.min=0;mix.max=1;mix.step=.01;mix.value=effect.wet??1;mix.setAttribute('aria-label','Soft Clipper Mix');
  let mixing=false;mix.onpointerdown=()=>{if(!mixing){snapshot();mixing=true;}};mix.oninput=()=>{if(!mixing){snapshot();mixing=true;}effect.wet=Number(mix.value);mixValue.textContent=`${Math.round(effect.wet*100)}%`;draw();changed();};mix.onchange=()=>mixing=false;mixValue.textContent=`${Math.round(Number(mix.value)*100)}%`;mixLabel.append(mix,mixValue);
  footer.append(toggle,mixLabel);root.append(face,footer);draw();
}
