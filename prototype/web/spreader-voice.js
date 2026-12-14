import {normalizeSpreader,spreaderMemoryBytes} from './spreader-dsp.js';
export function createSpreader(context,effect){
  const p=normalizeSpreader(effect);if(!p)throw new TypeError('Unsupported Spreader profile');
  spreaderMemoryBytes(p,context.sampleRate);
  const processor=new AudioWorkletNode(context,'vital-spreader',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}});
  const processorErrors=[];
  processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'spreader',message:String(data.message)});};
  processor.addEventListener('processorerror',()=>processorErrors.push({type:'spreader',message:'Spreader processorerror'}));
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:0,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
