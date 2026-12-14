import {normalizeStrollEffect,strollEffectMemoryBytes} from './stroll-effects-dsp.js';
import {DELAY3_CONTROLS} from './delay3-color.js';
export function createStrollEffect(context,effect){
  const p=normalizeStrollEffect(effect);if(!p)throw new TypeError('Unsupported Stroll effect');strollEffectMemoryBytes(p,context.sampleRate);
  const processor=new AudioWorkletNode(context,p.type==='delay3'?'vital-delay3':'vital-stroll-effects',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}});
  const processorErrors=[];processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:p.type,message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:p.type,message:e.message||'processorerror'}));
  const patcherParameters=p.type==='delay3'?Object.keys(DELAY3_CONTROLS).map(name=>{const param=processor.parameters.get(name);param.value=p[name];return {name,param,read:e=>normalizeStrollEffect(e)[name]};}):[];
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:0,patcherParameters,
    transports:p.type==='effectorTrans'?[processor]:[],
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
