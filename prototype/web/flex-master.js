import {normalizeFlexPatch,flexProgramValues} from './flex-model.js';
import {createEffectChain} from './master-effects.js';
import {reverbTailSeconds} from './reverb-dsp.js';
import {flexLimiterSettings,flexOutputGain} from './flex-limiter.js';
import {hasDsp} from './dsp-context.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Decoded positions; frequency, Q and reverb laws below belong to Meat Loops.
export function flexMasterSettings(value,bpm=120){
  const normalized=normalizeFlexPatch(value),c={...normalized.controls},recovered=flexProgramValues(normalized);
  if(recovered)for(const r of recovered.program.fxMacroRoutes){
    const key=r.effect===7&&r.parameter===14?'reverbMix':r.effect===6&&r.parameter===24?'delayMix':null;
    if(key)c[key]=clamp((c[key]||0)+recovered.macros[r.macro-1]*r.amount,0,1);
  }
  const n=(key,fallback)=>c[key]??fallback;
  const beats=(1+Math.round(767*n('delayTime',0)))/48;
  const delay=clamp(beats*60/clamp(Number(bpm)||120,10,999),.001,8),feedback=clamp(n('delayFeedback',0)*1.25,0,.95);
  const enabled=n('delayEnabled',0)>=.5,mix=enabled?n('delayMix',0):0;
  const reverb={type:'reeverb2',dry:1,early:0,wetLevel:n('reverbEnabled',0)>=.5?n('reverbMix',0):0,
    decay:.1+8*n('reverbDecay',.5)**2,size:n('reverbSize',.5),damping:500+15000*n('reverbColor',.5),
    modulation:n('reverbModulation',0),modSpeed:n('reverbModSpeed',.5),diffusion:.8,wet:1,slot:0};
  const delayTail=mix?delay*(feedback?Math.ceil(Math.log(.001)/Math.log(feedback)):1):0;
  const type=Math.round(n('postFilterType',0)*31);
  const reducer=recovered?.program.source.layerReducer;
  const layerRate=reducer?clamp(reducer.base+reducer.amount*recovered.macros[reducer.macro-1],0,1):1;
  return {controls:c,beats,delay,feedback,mix,layerRate,mode:Math.round(n('delayType',0)*3),
    color:100+19000*n('delayColor',1)**2,postEnabled:n('postFilterEnabled',0)>=.5,
    postType:type,postHz:20*1000**n('postCutoff',1),postQ:.5+10*n('postResonance',0),
    outputGain:flexOutputGain(n('gain',1)),limiter:flexLimiterSettings(normalized),reverb,tailSeconds:Math.min(60,delayTail+(reverb.wetLevel?reverbTailSeconds(reverb):0))};
}
export function createFlexMaster(context,patch,destination,bpm=120){
  if(!hasDsp(context))throw new Error('Limiter Spectra требует AudioWorklet через HTTPS или localhost.');
  patch=normalizeFlexPatch(patch);
  const input=context.createGain(),output=context.createGain(),post=context.createBiquadFilter(),second=context.createBiquadFilter(),afterDelay=context.createGain();
  const postOut=context.createGain(),postDry=context.createGain(),postSingle=context.createGain(),postCascade=context.createGain();
  const delay=context.createDelay(8.01),wet=context.createGain(),split=context.createChannelSplitter(2),merge=context.createChannelMerger(2);
  const feedback=[context.createGain(),context.createGain()],color=[context.createBiquadFilter(),context.createBiquadFilter()];
  const nodes=[input,output,post,second,postOut,postDry,postSingle,postCascade,afterDelay,delay,wet,split,merge,...feedback,...color];
  const limiter=new AudioWorkletNode(context,'vital-spectra-limiter',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{patch}});
  const errors=[];limiter.port.onmessage=({data})=>{if(data?.type==='dsp-error')errors.push(data.message);};
  limiter.addEventListener('processorerror',event=>errors.push(event.message||'Spectra limiter processorerror'));
  const recovered=flexProgramValues(patch);
  const route=recovered?.program.fxMacroRoutes.find(r=>r.effect===9&&r.parameter===1&&r.mode===1&&
    r.macro===1&&r.curve===.5&&r.amount===1&&r.base===0);
  let filters=null,highpass=null,zoneDepth=0;
  if(route){
    filters=new AudioWorkletNode(context,'ml-spectra-filters',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
      processorOptions:{layerShape:recovered.program.source.layerShape,layerReducer:recovered.program.source.layerReducer}});
    filters.addEventListener('processorerror',event=>errors.push(event.message||'Spectra filter processorerror'));
    highpass=context.createConstantSource();
    highpass.offset.value=recovered.macros[route.macro-1];
    highpass.connect(filters.parameters.get('highpass'));
    highpass.start();
    zoneDepth=recovered.program.macroRoutes.find(r=>r.macro===route.macro&&r.zoneParameter===3)?.amount??0;
    input.connect(filters);
    nodes.push(filters,highpass);
  }
  const chain=createEffectChain(context,[flexMasterSettings(patch,bpm).reverb],limiter);limiter.connect(output);output.connect(destination);
  const beforePost=filters||input;
  beforePost.connect(postDry).connect(postOut);beforePost.connect(post);post.connect(postSingle).connect(postOut);post.connect(second).connect(postCascade).connect(postOut);
  postOut.connect(afterDelay);postOut.connect(delay);delay.connect(wet).connect(afterDelay);afterDelay.connect(chain.input);
  delay.connect(split);for(let c=0;c<2;c++){split.connect(feedback[c],c);feedback[c].connect(color[c]);color[c].type='lowpass';}merge.connect(delay);
  let settings,mode=-1,signature='',disposed=false;
  const set=(param,value)=>{if(!signature)param.value=value;else param.setTargetAtTime(value,context.currentTime,.01);};
  function update(value,tempo=bpm){
    if(disposed)return;value=normalizeFlexPatch(value);bpm=tempo;const next=flexMasterSettings(value,bpm),key=JSON.stringify({...next,controls:undefined});patch=value;if(key===signature)return;
    const wasSingleLow=settings?.postEnabled&&settings.postType===0;
    settings=next;
    // The selected Stroll Up types are 0/2 (LP6/LP12-alt). Web Audio LP12
    // approximates those shapes; 24dB variants use two stages. Others bypass.
    const singleLow=filters&&next.postEnabled&&next.postType===0;
    if(filters){
      set(filters.parameters.get('layerRate'),next.layerRate);
      const param=filters.parameters.get('lowpass'),target=singleLow?(next.controls.postCutoff??1):-1;
      // -1 is a bypass sentinel. Ramping through zero would sweep down to 20 Hz.
      if(signature&&!!wasSingleLow!==!!singleLow){
        param.cancelScheduledValues(context.currentTime);
        param.setValueAtTime(target,context.currentTime);
      }else set(param,target);
    }
    const supported=!singleLow&&next.postEnabled&&next.postType<=9,high=next.postType>=5;
    post.type=high?'highpass':'lowpass';second.type=post.type;
    const cutoff=supported?Math.min(context.sampleRate*.45,next.postHz):high?10:context.sampleRate*.499;
    set(post.frequency,cutoff);set(post.Q,supported?next.postQ:Math.SQRT1_2);
    const cascade=supported&&[3,4,8,9].includes(next.postType);
    set(postDry.gain,supported?0:1);set(postSingle.gain,supported&&!cascade?1:0);set(postCascade.gain,cascade?1:0);
    set(second.frequency,cascade?cutoff:high?10:context.sampleRate*.499);set(second.Q,cascade?next.postQ:Math.SQRT1_2);
    set(delay.delayTime,next.delay);set(wet.gain,next.mix);
    for(let c=0;c<2;c++){set(feedback[c].gain,next.feedback);set(color[c].frequency,Math.min(context.sampleRate*.45,next.color));}
    if(mode!==next.mode){for(const filter of color)filter.disconnect();for(let c=0;c<2;c++)color[c].connect(merge,0,next.mode===2?1-c:c);mode=next.mode;}
    chain.updateNightEffects([next.reverb]);set(output.gain,next.outputGain);limiter.port.postMessage({type:'patch',patch:value});signature=key;
  }
  update(patch,bpm);
  return {input,output,highpass,zoneDepth,get tailSeconds(){return settings.tailSeconds;},get latencySamples(){return flexLimiterSettings(patch,context.sampleRate).latencySamples;},get errors(){return [...errors,...chain.processorErrors.map(e=>e.message)];},update,
    scheduleTransport(clock,when,start,end){
      delay.delayTime.cancelScheduledValues(0);
      for(const tick of [start,...clock.changes.filter(t=>t>start&&t<end)])delay.delayTime.setValueAtTime(clamp(settings.beats*60/clock.bpmAt(tick),.001,8),when+clock.between(start,tick));
    },
    hold(now){const p=delay.delayTime;if(p.cancelAndHoldAtTime)p.cancelAndHoldAtTime(now);else{const v=p.value;p.cancelScheduledValues(0);p.setValueAtTime(v,now);}},
    resetState(){chain.resetState();filters?.port.postMessage({type:'seek'});limiter.port.postMessage({type:'seek'});},
    disconnect(){disposed=true;chain.disconnect();highpass?.stop();filters?.port.postMessage({type:'dispose'});limiter.port.postMessage({type:'dispose'});limiter.disconnect();for(const node of nodes)node.disconnect();}};
}
