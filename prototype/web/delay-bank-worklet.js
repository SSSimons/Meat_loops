import {BANK_LEVELS,DelayBankKernel} from './delay-bank-dsp.js';

class DelayBankProcessor extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return [...BANK_LEVELS.map(name=>({name,defaultValue:1,minValue:0,maxValue:1})),
      {name:'bpm',defaultValue:120,minValue:10,maxValue:999,automationRate:'k-rate'}];
  }
  constructor(options){
    super();
    this.kernel=new DelayBankKernel(options.processorOptions.effect,sampleRate);
    this.moving=new Array(BANK_LEVELS.length);
    this.port.onmessage=({data})=>{
      if(data?.type==='seek')this.kernel?.reset();
      if(data?.type==='dispose')this.kernel=null;
    };
  }
  process(inputs,outputs,params){
    const k=this.kernel;if(!k)return false;
    const input=inputs[0],out=outputs[0];if(!out?.length)return true;
    try{
      k.setControl('bpm',params.bpm[0]);
      let n=0;
      for(const name of BANK_LEVELS){
        if(params[name].length===1)k.setControl(name,params[name][0]);
        else this.moving[n++]=name;
      }
      for(let i=0;i<out[0].length;i++){
        for(let j=0;j<n;j++){const name=this.moving[j];k.setControl(name,params[name][i]);}
        const l=input?.[0]?.[i]??0,pair=k.process(l,input?.[1]?.[i]??l);
        out[0][i]=pair[0];if(out[1])out[1][i]=pair[1];
      }
      return true;
    }catch(error){
      for(const ch of out)ch.fill(0);
      this.port.postMessage({type:'dsp-error',message:String(error)});return false;
    }
  }
}
registerProcessor('ml-delay-bank',DelayBankProcessor);
