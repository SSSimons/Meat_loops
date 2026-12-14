import {normalizeFastLP} from './fast-lp-dsp.js';
export function createFastLP(context,effect){
  const p=normalizeFastLP(effect);if(!p)throw new TypeError('Unsupported Fast LP profile');
  const processor=new AudioWorkletNode(context,'vital-fast-lp',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'fastLP',message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:'fastLP',message:e.message||'processorerror'}));
  const patcherParameters=['cutoff','resonance'].map(name=>{
    const param=processor.parameters.get(name);param.value=p[name];return {name,param,read:e=>e[name]};
  });let disposed=false;
  return {input:processor,output:processor,nodes:[processor],patcherParameters,latencySamples:0,processorErrors,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
