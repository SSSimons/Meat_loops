import {normalizePeakController} from './peak-controller-dsp.js';
export function createPeakController(context,effect){
  const p=normalizePeakController(effect);if(!p)throw new TypeError('Unsupported Peak Controller profile');
  const processor=new AudioWorkletNode(context,'vital-peak-controller',{numberOfInputs:1,numberOfOutputs:2,outputChannelCount:[2,1],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}});
  const processorErrors=[];processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'peakController',message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:'peakController',message:e.message||'processorerror'}));
  const controllerOutputs=(p.controllerLinks||[]).filter(link=>link.output===1&&link.formula==='1-Input'&&link.target?.scope==='insert'&&link.target.parameter==='volume')
    .map(link=>({...link,node:processor,output:1}));let disposed=false;
  return {input:processor,output:processor,nodes:[processor],latencySamples:0,processorErrors,controllerOutputs,transports:[processor],
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
