import {normalizeSytrusPatch} from './sytrus-dsp.js';

const pending=new WeakMap(),prepared=new WeakSet();
const finite=(value,fallback,min,max)=>Number.isFinite(Number(value))?Math.max(min,Math.min(max,Number(value))):fallback;
export function prepareSytrus(context){
  if(!context.audioWorklet||typeof globalThis.AudioWorkletNode!=='function')return Promise.resolve(false);
  if(!pending.has(context))pending.set(context,context.audioWorklet.addModule(new URL('./sytrus-worklet.js',import.meta.url)).then(()=>{prepared.add(context);return true;}).catch(error=>{pending.delete(context);throw error;}));
  return pending.get(context);
}
export const hasSytrus=context=>prepared.has(context);

function curve(amount){
  const result=new Float32Array(1025),drive=1+amount*14,normal=Math.tanh(drive);
  for(let i=0;i<result.length;i++){const x=i*2/(result.length-1)-1;result[i]=amount?Math.tanh(drive*x)/normal:x;}
  return result;
}
/** Worklet instrument; decoded envelopes always remain part of the patch. */
export function createSytrusVoice(context,patch,event,when,gateDuration,destination,options={}){
  if(!hasSytrus(context))throw new Error('Six-operator synthesis requires await prepareSytrus(context) and AudioWorklet.');
  when=Math.max(context.currentTime||0,finite(when,context.currentTime||0,0,1e8));
  const fine=(finite(event?.finePitch,120,0,240)-120)*10+finite(options.pitchCents,0,-9600,9600);
  const normalized=normalizeSytrusPatch(patch),node=new AudioWorkletNode(context,'vital-sytrus',{
    numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{patch:normalized,
      imageSpectra:patch.imageSpectra,
      event:{key:finite(event?.key,60,0,131),velocity:finite(event?.velocity,100,0,128),noiseSeed:event?.tick,
        noteStartSeconds:options.noteStartSeconds,startCents:fine+finite(options.params?.octave,0,-3,3)*1200},
      startFrame:Math.round(when*context.sampleRate),elapsed:finite(options.elapsed,0,0,7200),gateDuration:finite(gateDuration,.25,.001,7200)}});
  const filter=context.createBiquadFilter(),shaper=context.createWaveShaper();filter.type='lowpass';shaper.oversample='none';
  const pitch=node.parameters.get('pitch');options.pitchSource?.connect(pitch);
  let disposed=false,ended=false,initialized=false,topology='',patchSignature=JSON.stringify(normalized),params={cutoff:20000,resonance:.1,drive:0,octave:0,gain:1,...options.params};
  const set=(param,value,at)=>{if(initialized&&param.setTargetAtTime)param.setTargetAtTime(value,at,.005);else param.setValueAtTime(value,at);};
  function update(value={},at=context.currentTime||when){
    if(disposed)return;at=Math.max(when,finite(at,when,0,1e8));
    if(value.sytrusPatch){
      const next=normalizeSytrusPatch(value.sytrusPatch),signature=JSON.stringify(next);
      if(signature!==patchSignature){node.port.postMessage({type:'patch',patch:next});patchSignature=signature;}
    }
    const oldDrive=params.drive;params={...params,...value};
    set(filter.frequency,finite(params.cutoff,20000,30,Math.min(20000,context.sampleRate*.49)),at);
    set(filter.Q,finite(params.resonance,.1,.1,18),at);
    set(pitch,fine+finite(params.octave,0,-3,3)*1200,at);
    set(node.parameters.get('gain'),finite(params.gain,1,0,4),at);
    if(oldDrive!==params.drive||!shaper.curve)shaper.curve=curve(finite(params.drive,0,0,1));
    const filtering=finite(params.cutoff,20000,30,20000)<19999||finite(params.resonance,.1,.1,18)>.10001;
    const shaping=finite(params.drive,0,0,1)>0,newTopology=`${filtering}:${shaping}`;
    if(topology!==newTopology){
      node.disconnect();filter.disconnect();shaper.disconnect();let output=node;
      if(filtering){output.connect(filter);output=filter;}if(shaping){output.connect(shaper);output=shaper;}
      output.connect(destination);topology=newTopology;
    }
    initialized=true;
  }
  function dispose(){if(disposed)return;disposed=true;node.port.postMessage({type:'dispose'});node.disconnect();filter.disconnect();shaper.disconnect();try{options.pitchSource?.disconnect(pitch);}catch{}}
  function finish(){if(ended)return;ended=true;dispose();node.dispatchEvent(new Event('ended'));options.onEnded?.();}
  function stop(at=context.currentTime||when){if(!disposed)node.port.postMessage({type:'stop',frame:Math.round(Math.max(0,finite(at,context.currentTime||when,0,1e8))*context.sampleRate)});}
  node.port.onmessage=({data})=>{if(data?.type==='ended')finish();};
  node.addEventListener('processorerror',finish,{once:true});node.stop=stop;
  update(params,when);
  return {sources:[node],stop,stopAt:stop,update,dispose};
}
