import {FlangusKernel,FLANGUS_CONTROLS} from './flangus-dsp.js';
const names=Object.keys(FLANGUS_CONTROLS);
class VitalFlangus extends AudioWorkletProcessor{
  static get parameterDescriptors(){return names.map(name=>({name,
    defaultValue:Math.max(FLANGUS_CONTROLS[name][0],Math.min(FLANGUS_CONTROLS[name][1],0)),
    minValue:FLANGUS_CONTROLS[name][0],maxValue:FLANGUS_CONTROLS[name][1],automationRate:'k-rate'}));}
  constructor(options){
    super();this.kernel=new FlangusKernel(options.processorOptions.effect,sampleRate);
    this.dynamic=options.processorOptions.dynamicControls===true;this.disposed=false;this.failed=false;this.pristine=true;
    this.port.onmessage=({data})=>{
      if(data?.type==='seek'){this.kernel?.reset();this.pristine=true;}
      if(data?.type==='dispose'){this.disposed=true;this.kernel=null;}
    };
  }
  process(inputs,outputs,parameters){
    if(this.disposed)return false;
    const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const ch of output)ch.fill(0);return true;}
    try{
      if(this.dynamic)for(const name of names)this.kernel.setControl(name,parameters[name][0]);
      const input=inputs[0]||[],left=input[0],right=input[1]||left;
      if(this.pristine){
        for(const channel of input)if(channel.some(value=>value!==0)){this.pristine=false;break;}
        if(this.pristine){const zero=this.kernel.advanceInitialSilence(output[0].length);output[0].fill(zero[0]);if(output[1])output[1].fill(zero[1]);return true;}
      }
      for(let i=0;i<output[0].length;i++){
        const sample=this.kernel.process(left?.[i]||0,right?.[i]||0);
        if(!Number.isFinite(sample[0])||!Number.isFinite(sample[1]))throw new Error('Non-finite Flangus PCM');
        output[0][i]=sample[0];if(output[1])output[1][i]=sample[1];
      }
    }catch(error){this.failed=true;for(const ch of output)ch.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message||error)});}
    return true;
  }
}
registerProcessor('vital-flangus',VitalFlangus);
