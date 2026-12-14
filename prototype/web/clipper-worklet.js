import {clipBlock} from './clipper-dsp.js';
class VitalClipper extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [
    {name:'knee',defaultValue:100/128,minValue:0,maxValue:127/128,automationRate:'k-rate'},
    {name:'postGain',defaultValue:1,minValue:0,maxValue:8,automationRate:'k-rate'}
  ];}
  constructor(options){super();const p=options.processorOptions||{};
    this.active=true;this.port.onmessage=event=>{if(event.data?.type==='dispose')this.active=false;};
    this.knee=Number.isFinite(p.knee)?Math.max(0,Math.min(127/128,p.knee)):100/128;
    this.post=Number.isFinite(p.postGain)?Math.max(0,Math.min(8,p.postGain)):1;
    this.dynamic=p.dynamicControls===true;
  }
  process(inputs,outputs,parameters){
    if(!this.active){for(const output of outputs)for(const channel of output)channel.fill(0);return false;}
    const input=inputs[0],output=outputs[0];
    const knee=this.dynamic?parameters.knee[0]:this.knee,post=this.dynamic?parameters.postGain[0]:this.post;
    for(let ch=0;ch<output.length;ch++)clipBlock(input[ch]||input[0],output[ch],knee,post);
    return true;
  }
}
registerProcessor('vital-soft-clipper',VitalClipper);
