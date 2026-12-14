import {normalizeDelay2} from './delay2-dsp.js';
import {DELAY2_FIELDS} from './classic-fx-controls.js';
export function createDelay2(context,effect){
  const p=normalizeDelay2(effect);if(!p)throw new TypeError('Unsupported Delay 2 state');
  const processor=new AudioWorkletNode(context,'vital-delay2',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'delay2',message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:'delay2',message:e.message||'processorerror'}));let disposed=false;
  for(const name of [...DELAY2_FIELDS,'bpm'])processor.parameters.get(name).value=p[name];
  const patcherParameters=DELAY2_FIELDS.map(name=>({name,param:processor.parameters.get(name),read:e=>e[name]}));
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:0,patcherParameters,transports:[processor],resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
