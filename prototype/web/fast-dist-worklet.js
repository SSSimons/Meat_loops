import {FastDistKernel,FAST_DIST_FIELDS,FAST_DIST_RANGES} from './fast-dist-dsp.js';
class FastDist extends AudioWorkletProcessor{
  static get parameterDescriptors(){return FAST_DIST_FIELDS.map(name=>{const [minValue,maxValue,defaultValue]=FAST_DIST_RANGES[name];return {name,minValue,maxValue,defaultValue,automationRate:name==='mode'?'k-rate':'a-rate'};});}
  constructor(options){super();this.kernel=new FastDistKernel(options.processorOptions?.effect);this.modulated=[];this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='dispose')this.kernel=null;else if(data?.type==='seek')this.kernel?.reset();};}
  process(inputs,outputs,parameters){
    if(!this.kernel)return false;const out=outputs[0],input=inputs[0]||[];if(!out?.length)return true;
    if(this.failed){for(const c of out)c.fill(0);return true;}
    try{
      this.modulated.length=0;
      for(const name of FAST_DIST_FIELDS){const a=parameters[name];if(a.length>1)this.modulated.push(name);else this.kernel.setControl(name,a[0]);}
      for(let i=0;i<out[0].length;i++){
        for(const name of this.modulated)this.kernel.setControl(name,parameters[name][i]);
        const y=this.kernel.process(input[0]?.[i]??0,input[1]?.[i]??input[0]?.[i]??0);
        out[0][i]=y[0];if(out[1])out[1][i]=y[1];
      }
    }catch(error){this.failed=true;for(const c of out)c.fill(0);this.port.postMessage({type:'dsp-error',message:String(error)});}
    return true;
  }
}
registerProcessor('vital-fast-dist',FastDist);
