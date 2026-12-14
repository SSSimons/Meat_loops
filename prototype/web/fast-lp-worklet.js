import {FastLPKernel} from './fast-lp-dsp.js';
class FastLP extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [
    {name:'cutoff',defaultValue:1,minValue:0,maxValue:1,automationRate:'a-rate'},
    {name:'resonance',defaultValue:0,minValue:0,maxValue:1,automationRate:'a-rate'},
  ];}
  constructor(options){
    super();this.active=true;
    try{this.kernel=new FastLPKernel(options.processorOptions.effect,sampleRate);}
    catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});throw error;}
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel.reset();else if(data?.type==='dispose')this.active=false;};
  }
  process(inputs,outputs,parameters){
    if(!this.active)return false;const input=inputs[0]||[],out=outputs[0];if(!out?.length)return true;
    try{
      const cutoff=parameters.cutoff,resonance=parameters.resonance;
      for(let i=0;i<out[0].length;i++){
        this.kernel.setControls(cutoff[cutoff.length===1?0:i],resonance[resonance.length===1?0:i]);
        const pair=this.kernel.process(input[0]?.[i]||0,input[1]?.[i]??input[0]?.[i]??0);
        out[0][i]=pair[0];if(out[1])out[1][i]=pair[1];
      }
      return true;
    }catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});return false;}
  }
}
registerProcessor('vital-fast-lp',FastLP);
