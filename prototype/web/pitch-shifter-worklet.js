import {PitchShifterKernel} from './pitch-shifter-dsp.js';
class PitchShifter extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [{name:'pitchCents',defaultValue:0,minValue:-1200,maxValue:1200,automationRate:'a-rate'},
    {name:'formantCents',defaultValue:0,minValue:-1200,maxValue:1200,automationRate:'a-rate'},
    {name:'mix',defaultValue:1,minValue:0,maxValue:1,automationRate:'a-rate'}];}
  constructor(options){super();this.kernel=new PitchShifterKernel(options.processorOptions.effect,sampleRate);this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs,parameters={}){
    if(!this.kernel)return false;const output=outputs[0];if(!output?.length)return true;
    if(this.failed){for(const channel of output)channel.fill(0);return true;}
    try{const input=inputs[0]??[];for(let i=0;i<output[0].length;i++){
      const pitch=parameters.pitchCents,mix=parameters.mix,formant=parameters.formantCents;
      this.kernel.setControls(pitch?.[pitch.length===1?0:i]??this.kernel.pitchCents,mix?.[mix.length===1?0:i]??this.kernel.mix,
        formant?.[formant.length===1?0:i]??this.kernel.formantCents);
      const pair=this.kernel.process(input[0]?.[i]??0,input[1]?.[i]??input[0]?.[i]??0);output[0][i]=pair[0];if(output[1])output[1][i]=pair[1];}}
    catch(error){this.failed=true;for(const channel of output)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message)});}
    return true;
  }
}
registerProcessor('vital-pitch-shifter',PitchShifter);
