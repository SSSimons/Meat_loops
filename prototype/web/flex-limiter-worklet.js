import {FlexLimiterKernel} from './flex-limiter.js';
import {FlexFilterPair} from './flex-night-programs.js';
class SpectraFilters extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return [{name:'highpass',defaultValue:0,minValue:0,maxValue:1},
      {name:'lowpass',defaultValue:-1,minValue:-1,maxValue:1},
      {name:'layerRate',defaultValue:1,minValue:0,maxValue:1,automationRate:'k-rate'}];
  }
  constructor(options){
    super();
    this.kernel=new FlexFilterPair(sampleRate,options.processorOptions?.layerShape,options.processorOptions?.layerReducer);
    this.active=true;
    this.port.onmessage=({data})=>{
      if(data.type==='seek')this.kernel.reset();
      if(data.type==='dispose')this.active=false;
    };
  }
  process(inputs,outputs,params){
    if(!this.active)return false;
    this.kernel.process(inputs[0][0],inputs[0][1],outputs[0][0],outputs[0][1],params.highpass,params.lowpass,params.layerRate[0]);
    return true;
  }
}
registerProcessor('ml-spectra-filters',SpectraFilters);
class SpectraLimiter extends AudioWorkletProcessor{
  constructor(options){super();this.kernel=new FlexLimiterKernel(options.processorOptions?.patch||{},sampleRate);this.active=true;
    this.port.onmessage=({data})=>{try{
      if(data?.type==='patch')this.kernel.setPatch(data.patch);
      else if(data?.type==='seek')this.kernel.reset();
      else if(data?.type==='dispose')this.active=false;
    }catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});this.active=false;}};
  }
  process(inputs,outputs){
    if(!this.active)return false;const input=inputs[0],out=outputs[0];if(!out?.length)return true;
    const left=out[0],right=out[1]||left;
    try{for(let i=0;i<left.length;i++){const l=input?.[0]?.[i]||0,p=this.kernel.process(l,input?.[1]?.[i]??l);left[i]=p[0];right[i]=p[1];}}
    catch(error){left.fill(0);right.fill(0);this.port.postMessage({type:'dsp-error',message:String(error)});return false;}
    return true;
  }
}
registerProcessor('vital-spectra-limiter',SpectraLimiter);
