import {VintageChorusKernel} from './vintage-chorus-dsp.js';
class VitalVintageChorus extends AudioWorkletProcessor{
  constructor(options){super();this.kernel=new VintageChorusKernel(options.processorOptions.effect,sampleRate);this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs){
    if(!this.kernel)return false;const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const channel of output)channel.fill(0);return true;}
    try{const input=inputs[0]??[];for(let i=0;i<output[0].length;i++){const values=this.kernel.process(input[0]?.[i]??0,input[1]?.[i]??input[0]?.[i]??0);
      output[0][i]=values[0];if(output[1])output[1][i]=values[1];}}
    catch(error){this.failed=true;for(const channel of output)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message)});}
    return true;
  }
}
registerProcessor('vital-vintage-chorus',VitalVintageChorus);
