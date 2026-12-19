import {BANK_LEVELS,normalizeDelayBank} from './delay-bank-dsp.js';
export function createDelayBank(context,effect){
  const p=normalizeDelayBank(effect);
  if(!p)throw new TypeError('Invalid Delay Bank profile');
  const processor=new AudioWorkletNode(context,'ml-delay-bank',{
    numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}
  });
  const processorErrors=[];
  processor.port.onmessage=({data})=>{
    if(data?.type==='dsp-error')processorErrors.push({type:'delayBank',message:String(data.message)});
  };
  processor.addEventListener('processorerror',e=>processorErrors.push({type:'delayBank',message:e.message||'processorerror'}));
  for(const name of [...BANK_LEVELS,'bpm'])processor.parameters.get(name).value=p[name];
  const patcherParameters=BANK_LEVELS.map(name=>({name,param:processor.parameters.get(name),read:e=>e[name]}));
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:0,patcherParameters,transports:[processor],
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(!disposed){disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}}};
}
