import {normalizeDistructor,distructorLatencySamples} from './distructor-dsp.js';
export function createDistructor(context,effect){
  const p=normalizeDistructor(effect);if(!p)throw new TypeError('Unsupported Distructor module chain');
  const processor=new AudioWorkletNode(context,'vital-distructor',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}});
  const processorErrors=[];processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'distructor',message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:'distructor',message:e.message||'processorerror'}));let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:distructorLatencySamples(p),patcherParameters:[],
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
