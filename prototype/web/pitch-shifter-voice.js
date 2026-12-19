import {normalizePitchShifter,pitchShifterLatencySamples} from './pitch-shifter-dsp.js';
export function createPitchShifter(context,effect){
  const p=normalizePitchShifter(effect);if(!p)throw new TypeError('Unsupported Pitch Shifter state');
  const processor=new AudioWorkletNode(context,'vital-pitch-shifter',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,
    channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  for(const name of ['pitchCents','mix','formantCents'])processor.parameters.get(name).value=p[name];
  const patcherParameters=['mix',p.engine==='granular'?'pitchCents':'formantCents'].map(name=>({name,param:processor.parameters.get(name),read:e=>e[name]}));
  processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'pitchShifter',message:String(data.message)});};
  processor.addEventListener('processorerror',e=>processorErrors.push({type:'pitchShifter',message:e.message||'processorerror'}));let disposed=false;
  return {input:processor,output:processor,nodes:[processor],processorErrors,latencySamples:pitchShifterLatencySamples(p,context.sampleRate),patcherParameters,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
