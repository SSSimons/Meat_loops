import {normalizeVintageChorus} from './vintage-chorus-dsp.js';
export function createVintageChorus(context,effect){
  const p=normalizeVintageChorus(effect);if(!p)throw new TypeError('Unsupported Vintage Chorus');
  const node=new AudioWorkletNode(context,'vital-vintage-chorus',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  node.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'vintagechorus',message:String(data.message)});};
  node.addEventListener('processorerror',event=>processorErrors.push({type:'vintagechorus',message:event.message||'Vintage Chorus processorerror'}));let disposed=false;
  return {input:node,output:node,nodes:[node],processorErrors,latencySamples:0,patcherParameters:[],
    resetState(){if(!disposed)node.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;node.port.postMessage({type:'dispose'});node.disconnect();}};
}
