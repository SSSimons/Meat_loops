import {normalizeStereoShaper,stereoShaperMemoryBytes} from './stereo-shaper-dsp.js';
export function createStereoShaper(context,effect){
  const p=normalizeStereoShaper(effect);if(!p)throw new TypeError('Unsupported Stereo Shaper');stereoShaperMemoryBytes(p,context.sampleRate);
  const node=new AudioWorkletNode(context,'vital-stereo-shaper',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  node.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'stereoShaper',message:String(data.message)});};
  node.addEventListener('processorerror',event=>processorErrors.push({type:'stereoShaper',message:event.message||'Stereo Shaper processorerror'}));let disposed=false;
  return {input:node,output:node,nodes:[node],processorErrors,latencySamples:0,patcherParameters:[],
    resetState(){if(!disposed)node.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;node.port.postMessage({type:'dispose'});node.disconnect();}};
}
