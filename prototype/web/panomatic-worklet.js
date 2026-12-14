import {PanomaticKernel} from './panomatic-dsp.js';
class VitalPanomatic extends AudioWorkletProcessor{
  constructor(options){super();this.kernel=new PanomaticKernel(options.processorOptions.effect,sampleRate);this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset(data.timeSeconds??0);if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs){
    if(!this.kernel)return false;
    const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const ch of output)ch.fill(0);return true;}
    try{const input=inputs[0]||[],l=input[0],r=input[1]||l;
      for(let i=0;i<output[0].length;i++){const value=this.kernel.process(l?.[i]??0,r?.[i]??0);
        output[0][i]=value[0];if(output[1])output[1][i]=value[1];}
    }catch(error){this.failed=true;for(const ch of output)ch.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message||error)});}
    return true;
  }
}
registerProcessor('vital-panomatic',VitalPanomatic);
