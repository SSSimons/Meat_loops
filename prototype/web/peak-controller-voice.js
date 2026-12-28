import {normalizePeakController} from './peak-controller-dsp.js';
export function createPeakController(context,effect){
  const p=normalizePeakController(effect);if(!p)throw new TypeError('Unsupported Peak Controller profile');
  const processorErrors=[],nodes=[];
  function make(lfoOnly,channels){
    const processor=new AudioWorkletNode(context,'vital-peak-controller',{numberOfInputs:lfoOnly?0:1,
      numberOfOutputs:channels.length,outputChannelCount:channels,channelCount:2,channelCountMode:'explicit',
      channelInterpretation:'speakers',processorOptions:{effect:p,lfoOnly}});
    processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'peakController',message:String(data.message)});};
    processor.addEventListener('processorerror',e=>processorErrors.push({type:'peakController',message:e.message||'processorerror'}));
    nodes.push(processor);
    return processor;
  }
  const rawPeak=p.controllerLinks.some(l=>l.output===1&&l.target.scope==='effect');
  const processor=make(false,rawPeak?[2,1,1]:[2,1]);
  // The transport can drive an earlier slot on this same insert without an audio cycle.
  const lfo=p.controllerLinks.some(l=>l.output===2)?make(true,[1]):null;
  const controllerOutputs=p.controllerLinks.map(link=>({...link,node:link.output===2?lfo:processor,
    output:link.output===2?0:link.target.scope==='insert'?1:2}));
  let disposed=false;
  return {input:processor,output:processor,nodes,latencySamples:0,processorErrors,controllerOutputs,transports:nodes,
    resetState(){if(!disposed)for(const n of nodes)n.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;for(const n of nodes){n.port.postMessage({type:'dispose'});n.disconnect();}}};
}
