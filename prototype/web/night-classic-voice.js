import {emphasisLatencySamples} from './emphasis-dsp.js';

export function createNightClassic(context,effect){
  const processor=new AudioWorkletNode(context,'vital-night-classic',{
    numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',processorOptions:{effect},
  });
  const processorErrors=[];
  processor.port.onmessage=({data})=>{
    if(data?.type==='dsp-error')processorErrors.push({type:effect.type,message:String(data.message)});
  };
  processor.addEventListener('processorerror',error=>{
    processorErrors.push({type:effect.type,message:error.message||'processorerror'});
  });
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,
    latencySamples:effect.type==='emphasis'?emphasisLatencySamples(effect,context.sampleRate):0,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){
      if(disposed)return;
      disposed=true;
      processor.port.postMessage({type:'dispose'});
      processor.disconnect();
    },
  };
}

