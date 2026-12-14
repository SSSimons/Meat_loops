import {flexProgram,flexMacroValues} from './flex-model.js';
import {FLEX_LIMITER_NAMES,flexLimiterSettings} from './flex-limiter.js';
export function renderFlexEditor(root,channel,{snapshot,liveChanged}){
  const patch=channel.instrument.flexPatch;
  const make=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
  root.append(make('p',`${patch.bank} / ${patch.preset} · ${patch.sourceProfile}`));
  root.append(make('p','Контролы из FLP и восстановленные настройки исполняются независимым DSP Meat Loops. Тембр и динамика могут отличаться от FLEX.'));
  const slider=(grid,key,caption,value,format=v=>v.toFixed(3),commit=v=>patch.controls[key]=v)=>{
    const label=make('label'),name=make('span',caption),input=make('input'),output=make('output');label.className='instrument-control';
    input.type='range';input.min=0;input.max=1;input.step=.001;input.value=value;input.setAttribute('aria-label',caption);output.textContent=format(Number(input.value));
    let editing=false;const record=()=>{if(!editing){snapshot();editing=true;}};input.onpointerdown=record;input.onkeydown=record;
    input.oninput=()=>{record();const v=Number(input.value);commit(v);output.textContent=format(v);liveChanged();};input.onchange=()=>{editing=false;};label.append(name,output,input);grid.append(label);
  };
  const limiter=make('details');limiter.open=true;limiter.append(make('summary','Limiter · независимый Maximus'));
  const enabledLabel=make('label','Включён '),enabled=make('input');enabled.type='checkbox';enabled.checked=(patch.controls.limiterEnabled??0)>=.5;enabled.setAttribute('aria-label','FLEX Limiter enabled');enabledLabel.append(enabled);limiter.append(enabledLabel);
  const select=make('select');select.setAttribute('aria-label','FLEX Limiter mode');const mode=Math.round((patch.controls.limiterType??0)*15);
  for(let i=0;i<Math.max(5,mode+1);i++){const option=make('option',FLEX_LIMITER_NAMES[i]||`Неизвестный режим ${i}`);option.value=i;select.append(option);}select.value=mode;limiter.append(select);
  const status=make('p'),refresh=()=>{const s=flexLimiterSettings(patch);status.textContent=s.supported?'Pre: ±24 dB. LMH Mix смешивает обработку полос до мастер-компрессии.':s.mode===0?'Custom: состояние этого пресета ещё не восстановлено; используется bypass.':'Этот режим не поддержан; используется bypass.';};refresh();limiter.append(status);
  enabled.onchange=()=>{snapshot();patch.controls.limiterEnabled=enabled.checked?1:0;liveChanged();};select.onchange=()=>{snapshot();patch.controls.limiterType=Number(select.value)/15;refresh();liveChanged();};
  const lg=make('div');lg.className='instrument-grid';limiter.append(lg);
  slider(lg,'limiterPreGain','Limiter Pre',patch.controls.limiterPreGain??.5,v=>`${(v*48-24).toFixed(1)} dB`);
  slider(lg,'limiterMix','Limiter LMH Mix',patch.controls.limiterMix??1,v=>`${Math.round(v*100)}%`);root.append(limiter);
  const program=flexProgram(patch),values=flexMacroValues(patch),macros=make('details');
  const routes=[...(program?.macroRoutes||[]),...(program?.fxMacroRoutes||[])],mapped=new Set(routes.map(r=>r.macro));
  macros.open=true;macros.append(make('summary',mapped.size?`Макросы ${patch.preset} · восстановленные назначения`:'Макросы · назначения пока не восстановлены'));
  const mg=make('div');mg.className='instrument-grid';macros.append(mg);
  for(let i=0;i<8;i++){
    if(program?.macroNames[i]&&mapped.has(i+1))slider(mg,'macro'+(i+1),'Macro '+program.macroNames[i],values[i],v=>`${Math.round(v*100)}%`,v=>{patch.controls['macro'+(i+1)]=v;patch.macros=flexMacroValues(patch);});
    else if(values[i]||program?.macroNames[i])mg.append(make('p',`Macro ${program?.macroNames[i]||i+1}: ${values[i].toFixed(3)} · сохранён, назначение не исполнено`));
  }
  root.append(macros);
  const details=make('details');details.open=true;details.append(make('summary','Контролы FLEX → Spectra'));
  const grid=make('div');grid.className='instrument-grid';details.append(grid);root.append(details);
  const names={cutoff:'FLEX Cutoff',resonance:'FLEX Resonance',filterEnvAmount:'FLEX Filter envelope',gain:'FLEX Gain',pitch:'FLEX Pitch'};
  const keys=['cutoff','resonance','filterEnvAmount','gain','pitch','ampAttack','ampHold','ampDecay','ampSustain','ampRelease','filterAttack','filterHold','filterDecay','filterSustain','filterRelease','postFilterEnabled','postCutoff','postResonance','postFilterType','delayEnabled','delayType','delayTime','delayMix','delayFeedback','delayColor','reverbEnabled','reverbMix','reverbDecay','reverbSize','reverbColor','reverbModulation','reverbModSpeed'];
  for(const key of keys){
    if(patch.controls[key]===undefined)continue;
    slider(grid,key,names[key]||'FLEX '+key,patch.controls[key]);
  }
}
