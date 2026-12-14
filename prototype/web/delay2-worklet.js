import {Delay2Kernel} from './delay2-dsp.js';
import {DELAY2_FIELDS} from './classic-fx-controls.js';
const controls=[...DELAY2_FIELDS,'bpm'];
class Delay2 extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [
    {name:'inputPan',defaultValue:0,minValue:-1,maxValue:1},{name:'inputGain',defaultValue:1,minValue:0,maxValue:2},
    {name:'dryGain',defaultValue:1,minValue:0,maxValue:2},{name:'feedback',defaultValue:.5,minValue:0,maxValue:1},
    {name:'delayBeats',defaultValue:1,minValue:0,maxValue:4},{name:'stereoOffset',defaultValue:0,minValue:-.5,maxValue:.5},
    {name:'delayMode',defaultValue:0,minValue:0,maxValue:2,automationRate:'k-rate'},{name:'cutoff',defaultValue:1,minValue:0,maxValue:1},
    {name:'bpm',defaultValue:120,minValue:10,maxValue:999,automationRate:'k-rate'}];}
  constructor(options){super();this.kernel=new Delay2Kernel(options.processorOptions.effect,sampleRate);this.active=true;this.modulated=new Array(DELAY2_FIELDS.length);
    this.port.onmessage=({data})=>{if(data?.type==='dispose')this.active=false;else if(data?.type==='seek')this.kernel.reset();};}
  process(inputs,outputs,parameters){
    if(!this.active)return false;const input=inputs[0],out=outputs[0];if(!out?.length)return true;
    try{
      let count=0;
      for(const name of controls){if(parameters[name].length>1)this.modulated[count++]=name;
        else if(!this.kernel.setControl(name,parameters[name][0]))throw new Error('Delay 2 control exceeds its prepared buffer: '+name);}
      for(let i=0;i<out[0].length;i++){
        for(let j=0;j<count;j++){const name=this.modulated[j];if(!this.kernel.setControl(name,parameters[name][i]))throw new Error('Delay 2 automation exceeds its prepared buffer: '+name);}
        const l=input?.[0]?.[i]??0,y=this.kernel.process(l,input?.[1]?.[i]??l);out[0][i]=y[0];if(out[1])out[1][i]=y[1];
      }
    }
    catch(error){for(const channel of out)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error)});return false;}
    return true;
  }
}
registerProcessor('vital-delay2',Delay2);
