import {PatcherModulationKernel,PATCHER_MODULATION_CONTROLS} from './patcher-modulation.js';
const controlNames=Object.keys(PATCHER_MODULATION_CONTROLS);
class PatcherModulationProcessor extends AudioWorkletProcessor{
  static get parameterDescriptors(){return controlNames.map(name=>({name,defaultValue:0,minValue:PATCHER_MODULATION_CONTROLS[name][0],maxValue:PATCHER_MODULATION_CONTROLS[name][1],automationRate:'k-rate'}));}
  constructor(options){
    super();this.kernel=new PatcherModulationKernel(options.processorOptions.effect,sampleRate);this.disposed=false;this.failed=false;
    this.dynamic=options.processorOptions.dynamicControls===true;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose'){this.disposed=true;this.kernel=null;}};
  }
  process(inputs,outputs,parameters){
    if(this.disposed)return false;
    const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const channel of output)channel.fill(0);return true;}
    try{
      if(this.dynamic)for(const name of controlNames)this.kernel.setControl(name,parameters[name][0]);
      const input=inputs[0]||[],left=input[0],right=input[1]||left;
      for(let i=0;i<output[0].length;i++){
        const sample=this.kernel.process(left?.[i]||0,right?.[i]||0);
        if(!Number.isFinite(sample[0])||!Number.isFinite(sample[1]))throw new Error('Non-finite modulation output');
        output[0][i]=sample[0];if(output[1])output[1][i]=sample[1];
      }
    }catch(error){this.failed=true;for(const channel of output)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message||error)});}
    return true;
  }
}
registerProcessor('vital-patcher-modulation',PatcherModulationProcessor);
