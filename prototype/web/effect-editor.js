import {frequencyShiftHz} from './extra-effects.js';
import {renderEffectPicker} from './effect-picker.js';
import {addCatalogEffect,moveEffect} from './effect-catalog.js';
import {drawEq} from './eq-plot.js';
import {NIGHT_FX_TYPES,NIGHT_FX_CONTROLS,normalizeNightEffect} from './night-fx-model.js';
import {reverbModulationControls} from './reverb-dsp.js';
import {compilePatcherControls} from './patcher-control-graph.js';
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function renderEffectEditor(root,mixer,{snapshot,changed,liveChanged=changed,refresh,openEffect,importPreset,sampleRate=48000,bpm=120,selectedInsertId=0,selectInsert=()=>{},expandedSlot=null,onAdded=()=>{},removeEffect,error=()=>{}}){
  root.replaceChildren();mixer.inserts ||= [];
  const inserts=mixer.inserts.some(i=>i.id===0)?mixer.inserts:[{id:0,name:'Master',effects:[],volume:1,pan:0,enabled:true},...mixer.inserts];
  const selected=inserts.find(i=>i.id===selectedInsertId)||inserts.find(i=>i.id===0);
  renderEffectPicker(root,{inserts},{selectedInsertId:selected.id,selectInsert,add:id=>{
    try{if((selected.effects?.length||0)>=32)throw new Error('На этом канале уже 32 эффекта.');snapshot();
      if(!mixer.inserts.includes(selected))mixer.inserts.push(selected);
      const effect=addCatalogEffect(selected,id,bpm);onAdded(effect);changed();refresh();
    }catch(ex){error(ex.message);}
  }});
  if(importPreset){
    const file=node('input'),button=node('button','Импорт .fst');
    button.title='Одиночный эффект добавляется. Пресет канала заменяет цепочку FX, эквалайзер и сохранённые уровни.';
    file.type='file';file.accept='.fst';file.hidden=true;
    button.type='button';button.onclick=()=>file.click();
    file.onchange=()=>{
      const preset=file.files[0];file.value='';
      if(preset)importPreset(preset,selected.id);
    };
    root.append(button,file);
  }
  if(mixer.inserts.includes(selected)){const enabled=node('input');enabled.type='checkbox';enabled.checked=selected.effectsEnabled!==false;enabled.setAttribute('aria-label','Включить цепочку эффектов');enabled.onchange=()=>{snapshot();selected.effectsEnabled=enabled.checked;changed();};const label=node('label');label.append(enabled,node('span',' Цепочка FX включена'));root.append(label);}
  if(!selected.effects?.length)root.append(node('p','Цепочка эффектов пуста.'));
  const panel=root;
  for(const insert of [selected]){
    for(const [index,effect] of (insert.effects||[]).entries()){
      const root=node('details');root.className='fx-slot';root.open=effect.slot===expandedSlot;panel.append(root);
      const source=effect.sourcePlugin||effect.name||effect.type;
      const name=source==='Effector'&&effect.type.startsWith('effector')?
        'Effector · '+(effect.type==='effectorTrans'?'TRANS':effect.type.slice(8)):source;
      const summary=node('summary',`${index+1}. ${name}${effect.presetName?' · '+effect.presetName:''}`);root.append(summary);
      root.append(node('h3',NIGHT_FX_TYPES.has(effect.type)?({bassBoost:'ML Bass Boost',frequencyShifter:'ML Frequency Shifter',frequencySplitter:'ML Band Split · main output',luxeVerb:'ML Luxe reverb · independent FDN',bloodOverdrive:'ML Overdrive · Blood parameters',maximus:'ML Multiband · Maximus parameters',reeverb2:'ML Reverb · Reeverb 2 parameters'}[effect.type]):effect.type==='softClipper'?'ML Soft Clipper':effect.type==='parametricEQ'?'ML Parametric EQ':effect.type==='sidechainCompressor'?'ML Sidechain compressor':effect.type==='grossMotion'?'ML Time / Volume · Gross Beat replacement':effect.sourcePlugin||effect.name||(effect.type==='unsupported'?'Неисполняемый эффект':effect.type)));
      const enabled=node('input');enabled.type='checkbox';enabled.checked=effect.enabled!==false;enabled.setAttribute('aria-label',`Включить ${effect.sourcePlugin||effect.type} Insert ${insert.id}`);
      enabled.onchange=()=>{snapshot();effect.enabled=enabled.checked;changed();};const toggle=node('label');toggle.append(enabled,node('span',' Включён'));root.append(toggle);
      const order=node('div');order.className='fx-order';
      for(const [delta,label] of [[-1,'↑ Выше'],[1,'↓ Ниже']]){const b=node('button',label);b.type='button';b.disabled=index+delta<0||index+delta>=insert.effects.length;b.setAttribute('aria-label',`${label} ${effect.name||effect.type}`);b.onclick=()=>{snapshot();moveEffect(insert,effect,delta);changed();refresh();};order.append(b);}root.append(order);
      const remove=node('button','Удалить эффект');remove.setAttribute('aria-label',`Удалить ${effect.sourcePlugin||effect.type} Insert ${insert.id}`);remove.onclick=()=>{snapshot();if(removeEffect)removeEffect(insert,effect);else insert.effects=insert.effects.filter(e=>e!==effect);changed();refresh();};root.append(remove);
      if(effect.type==='softClipper'){
        const open=node('button','Открыть Soft Clipper ↗');open.className='primary effect-open';open.setAttribute('aria-label',`Открыть Soft Clipper ${insert.id===0?'Master':`Insert ${insert.id}`}`);open.onclick=()=>openEffect?.(insert,effect);root.append(open);continue;
      }
      for(const warning of effect.limitations||[])root.append(node('p',warning));
      if(effect.type==='patcher'){
        root.append(node('p',effect.snapshotExecutable?'Patcher: граф эффектов и поддержанные управляющие связи исполняются.':'Patcher: обработка пропущена из-за неподдержанных узлов.'));
        const program=compilePatcherControls(effect.graph),details=node('details'),summary=node('summary',`Макросы: ${program.macros.length} доступно из ${program.controls.length}`),macroGrid=node('div');macroGrid.className='instrument-grid';details.append(summary,macroGrid);root.append(details);
        for(const macro of program.controls){
          const group=node('label'),input=node('input'),output=node('output');group.className='instrument-control';input.type='range';input.min=0;input.max=1;input.step=1/65536;input.value=macro.value;input.disabled=!macro.supported;input.title=macro.reason||macro.name;input.setAttribute('aria-label',`Patcher ${effect.slot+1} · ${macro.name}`);
          const display=()=>output.textContent=(Number(input.value)*100).toFixed(1)+'%';display();let editing=false;
          const record=()=>{if(!editing){snapshot();editing=true;}};input.onpointerdown=record;input.onkeydown=record;
          input.oninput=()=>{record();const control=effect.graph.nodes.find(n=>n.id===macro.node)?.controls?.find(c=>c.id===macro.id);if(control)control.value=Number(input.value);display();liveChanged();};input.onchange=()=>editing=false;
          group.append(node('span',macro.name),output,input);if(!macro.supported)group.append(node('small',macro.reason));macroGrid.append(group);
        }
        root.append(node('p','Кривые XYZ управляют поддержанными параметрами; сглаживание и DSP независимые. Неисполняемые связи отмечены выше.'));
        for(const diagnostic of effect.patcherDiagnostics||[])root.append(node('p',diagnostic.message));
      }
      let grid=node('div');grid.className='instrument-grid';root.append(grid);
      let plot;
      if(effect.type==='parametricEQ'){
        plot=node('canvas');plot.width=400;plot.height=150;plot.className='eq-response';plot.setAttribute('aria-label','Частотная характеристика EQ Meat Loops');root.insertBefore(plot,grid);drawEq(plot,effect,sampleRate);
        const info=node('p',`EQ Meat Loops · ${sampleRate} Hz · minimum phase. Форма FL EQ приблизительная.${effect.oversampling>1?' FL oversampling ещё не воспроизведён.':''}${effect.linearPhase?' FL linear phase ещё не воспроизведена.':''}`);info.className='instrument-notice';root.insertBefore(info,grid);
      }
      let displayShift;
      const control=(object,key,label,min,max,step,after)=>{
        const group=node('label');group.className='instrument-control';const input=node('input'),output=node('output');input.type='range';input.min=min;input.max=max;input.step=step;input.value=object[key]??min;input.setAttribute('aria-label',`${label} Insert ${insert.id}`);
        const display=()=>{
          if(effect.type==='reeverb2'&&object===effect&&['modSpeed','modulation'].includes(key)){
            const physical=reverbModulationControls(effect);output.textContent=key==='modSpeed'?physical.rateHz.toFixed(3)+' Hz':(physical.depthSeconds*1000).toFixed(3)+' ms';
          }else if(key==='shiftPosition'){
            displayShift=display;
            output.textContent=frequencyShiftHz(effect.shiftPosition,effect.shiftRange).toFixed(2)+' Hz';
          }else if(key==='shiftRange'){
            output.textContent=effect.shiftRange===1?'200 Hz':'20 kHz';
            displayShift?.();
          }else output.textContent=Number(object[key]).toFixed(step<.001?4:step<.01?3:step<1?2:0);
        };display();let editing=false;
        const record=()=>{if(!editing){snapshot();editing=true;}};input.onpointerdown=record;input.onkeydown=record;
        input.oninput=()=>{record();object[key]=Number(input.value);after?.();display();if(plot)drawEq(plot,effect,sampleRate);if((effect.type==='sidechainCompressor'||NIGHT_FX_TYPES.has(effect.type))&&!['lookahead','lookaheadMs','masterLookaheadMs','wet'].includes(key))liveChanged();else changed();};input.onchange=()=>editing=false;
        group.append(node('span',label),output,input);grid.append(group);
      };
      control(effect,'wet','Mix',0,1,.01);
      const simple={fastDist:{preRaw:['Pre',64,192,1],thresholdRaw:['Threshold',1,10,1],mode:['A / B',0,1,1],mixRaw:['Mix',0,128,1],postRaw:['Post',0,128,1]},
        convolver:{dryGain:['Dry',0,1,.001],wetGain:['Wet',0,1,.001],inputSeparation:['Input separation',-1,1,.001],wetSeparation:['Wet separation',-1,1,.001]},
        pitchShifter:{pitchCents:['Pitch · cents',-1200,1200,1],mix:['Internal mix',0,1,.01],
          ...(effect.engine==='fft'?{formantCents:['Formant · cents',-1200,1200,1]}:
            {durationSeconds:['Duration · s',.02,.15,.00001],density:['Density',1,5,.01],jitter:['Jitter',0,1,.01],randomPosition:['Random position',0,1,.01]})},
        fruityFilter:{cutoff:['Cutoff',0,1,.001],resonance:['Resonance',0,1,.001],lowpass:['Low pass',0,1,.01],bandpass:['Band pass',0,1,.01],highpass:['High pass',0,1,.01],doubleFilter:['×2',0,1,1],removeDC:['Remove DC',0,1,1]},
        transientProcessor:{attackRaw:['Attack',0,160,1],releaseRaw:['Release',0,160,1],driveRaw:['Drive',0,160,1],gainRaw:['Gain',0,160,1],attackShape:['Attack shape',0,2,1],releaseShape:['Release shape',0,2,1],splitRaw:['Split frequency',0,160,1],balanceRaw:['Split balance',0,160,1]},
        delay3:{inputGain:['Input',0,1,.01],feedback:['Feedback',0,1.25,.01],wetGain:['Wet',0,1,.01],dryGain:['Dry',0,1,.01],delayBeats:['Time · beats',1/192,4,1/192],delayTimeControl:['Free time',0,1,.001],
          modulationRate:['Modulation rate',0,.99,.001],modulationSeconds:['Time modulation · s',0,.1,.0001],cutoffModulation:['Cutoff modulation',0,.5,.001],
          cutoffControl:['Feedback cutoff',0,1,.001],resonance:['Resonance',0,1,.001],distortion:['Distortion',0,1,.001],spread:['Stereo spread',0,1,.01],tone:['Output tone',-1,1,.01],
          diffusionAmount:['Diffusion level',0,1,.001],diffusionSpread:['Diffusion spread',0,1,.001],rateReductionControl:['Sample rate quality',0,1,.001],bitReductionControl:['Bit depth quality',0,1,.001]},
        fastLP:{cutoff:['Cutoff',0,1,.001],resonance:['Resonance',0,1,.001]},spreader:{width:['Width',0,1,.01],separation:['Separation',-1,1,.01]},
        panomatic:{pan:['Pan',-1,1,.01],gain:['Gain',0,2,.01],lfoAmount:['LFO',0,1,.01],lfoRateHz:['Rate · Hz',.05,10,.05]},
        waveshaper:{preGain:['Pre gain',0,5,.01],postGain:['Post gain',0,12,.01],mix:['Internal mix',0,1,.01]},
        flangus:{order:['Voices',1,9,1],depth:['Depth',0,1,.01],speed:['Speed',0,1,.01],delay:['Delay',0,1,.01],spread:['Spread',0,1,.01],cross:['Cross',-1,1,.01],dryGain:['Dry',-1,1,.01],wetGain:['Wet',-1,1,.01]},
        hyperchorus:{delay:['Delay',0,1,.01],feedback:['Feedback',0,1,.01],modRate:['Rate',0,1,.01],modAmount:['Depth',0,1,.01],movement:['Movement',0,1,.01],movementRate:['Movement rate',0,1,.01],mix:['Internal mix',0,1,.01]},
        vintagechorus:{speed:['Speed',0,1,.01],time1:['Time 1',0,1,.01],time2:['Time 2',0,1,.01],feedback:['Feedback',0,1,.01],mix:['Internal mix',0,1,.01]},
        vintagephaser:{speed:['Speed',0,1,.01],feedback:['Feedback',0,1,.01],mix:['Internal mix',0,1,.01],color:['Color',0,1,.01]},
        fruityPhaser:{rateHz:['Rate · Hz',0,10,.05],feedback:['Feedback',0,1,.01],minDepth:['Minimum',0,1,.01],maxDepth:['Maximum',0,1,.01],dryMix:['Dry',0,1,.01]},
        delay2:{inputGain:['Input',0,2,.01],dryGain:['Dry',0,2,.01],feedback:['Feedback',0,.95,.01],delayBeats:['Time · beats',.25,4,.25],cutoff:['Cutoff',0,1,.01]}};
      for(const [key,[label,min,max,step]] of Object.entries(simple[effect.type]||{}))control(effect,key,label,min,max,step);
      const choice=(object,key,label,values)=>{const select=node('select');select.setAttribute('aria-label',`${label} Insert ${insert.id}`);for(const [value,text] of values){const o=node('option',text);o.value=value;select.append(o);}select.value=object[key];select.onchange=()=>{snapshot();object[key]=typeof values[0][0]==='number'?Number(select.value):typeof values[0][0]==='boolean'?select.value==='true':select.value;changed();refresh();};grid.append(select);};
      if(['effectorCrusher','effectorVowel','effectorReverb','effectorTrans'].includes(effect.type)){
        choice(effect,'effectBypass','Bypass',[[false,'On'],[true,'Bypass']]);
        control(effect,'mix','Internal mix',0,1,.001);
        if(effect.type==='effectorTrans'){
          control(effect,'releaseControl','Release',0,1,.001);
          control(effect,'depth','Depth',0,1,.001);
        }else{
          const axes={effectorVowel:['Formant','Pitch'],effectorCrusher:['Hold','Crush'],effectorReverb:['Decay','Damping']}[effect.type];
          control(effect,'x','X · '+axes[0],0,1,.001);
          control(effect,'y','Y · '+axes[1],0,1,.001);
          control(effect,'modX','LFO X',0,1,.001);
          control(effect,'modY','LFO Y',0,1,.001);
          choice(effect,'shape','LFO',[[0,'Sine'],[1,'Saw'],[2,'Square']]);
          control(effect,'inputGain','Input',0,1,.001);
          control(effect,'outputDb','Output · dB',-24,24,.1);
        }
        control(effect,'rateControl','Rate',0,1,.125);
        control(effect,'tempoReduce','Tempo',0,1,.001);
      }
      if(effect.type==='delayBank'){
        for(const [key,label] of [['dryLevel','Dry'],['wetLevel','Wet'],['inputLevel','Input'],['feedbackLevel','Feedback']])
          control(effect,key,label,0,1,.001);
        choice(effect,'oversample','Oversampling',[[false,'1×'],[true,'2×']]);
        const main=grid;
        for(const [i,bank] of effect.banks.entries()){
          const details=node('details'),title=node('summary',`Bank ${bank.index+1} · ${bank.tempoSync?'Sync':'Free'}`);
          grid=node('div');grid.className='instrument-grid';details.append(title,grid);root.append(details);
          const prefix=`B${bank.index+1} · `;
          choice(bank,'delayMode',prefix+'Mode',[[0,'Off'],[1,'Normal'],[2,'Inverted'],[3,'Ping pong']]);
          choice(bank,'tempoSync',prefix+'Timing',[[true,'Tempo sync'],[false,'Free time']]);
          if(bank.tempoSync)control(bank,'delayBeats',prefix+'Beats',0,4,1/1920);
          else control(bank,'delaySeconds',prefix+'Seconds',0,2,1/3840);
          control(bank,'stereoOffset',prefix+'Offset · s',-.5,.5,.0001);
          control(bank,'inputGain',prefix+'Input',-2,2,.001);
          control(bank,'inputPan',prefix+'Pan',-1,1,.01);
          control(bank,'feedback',prefix+'Feedback',-1,1,.001);
          control(bank,'feedbackPan',prefix+'FB pan',-1,1,.01);
          control(bank,'separation',prefix+'Separation',-1,1,.01);
          choice(bank,'leaveFirst',prefix+'First echo',[[true,'Leave first echo'],[false,'Process first echo']]);
          choice(bank,'postFilter',prefix+'Filter position',[[false,'Pre delay'],[true,'Post delay']]);
          for(const [filter,name] of [[bank.inputFilter,'Input'],[bank.feedbackFilter,'FB']]){
            choice(filter,'kind',prefix+name+' filter',['Off','LP','BP','Notch','HP'].map((type,n)=>[n,name+' · '+type]));
            if(filter.kind){
              choice(filter,'stages',prefix+name+' slope',[[1,'12 dB/oct'],[2,'24 dB/oct'],[3,'36 dB/oct']]);
              control(filter,'cutoff',prefix+name+' Cut',0,1,.001);
              control(filter,'resonance',prefix+name+' Res',0,1,.001);
            }
          }
          control(bank,'outputPan',prefix+'Out pan',-1,1,.01);
          control(bank,'outputGain',prefix+'Out',-2,2,.001);
          if(effect.banks[i+1]?.index===bank.index+1)control(bank,'nextGain',prefix+'Next',-2,2,.001);
        }
        grid=main;
        if(effect.banks.at(-1).index<7){
          const add=node('button','+ Bank');add.type='button';
          add.onclick=()=>{snapshot();const last=effect.banks.at(-1);effect.banks.push({...structuredClone(last),index:last.index+1,nextGain:0});changed();refresh();};
          grid.append(add);
        }
        if(effect.banks.length>1){
          const remove=node('button','− Bank '+(effect.banks.at(-1).index+1));remove.type='button';
          remove.onclick=()=>{snapshot();effect.banks.pop();changed();refresh();};grid.append(remove);
        }
      }
      if(effect.type==='delay3'){
        choice(effect,'delayMode','Delay model',[[0,'Mono'],[1,'Stereo'],[2,'Ping pong'],[3,'Off · filter / lo-fi']]);
        choice(effect,'filterMode','Feedback filter',[[0,'Low pass'],[1,'High pass'],[2,'Band pass'],[3,'Off']]);
        const sync=node('input');sync.type='checkbox';sync.checked=effect.tempoSync!==false;sync.setAttribute('aria-label',`Delay tempo sync Insert ${insert.id}`);
        sync.onchange=()=>{snapshot();effect.tempoSync=sync.checked;changed();};const label=node('label');label.append(sync,node('span',' Tempo sync'));grid.append(label);
      }
      if(effect.type==='waveshaper'){
        choice(effect,'oversample','Oversampling',[[1,'1×'],[2,'2×'],[4,'4×'],[8,'8×'],[16,'16×']]);
        for(const [key,label] of [['smooth','Smooth gain modulation'],['removeDC','Remove DC'],['interpolate','Interpolate transfer table']]){
          const box=node('input');box.type='checkbox';box.checked=effect[key]===true;box.setAttribute('aria-label',`${label} Insert ${insert.id}`);
          box.onchange=()=>{snapshot();effect[key]=box.checked;changed();};const group=node('label');group.append(box,node('span',label));grid.append(group);
        }
      }
      if(effect.type==='vintagechorus')choice(effect,'mode','Mode',[[0,'Chorus I'],[1,'Chorus II'],[2,'Custom']]);
      if(effect.type==='stereoShaper'||effect.type==='stereoEnhancer'){
        const limit=effect.type==='stereoEnhancer'?24:4;
        for(const [i,label] of ['L → L','R → L','L → R','R → R'].entries())control(effect.matrix,i,label,-limit,limit,.01);
        control(effect,'delaySeconds','LR delay · seconds',0,.5,.0001);
        choice(effect,'delayChannel','Delayed channel',[[0,'Left'],[1,'Right']]);
        choice(effect,'postMatrix','Effect order',[[false,'Before matrix'],[true,'After matrix']]);
      }
      if(effect.type==='stereoShaper'){
        const phase=node('input');phase.type='checkbox';phase.checked=(effect.phaseHz??0)>0;phase.setAttribute('aria-label',`Phase filter Insert ${insert.id}`);
        phase.onchange=()=>{snapshot();effect.phaseHz=phase.checked?1000:0;effect.phaseChannel??=1;changed();refresh();};
        const label=node('label');label.append(phase,node('span','Phase filter'));grid.append(label);
        if(effect.phaseHz){control(effect,'phaseHz','Phase · Hz',10,22000,1);choice(effect,'phaseChannel','Phase channel',[[0,'Left'],[1,'Right']]);}
      }
      if(effect.type==='spreader'){
        const bypass=node('input');bypass.type='checkbox';bypass.checked=(effect.lowBypassHz??0)>0;bypass.setAttribute('aria-label',`Low bypass Insert ${insert.id}`);
        bypass.onchange=()=>{snapshot();effect.lowBypassHz=bypass.checked?200:0;changed();refresh();};
        const label=node('label');label.append(bypass,node('span','Low bypass'));grid.append(label);
        if(effect.lowBypassHz)control(effect,'lowBypassHz','Low bypass · Hz',10,10000,1);
        const mono=node('input');mono.type='checkbox';mono.checked=effect.monoBass===true;mono.setAttribute('aria-label',`Mono bass Insert ${insert.id}`);
        mono.onchange=()=>{snapshot();effect.monoBass=mono.checked;changed();};const group=node('label');group.append(mono,node('span','Mono bass'));grid.append(group);
      }
      if(effect.type==='pitcher'){
        control(effect,'speed','Correction speed',0,1,.001);control(effect,'fineCents','Fine tune · cents',-100,100,.1);
        choice(effect,'minFrequency','Minimum frequency',[[25,'25 Hz'],[55,'55 Hz'],[80,'80 Hz'],[110,'110 Hz'],[170,'170 Hz'],[220,'220 Hz']]);
        const references=[[0,'Left'],[1,'Right']];
        if(effect.midiPort==null)references.push([2,'Independent L/R']);
        choice(effect,'referenceChannel','Pitch reference',references);
        choice(effect,'formantMode','Formants', [['preserve','Preserve'],['shift','Follow pitch']]);control(effect,'gender','Gender · %',-100,100,.1);
        if(effect.midiPort!=null){
          root.append(node('p',`MIDI-гармонизация · порт ${effect.midiPort} · до четырёх нот MIDI Out`));
        }else{
          for(const [i,name] of ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'].entries()){
            const box=node('input');box.type='checkbox';box.checked=effect.noteMask[i]===1;box.setAttribute('aria-label',`Pitcher note ${name} Insert ${insert.id}`);
            box.onchange=()=>{if(!box.checked&&effect.noteMask.filter(Boolean).length===1){box.checked=true;return;}snapshot();effect.noteMask[i]=box.checked?1:0;changed();};
            const label=node('label');label.append(box,node('span',name));grid.append(label);
          }
        }
        root.append(node('p','Gender действует в режиме Preserve. Точное совпадение обработки с FL пока не измерено.'));
      }
      if(effect.type==='lovePhilter'){
        control(effect,'modX','Modulation X',0,1,.001);control(effect,'modY','Modulation Y',0,1,.001);
        control(effect,'masterGain','Master gain',0,3,.01);choice(effect,'oversample','Oversampling',[[1,'1×'],[2,'2×'],[4,'4×'],[8,'8×'],[16,'16×']]);
        for(const b of effect.banks){grid.append(node('strong',`Bank ${b.index+1}`));
          const kind=node('select');kind.setAttribute('aria-label',`Filter type bank ${b.index+1} Insert ${insert.id}`);for(const [value,text] of [['svf','SVF'],['lp','LP · two-pole'],['biquadLP','LP · biquad'],['biquadBP','BP · biquad'],['biquadHP','HP · biquad'],['ladderLP','LP · ladder']]){const o=node('option',text);o.value=value;kind.append(o);}kind.value=b.filterType??'svf';kind.onchange=()=>{snapshot();b.filterType=kind.value;if(b.filterType!=='svf'){b.lowGain=1;b.bandGain=0;b.highGain=0;}if(b.filterType==='ladderLP'){b.stages=Math.min(1,b.stages);b.drive??=.5;}changed();refresh();};grid.append(kind);
          control(b,'cutoffAmount','Cutoff envelope amount',0,2,.001);control(b,'stages','Filter stages',0,b.filterType==='ladderLP'?1:3,1);control(b,'cutoff','Cutoff',0,1,.001);control(b,'resonance','Resonance',0,1,.001);
          if(b.filterType==='ladderLP')control(b,'drive','Ladder drive',0,1,.001);
          if((b.filterType??'svf')==='svf')for(const [key,label] of [['lowGain','Low'],['bandGain','Band'],['highGain','High']])control(b,key,label,0,1,.01);
          control(b,'inputGain','Bank input',-3,3,.01);control(b,'outputGain','Bank output',0,3,.01);control(b,'toNextGain','To next bank',-3,3,.01);
        }
        root.append(node('p','Поддерживаются SVF, LP, лестничные, полосовые и высокочастотные фильтры, паттерны cutoff и громкости, карты XY и синхронизированный с темпом LFO панорамы.'));
      }
      if(effect.type==='distructor')for(const [i,m] of effect.modules.entries()){
        grid.append(node('strong',`${i+1} · ${m.algorithm}`));control(m,'inputGain','Input',0,2,.01);control(m,'outputGain','Output',0,2,.01);control(m,'mix','Mix',0,1,.01);
        if(m.algorithm==='softClipper'){control(m,'knee','Knee',0,127/128,.001);control(m,'postGain','Post gain',0,12,.01);}
      }
      if(effect.type==='multibandCompressor'){
        control(effect,'masterGain','Master gain',0,3,.01);choice(effect,'filterMode','Filter type',[['iir','IIR'],['fir','Linear phase FIR']]);
        control(effect,'lowFrequency','Low upper · Hz',20,effect.highFrequency,1);control(effect,'highFrequency','High lower · Hz',effect.lowFrequency,20000,1);
        control(effect,'midLowFrequency','Mid lower · Hz',20,effect.midHighFrequency,1);control(effect,'midHighFrequency','Mid upper · Hz',effect.midLowFrequency,20000,1);
        for(const [i,b] of effect.bands.entries()){grid.append(node('strong',['HIGH','MID','LOW'][i]));choice(b,'mode','Band mode',[['active','Active'],['muted','Mute'],['bypass','Bypass']]);control(b,'gain','Gain',0,7,.01);control(b,'threshold','Threshold · dB',-60,0,.1);control(b,'ratio','Ratio',1,40,.1);control(b,'attack','Attack · seconds',.0001,.1,.0001);control(b,'release','Release · seconds',.01,1,.001);control(b,'knee','Knee · dB',0,24,.1);}
      }
      if(NIGHT_FX_TYPES.has(effect.type)){
        for(const [key,[label,min,max,step]] of Object.entries(NIGHT_FX_CONTROLS[effect.type])){
          if(effect.type==='reeverb2'&&key==='predelay'&&effect.predelayTempo)continue;
          control(effect,key,label,min,max,step);
        }
        if(effect.type==='reeverb2'){
          const tempo=node('input');tempo.type='checkbox';tempo.checked=effect.predelayTempo===true;
          tempo.setAttribute('aria-label',`Reverb tempo sync Insert ${insert.id}`);
          tempo.onchange=()=>{snapshot();const beatTempo=Number.isFinite(bpm)&&bpm>0?bpm:120;
            if(tempo.checked)effect.predelayBeats=Math.max(0,Math.min(64,effect.predelay*beatTempo/60));
            else effect.predelay=Math.min(2,(effect.predelayBeats||0)*60/beatTempo);
            effect.predelayTempo=tempo.checked;liveChanged();refresh();};
          const label=node('label');label.append(tempo,node('span',' Predelay tempo sync'));grid.append(label);
          if(effect.predelayTempo){control(effect,'predelayBeats','Predelay · beats',0,64,1/64);
            root.append(node('p','Predelay следует темпу проекта и его автоматизации; максимальная задержка 2 с.'));}
        }
        if(effect.type==='maximus'){
          const option=(key,label,values,rebuild=false)=>{
            const group=node('label'),select=node('select');select.setAttribute('aria-label',`Multiband ${label} Insert ${insert.id}`);
            for(const [value,text] of values){const o=node('option',text);o.value=String(value);select.append(o);}select.value=String(effect[key]);
            select.onchange=()=>{snapshot();effect[key]=key==='linearPhase'||key==='masterMidMode'?select.value==='true':Number(select.value);if(rebuild)changed();else liveChanged();};group.append(node('span',label),select);grid.append(group);
          };
          option('oversampling','Oversampling',[[1,'1×'],[2,'2×'],[4,'4×'],[8,'8×']],true);
          option('linearPhase','Crossover',[[false,'IIR'],[true,'Linear phase FIR']],true);
          option('crossoverLowSlopeDb','LOW slope',[[12,'12 dB/oct'],[24,'24 dB/oct']]);
          option('crossoverHighSlopeDb','HIGH slope',[[12,'12 dB/oct'],[24,'24 dB/oct']]);
          option('masterMidMode','Master MID',[[false,'Off'],[true,'Mid controls full band']]);
          control(effect,'lookaheadMs','Band lookahead · ms',0,100,.1);control(effect,'masterLookaheadMs','Master lookahead · ms',0,100,.1);
          const bands=[...effect.bands,effect.master];
          bands.forEach((band,i)=>{
            const timingToggles={},manualTiming=key=>{band[key]=false;if(timingToggles[key])timingToggles[key].checked=false;};
            grid.append(node('strong',['LOW','MID','HIGH','MASTER'][i]));
            const mode=node('select');mode.setAttribute('aria-label',`Multiband ${i} mode Insert ${insert.id}`);
            for(const value of ['on','compOff','muted','off']){const o=node('option',value);o.value=value;mode.append(o);}mode.value=band.mode;
            mode.onchange=()=>{snapshot();band.mode=mode.value;band.enabled=mode.value!=='off';band.muted=mode.value==='muted';band.compressionEnabled=mode.value==='on';liveChanged();};grid.append(mode);
            control(band,'preGainDb','Pre dB',-60,36,.1);control(band,'postGainDb','Post dB',-60,36,.1);
            const detector=node('select');detector.setAttribute('aria-label',`Multiband ${i} detector Insert ${insert.id}`);
            for(const value of ['peak','rms']){const o=node('option',value.toUpperCase());o.value=value;detector.append(o);}detector.value=band.detectorMode;
            detector.onchange=()=>{snapshot();band.detectorMode=detector.value;liveChanged();};grid.append(detector);
            control(band,'sustainMs','Sustain / detector window ms',0,1000,1);
            control(band,'attackMs','Attack ms',0,1000,.1,()=>manualTiming('attackDefault'));
            control(band,'releaseMs','Release ms',0,4000,1,()=>manualTiming('releaseDefault'));
            control(band,'release2Ms','Release 2 ms',0,4000,1);
            control(band,'attackOrder','Attack / Release order',1,8,1);control(band,'releaseOrder','Release 2 order',1,8,1);
            for(const [key,label] of [['attackDefault','Attack Default (LMH delay)'],['releaseDefault','Release Default (derived)']]){
              if(key==='attackDefault'&&i===3)continue;
              const box=node('input');box.type='checkbox';box.checked=band[key];box.setAttribute('aria-label',`Multiband ${i} ${key} Insert ${insert.id}`);
              timingToggles[key]=box;
              box.onchange=()=>{snapshot();band[key]=box.checked;liveChanged();};const group=node('label');group.append(box,node('span',label));grid.append(group);
            }
            control(band,'saturation','Saturation',-1,1,.01);control(band,'stereoSeparation','Stereo separation',-1,1,.01);
            grid.append(node('span',`Кривая: ${band.curve.length} точек · ${band.curveSpace==='fl-log3'?'импортированная логарифмическая шкала':'амплитуда'}`));
          });
        }
        root.append(node('p','Параметры сохранения прочитаны; алгоритм Meat Loops независимый и приближённый. Совпадение с оригинальным DSP не измерено.'));
      }
      if(effect.type==='sidechainCompressor'){
        const source=node('select');source.setAttribute('aria-label',`Источник sidechain Insert ${insert.id}`);
        const self=node('option','Собственный сигнал');self.value='';source.append(self);
        for(const i of mixer.inserts)if(i.id!==insert.id&&i.routes?.some(r=>r.to===insert.id)){const option=node('option',`${i.id} · ${i.name}`);option.value=i.id;source.append(option);}source.value=effect.sidechainFrom??'';
        source.onchange=()=>{snapshot();effect.sidechainFrom=source.value===''?null:Number(source.value);changed();};grid.append(source);
        const detector=node('select');detector.setAttribute('aria-label',`Детектор компрессора Insert ${insert.id}`);for(const value of ['peak','rms']){const option=node('option',value.toUpperCase());option.value=value;detector.append(option);}detector.value=effect.detectorMode||'peak';detector.onchange=()=>{snapshot();effect.detectorMode=detector.value;changed();};grid.append(detector);
        control(effect,'threshold','Threshold dB',-120,0,.1);control(effect,'ratio','Ratio',1,40,.1);control(effect,'knee','Knee dB',0,48,.1);
        control(effect,'attack','Attack seconds',0,2,.001);control(effect,'release','Release seconds',.001,10,.001);control(effect,'makeup','Makeup dB',-120,24,.1);control(effect,'ceiling','Ceiling',.000001,8,.01);
        control(effect,'lookahead','Lookahead seconds',0,.1,.0001);control(effect,'sustain','RMS window seconds',0,1,.001);
        control(effect,'limiterRelease','Limiter release seconds',.001,10,.001);control(effect,'limiterSustain','Limiter sustain seconds',0,1,.001);
        control(effect,'gateThreshold','Gate threshold dB',-120,0,.1);control(effect,'gateFloor','Gate floor',0,1,.01);control(effect,'gateRelease','Gate release seconds',.001,10,.001);control(effect,'saturationThreshold','Saturation threshold',.000001,8,.01);
        root.append(node('p','Независимые RMS/peak COMP, peak LIMIT с lookahead, gate и saturation. PDC выравнивает задержки. Шкалы импортированных ratio/времён и совпадение с DSP FL пока не подтверждены.'));
      }
      if(effect.type==='grossMotion'){
        root.append(node('p',`Time: ${effect.timeEnvelope.name} · Volume: ${effect.volumeEnvelope.name}`));
        control(effect,'attackMs','Attack, мс',0,500,.01);
        control(effect,'releaseMs','Release, мс',0,1000,.01);
        root.append(node('p','Смягчение скачков позиции и огибающая громкости исполняются. Интерполяция и перемотка приближённые.'));
      }
      if(effect.type==='parametricEQ')control(effect,'outputGainDb','Output dB',-36,36,.1,()=>{delete effect.outputMuted;});
      if(effect.type==='parametricEQ')for(const [index,band] of effect.bands.entries()){
        const active=node('input');active.type='checkbox';active.checked=band.enabled;active.setAttribute('aria-label',`Band ${index+1} включена Insert ${insert.id}`);active.onchange=()=>{snapshot();band.enabled=active.checked;if(band.enabled&&band.type==='disabled')band.type='peaking';changed();refresh();};const bandToggle=node('label');bandToggle.append(active,node('span',` Band ${index+1} · ${band.type}`));grid.append(bandToggle);
        if(!band.enabled)continue;
        const type=node('select');type.setAttribute('aria-label',`Band ${index+1} тип фильтра Insert ${insert.id}`);
        for(const value of ['highpass','lowpass','peaking','lowshelf','highshelf','bandpass','notch']){const option=node('option',value);option.value=value;type.append(option);}type.value=band.type;
        type.onchange=()=>{snapshot();band.type=type.value;changed();refresh();};grid.append(type);
        if(['highpass','lowpass'].includes(band.type)){
          const order=node('select');order.setAttribute('aria-label',`Band ${index+1} порядок Insert ${insert.id}`);
          for(const value of [2,4,6,8]){const option=node('option',`${value*6} dB/oct`);option.value=value;order.append(option);}order.value=band.order||2;
          order.onchange=()=>{snapshot();band.order=Number(order.value);changed();refresh();};grid.append(order);
        }
        control(band,'frequency',`Band ${index+1} ${band.type} Hz`,20,20000,1);
        control(band,'q',`Band ${index+1} Q`,.1,20,.01,()=>{if(band.qMode==='peq2Shelf')delete band.qMode;});
        if(!['highpass','lowpass'].includes(band.type))control(band,'gainDb',`Band ${index+1} dB`,-24,24,.1);
      }
    }
  }
}
