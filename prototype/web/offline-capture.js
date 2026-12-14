export async function createOfflineCapture(context,sink,{frames,skipFrames}){
 await context.audioWorklet.addModule(new URL('./export-tap-worklet.js',import.meta.url));
 const tap=new AudioWorkletNode(context,'vital-export-tap',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:2,channelCountMode:'explicit',processorOptions:{frames,skipFrames}});
 let resolve,reject;const ended=new Promise((ok,no)=>{resolve=ok;reject=no;});ended.catch(()=>{});
 tap.port.onmessage=({data})=>{if(data?.type==='pcm')sink.append(data.planes).catch(reject);else if(data?.type==='end'){if(data.frames!==frames)reject(new Error('Incomplete offline capture'));else resolve();}};
 tap.addEventListener('processorerror',()=>reject(new Error('Offline capture processor failed')));tap.connect(context.destination);
 return {input:tap,
  async checkpoint(){await new Promise(ok=>setTimeout(ok,0));await sink.drain();},
  async finish(){let timer;try{await Promise.race([ended,new Promise((_,no)=>{timer=setTimeout(()=>no(new Error('Offline capture did not finish')),5000);})]);await sink.drain();}finally{clearTimeout(timer);}},
  disconnect(){tap.port.close();tap.disconnect();},
 };
}
