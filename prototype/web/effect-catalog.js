import {normalizeMasterEffects} from './master-effects.js';
const entry=(id,name,category,description,preset={})=>({id,name,category,description,preset});
export const EFFECT_CATALOG=[
 entry('pitcher','Pitcher · Auto pitch','Высота тона','Автокоррекция по разрешённым нотам'),
 entry('lovePhilter','Love Philter · Banks','Эквалайзеры и фильтры','SVF-банки, паттерны громкости и XY-карты выхода'),
 entry('parametricEQ','Parametric EQ','Эквалайзеры и фильтры','Семь полос эквалайзера',{outputGainDb:0,bands:[63,125,250,500,1000,4000,10000].map(frequency=>({type:'peaking',enabled:true,frequency,q:Math.SQRT1_2,gainDb:0,order:2}))}),
 entry('fruityFilter','Filter','Эквалайзеры и фильтры','Low / band / high pass',{cutoff:.65}),
 entry('fastLP','Fast LP','Эквалайзеры и фильтры','Лёгкий резонансный low pass',{cutoff:.8,resonance:.1}),
 entry('bassBoost','Bass Boost','Эквалайзеры и фильтры','Усиление низких частот'),
 entry('frequencyShifter','Frequency Shifter','Эквалайзеры и фильтры','Сдвиг спектра и обратная связь'),
 entry('frequencySplitter','Frequency Splitter','Эквалайзеры и фильтры','Разделение частотных полос'),
 entry('sidechainCompressor','Compressor / Limiter','Динамика','Компрессор, limiter и gate',{threshold:-18,ratio:4,knee:6,attack:.003,release:.15,ceiling:1,lookahead:.003}),
 entry('maximus','Multiband · Maximus','Динамика','Многополосная динамика и кривые'),
 entry('multibandCompressor','Multiband Compressor','Динамика','Три компрессора и четыре границы полос',{filterMode:'iir',limiter:false,masterGain:1,lowFrequency:200,midLowFrequency:200,midHighFrequency:5000,highFrequency:5000,bands:Array.from({length:3},()=>({mode:'active',gain:1,threshold:-18,ratio:2,attack:.01,release:.1,knee:6}))}),
 entry('transientProcessor','Transient Processor','Динамика','Управление атакой и затуханием'),
 entry('softClipper','Soft Clipper','Искажение','Мягкое ограничение пиков'),
 entry('fastDist','Fast Dist','Искажение','Кривые A/B и pre/post усиление'),
 entry('effectorCrusher','Effector · Crusher','Искажение','Sample hold / bit depth',{x:.3,y:.2}),
 entry('effectorVowel','Effector · Vowel','Модуляция и стерео','Formant XY',{x:.35,y:.45,mix:.25}),
 entry('effectorTrans','Effector · TRANS','Динамика','Trancer',{releaseControl:.4,depth:.5,rateControl:.625}),
 entry('effectorReverb','Effector · Reverb','Пространство и задержка','Stereo tank',{x:.6,y:.45,mix:.2}),
 entry('bloodOverdrive','Blood Overdrive','Искажение','Насыщение и окраска'),
 entry('distructor','Distructor','Искажение','Многоступенчатая обработка',{order:[0,1,2,3],modules:Array.from({length:4},(_,i)=>({algorithm:i===0?'softClipper':'bypass',enabled:true,inputGain:1,outputGain:1,mix:1,oversamplingSelector:0,knee:.8,postGain:1}))}),
 entry('waveshaper','WaveShaper','Искажение','Передаточная кривая',{preGain:1,mix:1,postGain:1,oversample:2,points:[{x:0,y:0,tension:0},{x:.5,y:.75,tension:0},{x:1,y:1,tension:0}]}),
 entry('reeverb2','Reeverb 2','Пространство и задержка','Реверберация'),
 entry('luxeVerb','LuxeVerb','Пространство и задержка','Реверберация с модуляцией'),
 entry('delay2','Delay 2','Пространство и задержка','Стереозадержка в темп',{inputPan:0,inputGain:.5,dryGain:1,feedback:.35,delayBeats:1,stereoOffset:0,delayMode:0,cutoff:.8,bpm:120}),
 entry('delay3','Delay 3','Пространство и задержка','Модулируемая задержка',{feedback:.35,wetGain:.35}),
 entry('delayBank','Fruity Delay Bank','Пространство и задержка','Цепочка стереоэхо с фильтрами',{
   dryLevel:1,wetLevel:.65,inputLevel:1,feedbackLevel:1,oversample:false,
   banks:[{index:0,inputPan:0,inputGain:1,feedbackPan:0,feedback:.5,separation:0,outputPan:0,outputGain:1,nextGain:0,
     tempoSync:true,delayBeats:.75,delaySeconds:.375,stereoOffset:0,delayMode:1,leaveFirst:true,postFilter:false,
     inputFilter:{kind:0,stages:1,cutoff:.5,resonance:.26},feedbackFilter:{kind:0,stages:1,cutoff:.5,resonance:.26}}]}),
 entry('flangus','Flangus','Модуляция и стерео','Многоголосый chorus'),
 entry('hyperchorus','Hyper Chorus','Модуляция и стерео','Широкий модулируемый chorus',{lines:4,delay:.3,feedback:.5,modRate:.3,modAmount:.4,movement:.2,movementRate:.2,mix:.4,phaseDifference:.5,lowPassHz:16000,highPassHz:120}),
 entry('vintagechorus','Vintage Chorus','Модуляция и стерео','Винтажный chorus',{profile:'vintage-chorus-v1',mode:0,waveform:0,speed:.3,phaseDifference:.5,time1:.3,time2:.5,mix:.4,feedback:.2,highPass:.1,gain:0,noise:0,startPhase:0,linked:true,mono:false,invertWet:false,noiseGate:true,tempoSync:false}),
 entry('vintagephaser','Vintage Phaser','Модуляция и стерео','Фазовая модуляция',{profile:'vintagephaser-v3-independent-engine1',feedback:.3,speed:.3,startPhase:0,phaseDifference:.5,mix:.5,color:.2,rate1:.3,rate2:.3,depthScale:.5,depthPullDown:.5,minimumRaw:12800,maximumRaw:128000,manualRaw:64000,colorFrequencyRaw:100000,inputHighPassRaw:2000,feedbackHighPassRaw:2000,driveRaw:5000,tension:0,waveform:0,manual:false,mono:false,invertFeedback:false}),
 entry('fruityPhaser','Phaser','Модуляция и стерео','Каскад фазовых фильтров'),
 entry('spreader','Spreader','Модуляция и стерео','Расширение стерео'),
 entry('panomatic','PanOMatic','Модуляция и стерео','Панорама и LFO'),
 entry('stereoShaper','Stereo Shaper','Модуляция и стерео','Стереоматрица, задержка и фаза',{matrix:[1,0,0,1],delaySeconds:0,delayChannel:0,postMatrix:false}),
];
export function catalogEffects(query='',category='',translate=s=>s){
 const words=String(query).toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
 return EFFECT_CATALOG.filter(e=>(!category||e.category===category)&&words.every(w=>(e.name+' '+e.description+' '+e.id+' '+translate(e.description)+' '+translate(e.category)).toLocaleLowerCase().includes(w)));
}
export function createCatalogEffect(id,bpm=120){
 const item=EFFECT_CATALOG.find(e=>e.id===id);if(!item)throw new Error('Эффект отсутствует в каталоге.');
 const e=normalizeMasterEffects([{...structuredClone(item.preset),type:id,name:item.name,sourcePlugin:item.name,enabled:true,wet:1,...(['delay2','delay3','delayBank'].includes(id)||id.startsWith('effector')?{bpm}:{})}])[0];
 if(e.type!==id)throw new Error('Настройки эффекта не поддерживаются.');
 e.limitations ||= ['Независимая обработка; точное совпадение с DSP FL Studio не подтверждено.'];return e;
}
export function addCatalogEffect(insert,id,bpm=120){
 return appendEffect(insert,createCatalogEffect(id,bpm));
}
export function appendEffect(insert,preset){
 const effects=insert.effects||[];if(effects.length>=32)throw new Error('На этом канале уже 32 эффекта.');freezeSlots(effects);
 const used=new Set(effects.map((e,i)=>e.slot??i));let slot=0;while(used.has(slot))slot++;
 if(slot>=32)throw new Error('Нет свободного слота эффекта.');
 const e={...preset,slot};insert.effects=[...effects,e];return e;
}
export function moveEffect(insert,effect,delta){
 const at=insert.effects?.indexOf(effect),to=at+delta;if(!Number.isInteger(at)||at<0||![-1,1].includes(delta)||to<0||to>=insert.effects.length)return false;
 freezeSlots(insert.effects);
 [insert.effects[at],insert.effects[to]]=[insert.effects[to],insert.effects[at]];return true;
}
export function removeProjectEffect(project,insert,effect){
 freezeSlots(insert.effects);
 const slot=effect.slot??insert.effects.indexOf(effect);insert.effects=insert.effects.filter(e=>e!==effect);
 const matches=t=>t?.scope==='effect'&&t.id===insert.id&&t.slot===slot;
 for(const lane of project.automation||[])for(const link of lane.links||[])if(matches(link.target)){link.removedTarget=link.target;link.target=null;link.supported=false;}
 for(const p of project.patterns||[])for(const lane of p.automation||[])if(matches(lane.target)){lane.removedTarget=lane.target;lane.target=null;lane.enabled=false;}
}
function freezeSlots(effects){
 const used=new Set(effects.filter(e=>Number.isInteger(e.slot)).map(e=>e.slot));
 effects.forEach((e,i)=>{if(Number.isInteger(e.slot))return;let slot=i;while(used.has(slot))slot++;e.slot=slot;used.add(slot);});
}
