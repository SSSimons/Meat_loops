import {MultibandCompressorKernel} from './multiband-compressor-dsp.js';
class MultibandCompressor extends AudioWorkletProcessor{
 constructor(options){super();this.kernel=new MultibandCompressorKernel(options.processorOptions?.effect,sampleRate);this.failed=false;
  this.port.onmessage=({data})=>{if(data?.type==='dispose')this.kernel=null;else if(data?.type==='seek')this.kernel?.reset();};}
 process(inputs,outputs){
  if(!this.kernel)return false;const out=outputs[0],input=inputs[0]||[];if(!out?.length)return true;
  if(this.failed){for(const c of out)c.fill(0);return true;}
  try{for(let i=0;i<out[0].length;i++){const y=this.kernel.process(input[0]?.[i]??0,input[1]?.[i]??input[0]?.[i]??0);out[0][i]=y[0];if(out[1])out[1][i]=y[1];}}
  catch(error){this.failed=true;for(const c of out)c.fill(0);this.port.postMessage({type:'dsp-error',message:String(error)});}
  return true;
 }
}
registerProcessor('vital-multiband-compressor',MultibandCompressor);
