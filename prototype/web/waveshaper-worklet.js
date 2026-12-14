import {WaveShaperKernel} from './waveshaper-dsp.js';
class VitalWaveShaper extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [['preRaw',256],['mixRaw',128],['postRaw',256]].map(([name,maxValue])=>({name,minValue:0,maxValue,defaultValue:128,automationRate:'a-rate'}));}
  constructor(options){super();this.kernel=new WaveShaperKernel(options.processorOptions.effect,sampleRate);this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs,parameters){
    if(!this.kernel)return false;const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const channel of output)channel.fill(0);return true;}
    try{const input=inputs[0]??[],dynamic=parameters&&(parameters.preRaw.length>1||parameters.mixRaw.length>1||parameters.postRaw.length>1);
      if(parameters&&!dynamic)this.kernel.setRawControls(parameters.preRaw[0],parameters.mixRaw[0],parameters.postRaw[0]);
      for(let i=0;i<output[0].length;i++){
      if(dynamic)this.kernel.setRawControls(parameters.preRaw[parameters.preRaw.length>1?i:0],parameters.mixRaw[parameters.mixRaw.length>1?i:0],parameters.postRaw[parameters.postRaw.length>1?i:0]);
      const values=this.kernel.process(input[0]?.[i]??0,input[1]?.[i]??input[0]?.[i]??0);
      output[0][i]=values[0];if(output[1])output[1][i]=values[1];}}
    catch(error){this.failed=true;for(const channel of output)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message)});}
    return true;
  }
}
registerProcessor('vital-waveshaper',VitalWaveShaper);
