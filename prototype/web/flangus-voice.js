// Browser adapter only; the caller owns the context and physical device policy.
import {normalizeFlangus,FLANGUS_CONTROLS,flangusMemoryBytes} from './flangus-dsp.js';
export function createFlangus(context,effect,{dynamic=false}={}){
  const p=normalizeFlangus(effect);if(!p)throw new Error('Unsupported Flangus controls');
  flangusMemoryBytes(p,context.sampleRate);
  const processor=new AudioWorkletNode(context,'vital-flangus',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
    channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p,dynamicControls:dynamic}});
  const patcherParameters=[];
  if(dynamic)for(const name of Object.keys(FLANGUS_CONTROLS)){
    const param=processor.parameters.get(name);param.value=p[name];patcherParameters.push({name,param,read:e=>e[name]});
  }
  const processorErrors=[];
  processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'flangus',message:String(data.message||'Flangus error')});};
  processor.addEventListener('processorerror',event=>processorErrors.push({type:'flangus',message:event.message||'Flangus processorerror'}));
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],patcherParameters,processorErrors,latencySamples:0,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
