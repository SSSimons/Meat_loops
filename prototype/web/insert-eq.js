// Integrated Insert EQ: independent public biquad math, no proprietary DSP.
import {hasDsp} from './dsp-context.js';
import {normalizeInsertEQ,insertEQCoefficients} from './insert-eq-dsp.js';
export {normalizeInsertEQ,insertEQCoefficients,InsertEQKernel} from './insert-eq-dsp.js';

// Place AFTER slots and BEFORE the fader/pan. Flat EQ is a direct unity wire;
// do not allocate 1503 filters for the common 501-flat-insert case.
export function createInsertEQChain(context,raw,destination,options={}){
  const input=context.createGain(),output=context.createGain(),nodes=[input,output],retired=new Set();
  let processor=null,branch=null,signature='',disposed=false;input.connect(output);if(destination)output.connect(destination);
  const chain={input,output,nodes,latencySamples:0,get processor(){return processor;},update,
    disconnect(){disposed=true;processor?.port?.postMessage({type:'dispose'});for(const n of nodes)n.disconnect();for(const b of retired)for(const n of b.created)n.disconnect();}};
  function update(raw){
    if(disposed)return;
    const eq=normalizeInsertEQ(raw),nextSignature=JSON.stringify(eq);if(nextSignature===signature)return;signature=nextSignature;
    const active=eq.enabled&&eq.bands.some(b=>b.enabled&&b.gainDb!==0);
    if((processor||active||options.forceActive)&&hasDsp(context)&&typeof globalThis.AudioWorkletNode==='function'){
      if(!processor){processor=new AudioWorkletNode(context,'vital-insert-eq',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]});nodes.push(processor);input.disconnect();input.connect(processor).connect(output);}
      processor.parameters.get('enabled').setValueAtTime(eq.enabled?1:0,context.currentTime);
      for(let i=0;i<3;i++)for(const name of ['gainDb','frequency','q'])processor.parameters.get(name+i).setValueAtTime(name==='gainDb'&&!eq.bands[i].enabled?0:eq.bands[i][name],context.currentTime);
      return;
    }
    if(!branch&&!active)return;
    // Worklet unavailable: rebuild only this tiny EQ branch, fading old/new for
    // 10 ms. Existing voices, routing, automation and delay history stay alive.
    const previous=branch,gain=context.createGain(),created=[gain];let end=input;
    for(const c of insertEQCoefficients(eq,context.sampleRate)){const n=context.createIIRFilter(c.feedforward,c.feedback);created.push(n);end.connect(n);end=n;}
    end.connect(gain).connect(output);branch={created,gain,first:created.length>1?created[1]:gain};nodes.push(...created);
    if(previous){const at=context.currentTime;gain.gain.value=0;gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(1,at+.01);previous.gain.gain.cancelScheduledValues(at);previous.gain.gain.setValueAtTime(previous.gain.gain.value,at);previous.gain.gain.linearRampToValueAtTime(0,at+.01);
      retired.add(previous);globalThis.setTimeout?.(()=>{if(!disposed){try{input.disconnect(previous.first);}catch{/* Branch may have been replaced by worklet. */}}for(const n of previous.created){n.disconnect();const index=nodes.indexOf(n);if(index>=0)nodes.splice(index,1);}retired.delete(previous);},20);
    }else input.disconnect(output);
  }
  update(raw);return chain;
}

export function insertEQResponse(raw,frequency,sampleRate=48000){
  let re=1,im=0;const w=2*Math.PI*frequency/sampleRate;
  for(const c of insertEQCoefficients(raw,sampleRate)){
    const response=a=>[a[0]+a[1]*Math.cos(w)+a[2]*Math.cos(2*w),-a[1]*Math.sin(w)-a[2]*Math.sin(2*w)];
    const [br,bi]=response(c.feedforward),[ar,ai]=response(c.feedback),d=ar*ar+ai*ai;
    const r=(br*ar+bi*ai)/d,i=(bi*ar-br*ai)/d;[re,im]=[re*r-im*i,re*i+im*r];
  }
  return Math.hypot(re,im);
}

const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
export function renderInsertEQ(root,insert,{snapshot,changed,refresh=()=>{}}){
  const eq=normalizeInsertEQ(insert.eq),section=node('fieldset'),legend=node('legend','Insert EQ · 3 полосы');
  section.className='insert-eq';section.append(legend);
  const enabled=node('input');enabled.type='checkbox';enabled.checked=eq.enabled;enabled.setAttribute('aria-label',`Insert ${insert.id} EQ включён`);
  enabled.onchange=()=>{snapshot();insert.eq={...eq,enabled:enabled.checked};changed();refresh();};
  const label=node('label',' Включён');label.prepend(enabled);section.append(label);
  for(let i=0;i<3;i++){
    const group=node('fieldset'),name=['Низкие · Shelf','Средние · Peak','Высокие · Shelf'][i];group.append(node('legend',name));
    for(const [key,title,min,max,step,format] of [
      ['gainDb','Усиление',-18,18,.1,v=>`${v.toFixed(1)} dB`],
      ['frequency','Частота',Math.log10(10),Math.log10(20000),.001,v=>`${Math.round(v)} Hz`],
      ['q','Резонанс Q',.1,12,.01,v=>v.toFixed(2)]]){
      const row=node('label'),caption=node('span',title),control=node('input'),output=node('output');
      control.type='range';Object.assign(control,{min,max,step});control.value=key==='frequency'?Math.log10(eq.bands[i][key]):eq.bands[i][key];
      control.disabled=!eq.enabled;control.setAttribute('aria-label',`Insert ${insert.id} EQ ${i+1} ${title}`);output.textContent=format(eq.bands[i][key]);
      let editing=false;const record=()=>{if(!editing){snapshot();editing=true;}};
      control.onpointerdown=record;control.onkeydown=record;
      control.oninput=()=>{record();const value=key==='frequency'?10**Number(control.value):Number(control.value);
        eq.bands[i][key]=value;insert.eq=normalizeInsertEQ(eq);output.textContent=format(value);changed();};
      control.onchange=()=>{editing=false;};row.append(caption,control,output);group.append(row);
    }
    section.append(group);
  }
  const reset=node('button','Сбросить EQ');reset.type='button';reset.onclick=()=>{snapshot();insert.eq=normalizeInsertEQ(null);changed();refresh();};section.append(reset);
  section.append(node('small','После FX, до фейдера. Частота/ширина FL приближены; фильтры Meat Loops независимые.'));
  root.append(section);return section;
}
