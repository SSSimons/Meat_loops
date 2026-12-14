import {DynamicsProcessorKernel,DYNAMICS_PARAMETERS,normalizeDynamics} from './dynamics-dsp.js';
import {MotionKernel} from './motion-dsp.js';
class VitalDynamics extends AudioWorkletProcessor{
  static get parameterDescriptors(){const defaults=normalizeDynamics();return DYNAMICS_PARAMETERS.map(name=>({name,defaultValue:defaults[name],automationRate:'k-rate'}));}
  constructor(options){super();this.kernel=new DynamicsProcessorKernel(sampleRate,options?.processorOptions);this.active=true;this.controls={};this.port.onmessage=e=>{if(e.data?.type==='dispose')this.active=false;if(e.data?.type==='seek')this.kernel.reset();};}
  process(inputs,outputs,params){
    if(!this.active)return false;
    const main=inputs[0]||[],side=inputs[1]||[],out=outputs[0],p=this.controls;for(const k in params)p[k]=params[k][0];
    if(!out?.[0])return true;
    for(let i=0;i<out[0].length;i++){
      let peak=0;for(const channel of side)peak=Math.max(peak,Math.abs(channel[i]||0));
      const result=this.kernel.sample(main[0]?.[i]??0,main[1]?.[i]??main[0]?.[i]??0,peak,p);
      for(let c=0;c<out.length;c++)out[c][i]=result[Math.min(c,1)];
    }return true;
  }
}
class VitalMotion extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [{name:'beat',defaultValue:0,automationRate:'a-rate'},{name:'bpm',defaultValue:120,automationRate:'k-rate'}];}
  constructor(options){super();this.kernel=new MotionKernel(sampleRate,options.processorOptions);this.active=true;
    this.port.onmessage=e=>{if(e.data?.type==='dispose')this.active=false;if(e.data?.type==='seek')this.kernel.reset();};
  }
  process(inputs,outputs,params){
    if(!this.active)return false;const input=inputs[0]||[],out=outputs[0],bpm=Math.max(10,params.bpm[0]);
    if(!out?.[0])return true;
    for(let i=0;i<out[0].length;i++){
      const beat=params.beat.length===1?params.beat[0]:params.beat[i],left=input[0]?.[i]??0;
      const sample=this.kernel.sample(left,input[1]?.[i]??left,beat,bpm);
      for(let ch=0;ch<out.length;ch++)out[ch][i]=sample[ch];
    }return true;
  }
}
registerProcessor('vital-sidechain-compressor',VitalDynamics);
registerProcessor('vital-gross-motion',VitalMotion);
