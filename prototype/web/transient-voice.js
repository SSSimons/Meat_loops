import {normalizeTransient,TRANSIENT_FIELDS} from './transient-dsp.js';
export function createTransient(context,effect){
 const p=normalizeTransient(effect),processor=new AudioWorkletNode(context,'vital-transient',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',processorOptions:{effect:p}}),processorErrors=[];
 processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'transientProcessor',message:String(data.message)});};
 processor.addEventListener('processorerror',e=>processorErrors.push({type:'transientProcessor',message:e.message||'processorerror'}));
 const patcherParameters=TRANSIENT_FIELDS.map(name=>{const param=processor.parameters.get(name);param.value=p[name];return {name,param,read:e=>e[name]};});let disposed=false;
 return {input:processor,output:processor,nodes:[processor],processorErrors,patcherParameters,latencySamples:0,
  resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
  disconnect(){if(!disposed){disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}}};
}
