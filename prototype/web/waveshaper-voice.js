import {normalizeWaveShaper,waveShaperLatencySamples,waveShaperRawControls} from './waveshaper-dsp.js';
export function createWaveShaper(context,effect){
  const p=normalizeWaveShaper(effect);if(!p)throw new TypeError('Unsupported WaveShaper state');
  const node=new AudioWorkletNode(context,'vital-waveshaper',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  node.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'waveshaper',message:String(data.message)});};
  node.addEventListener('processorerror',event=>processorErrors.push({type:'waveshaper',message:event.message||'WaveShaper processorerror'}));
  const raw=waveShaperRawControls(p),patcherParameters=['preRaw','mixRaw','postRaw'].map((name,i)=>{const param=node.parameters.get(name);param.value=raw[i];return {name,param,read:e=>waveShaperRawControls(e)[i]};});
  let disposed=false;
  return {input:node,output:node,nodes:[node],processorErrors,latencySamples:waveShaperLatencySamples(p),patcherParameters,
    resetState(){if(!disposed)node.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;node.port.postMessage({type:'dispose'});node.disconnect();}};
}
