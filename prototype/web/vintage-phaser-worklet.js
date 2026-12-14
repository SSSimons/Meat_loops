import {VintagePhaserKernel} from './vintage-phaser-dsp.js';
class VitalVintagePhaser extends AudioWorkletProcessor{
  constructor(options){super();this.kernel=new VintagePhaserKernel(options.processorOptions.effect,sampleRate);this.failed=false;this.pristine=true;
    this.port.onmessage=({data})=>{if(data?.type==='seek'){this.kernel?.reset();this.pristine=true;}if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs){
    if(!this.kernel)return false;const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const channel of output)channel.fill(0);return true;}
    try{const input=inputs[0]??[];
      if(this.pristine){
        for(const channel of input)if(channel.some(value=>value!==0)){this.pristine=false;break;}
        if(this.pristine){this.kernel.advanceInitialSilence(output[0].length);for(const channel of output)channel.fill(0);return true;}
      }
      for(let i=0;i<output[0].length;i++){const values=this.kernel.process(input[0]?.[i]??0,input[1]?.[i]??input[0]?.[i]??0);
      output[0][i]=values[0];if(output[1])output[1][i]=values[1];}}
    catch(error){this.failed=true;for(const channel of output)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message)});}
    return true;
  }
}
registerProcessor('vital-vintage-phaser',VitalVintagePhaser);
