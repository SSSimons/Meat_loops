import {normalizePitcher,pitcherLatencySamples} from './pitcher-dsp.js';
export function createPitcher(context,effect){const p=normalizePitcher(effect);if(!p)throw new TypeError('Unsupported Pitcher');
  const node=new AudioWorkletNode(context,'vital-pitcher',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{effect:p}}),processorErrors=[];
  for(const name of ['speed','fineCents','gender'])node.parameters.get(name).value=p[name];
  node.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:'pitcher',message:String(data.message)});};
  node.addEventListener('processorerror',()=>processorErrors.push({type:'pitcher',message:'Pitcher processorerror'}));let disposed=false;
  return {input:node,output:node,nodes:[node],processorErrors,latencySamples:pitcherLatencySamples(p,context.sampleRate),
    midiReceivers:p.midiPort==null?[]:[{port:p.midiPort,params:[0,1,2,3].map(i=>node.parameters.get('midiVoice'+i))}],
    patcherParameters:['speed','fineCents','gender'].map(name=>({name,param:node.parameters.get(name),read:e=>e[name]})),
    resetState(){if(!disposed)node.port.postMessage({type:'seek'});},disconnect(){if(disposed)return;disposed=true;node.port.postMessage({type:'dispose'});node.disconnect();}};
}
