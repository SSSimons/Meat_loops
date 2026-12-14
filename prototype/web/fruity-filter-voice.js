import {normalizeFruityFilter,FRUITY_FILTER_FIELDS} from './fruity-filter-dsp.js';
export function createFruityFilter(context,effect){
 const p=normalizeFruityFilter(effect),processor=new AudioWorkletNode(context,'vital-fruity-filter',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',processorOptions:{effect:p}}),processorErrors=[];
 processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'fruityFilter',message:String(data.message)});};
 processor.addEventListener('processorerror',e=>processorErrors.push({type:'fruityFilter',message:e.message||'processorerror'}));
 const patcherParameters=FRUITY_FILTER_FIELDS.map(name=>{const param=processor.parameters.get(name);param.value=p[name];return {name,param,read:e=>e[name]};});let disposed=false;
 return {input:processor,output:processor,nodes:[processor],processorErrors,patcherParameters,latencySamples:0,
  resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
  disconnect(){if(!disposed){disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}}};
}
