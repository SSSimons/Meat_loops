import {normalizeStrollEffect,strollEffectMemoryBytes} from './stroll-effects-dsp.js';
import {DELAY3_CONTROLS} from './delay3-color.js';
import {XY_TYPES,XY_CONTROLS,normalizeXY} from './effector-dsp.js';
export function createStrollEffect(context,effect){
  const xy=XY_TYPES.includes(effect.type),normalize=xy?normalizeXY:normalizeStrollEffect;
  const p=normalize(effect);if(!p)throw new TypeError('Unsupported Stroll effect');
  if(!xy)strollEffectMemoryBytes(p,context.sampleRate);
  const processor=new AudioWorkletNode(context,xy?'ml-effector-xy':p.type==='delay3'?'vital-delay3':'vital-stroll-effects',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}});
  const processorErrors=[];processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:p.type,message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:p.type,message:e.message||'processorerror'}));
  const fields=xy?XY_CONTROLS:p.type==='delay3'?DELAY3_CONTROLS:{};
  const patcherParameters=Object.keys(fields).map(name=>{const param=processor.parameters.get(name);param.value=p[name];return {name,param,read:e=>normalize(e)[name]};});
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:0,patcherParameters,
    transports:p.type==='effectorTrans'||(xy&&(p.modX!==.5||p.modY!==.5))?[processor]:[],
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
