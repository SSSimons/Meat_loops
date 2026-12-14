import {normalizeFastDist,FAST_DIST_FIELDS} from './fast-dist-dsp.js';
export function createFastDist(context,effect){
  const p=normalizeFastDist(effect),processor=new AudioWorkletNode(context,'vital-fast-dist',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',processorOptions:{effect:p}});
  const errors=[];processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')errors.push({type:'fastDist',message:String(data.message)});};
  processor.addEventListener('processorerror',e=>errors.push({type:'fastDist',message:e.message||'processorerror'}));
  const patcherParameters=FAST_DIST_FIELDS.map(name=>{const param=processor.parameters.get(name);param.value=p[name];return {name,param,read:e=>e[name]};});let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors:errors,patcherParameters,latencySamples:0,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(!disposed){disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}}};
}
