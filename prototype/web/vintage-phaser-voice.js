import {normalizeVintagePhaser} from './vintage-phaser-dsp.js';
export function createVintagePhaser(context,effect){
  const p=normalizeVintagePhaser(effect);if(!p)throw new TypeError('Unsupported Vintage Phaser');
  const node=new AudioWorkletNode(context,'vital-vintage-phaser',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  node.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'vintagephaser',message:String(data.message)});};
  node.addEventListener('processorerror',event=>processorErrors.push({type:'vintagephaser',message:event.message||'Vintage Phaser processorerror'}));let disposed=false;
  return {input:node,output:node,nodes:[node],processorErrors,latencySamples:0,patcherParameters:[],
    resetState(){if(!disposed)node.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;node.port.postMessage({type:'dispose'});node.disconnect();}};
}
