import {normalizeMultiband,multibandLatencySamples} from './multiband-compressor-dsp.js';
export function createMultibandCompressor(context,effect){
 const p=normalizeMultiband(effect),processor=new AudioWorkletNode(context,'vital-multiband-compressor',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',processorOptions:{effect:p}}),processorErrors=[];
 processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'multibandCompressor',message:String(data.message)});};
 processor.addEventListener('processorerror',e=>processorErrors.push({type:'multibandCompressor',message:e.message||'processorerror'}));let disposed=false;
 return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:multibandLatencySamples(p,context.sampleRate),
  resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
  disconnect(){if(!disposed){disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}}};
}
