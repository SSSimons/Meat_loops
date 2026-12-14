const pending=new WeakMap(),prepared=new WeakSet();
export function prepareWaveTraveller(context){
  if(!context.audioWorklet||typeof globalThis.AudioWorkletNode!=='function')return Promise.resolve(false);
  if(!pending.has(context))pending.set(context,context.audioWorklet.addModule(new URL('./wave-traveller-worklet.js',import.meta.url)).then(()=>{prepared.add(context);return true;}).catch(error=>{pending.delete(context);throw error;}));
  return pending.get(context);
}
export function createWaveTravellerVoice(context,buffer,patch,event,when,duration,destination,options={}){
  if(!prepared.has(context))throw new Error('Wave Traveller требует AudioWorklet через HTTPS или localhost.');
  const node=new AudioWorkletNode(context,'vital-wave-traveller',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{
    channels:Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i)),sourceRate:buffer.sampleRate,patch,bpm:options.bpm,
    startFrame:Math.round(when*context.sampleRate),elapsed:options.elapsed||0,gateDuration:duration+(options.elapsed||0)}});
  const pitch=node.parameters.get('pitch');pitch.value=((event.finePitch??120)-120)*10+(options.pitchCents||0);options.pitchSource?.connect(pitch);node.connect(destination);
  let ended=false;
  const finish=()=>{if(ended)return;ended=true;node.disconnect();try{options.pitchSource?.disconnect(pitch);}catch{}node.dispatchEvent(new Event('ended'));options.onEnded?.();};
  const stop=(at=context.currentTime)=>{if(!ended)node.port.postMessage({type:'stop',frame:Math.round(at*context.sampleRate)});};
  const release=(at=context.currentTime)=>{if(!ended)node.port.postMessage({type:'release',frame:Math.round(at*context.sampleRate)});};
  node.port.onmessage=({data})=>{if(data?.type==='ended')finish();};
  node.addEventListener('processorerror',()=>{options.onError?.('Wave Traveller DSP processor failed');finish();},{once:true});node.stop=stop;
  return {sources:[node],stop,stopAt:stop,release,update:()=>{}};
}
