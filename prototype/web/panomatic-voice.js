import {normalizePanomatic} from './panomatic-dsp.js';
export function createPanomatic(context,effect){
  const p=normalizePanomatic(effect);if(!p)throw new TypeError('Unsupported PanOMatic profile');
  const processor=new AudioWorkletNode(context,'vital-panomatic',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}});
  const processorErrors=[];
  processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'panomatic',message:String(data.message)});};
  processor.addEventListener('processorerror',()=>processorErrors.push({type:'panomatic',message:'PanOMatic processorerror'}));
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:0,
    resetState(timeSeconds=0){if(!disposed)processor.port.postMessage({type:'seek',timeSeconds});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
