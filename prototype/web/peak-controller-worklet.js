import {PeakControllerKernel} from './peak-controller-dsp.js';
class PeakControllerProcessor extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [{name:'beat',defaultValue:0,automationRate:'a-rate'},{name:'bpm',defaultValue:120,minValue:10,maxValue:999,automationRate:'k-rate'}];}
  constructor(options){super();this.active=true;this.lfoOnly=options.processorOptions.lfoOnly;this.kernel=new PeakControllerKernel(options.processorOptions.effect,sampleRate);this.bpm=120;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel.reset();else if(data?.type==='dispose')this.active=false;};}
  process(inputs,outputs,parameters){
    if(!this.active)return false;
    try{
      const bpm=parameters.bpm[0];if(bpm!==this.bpm){this.kernel.setTempo(bpm);this.bpm=bpm;}
      if(this.lfoOnly){
        const beats=parameters.beat,out=outputs[0][0];
        for(let i=0;i<out.length;i++)out[i]=this.kernel.lfoAt(beats.length===1?beats[0]:beats[i]);
        return true;
      }
      const raw=outputs[2]?.[0];
      const input=inputs[0],audio=outputs[0],gain=outputs[1]?.[0];
      for(let i=0;i<(audio?.[0]?.length||gain?.length||0);i++){
        const l=input?.[0]?.[i]||0,r=input?.[1]?.[i]??l,pair=this.kernel.process(l,r);
        if(audio?.[0])audio[0][i]=pair[0];if(audio?.[1])audio[1][i]=pair[1];if(raw)raw[i]=this.kernel.peak;if(gain)gain[i]=this.kernel.controllerGain;
      }
      return true;
    }catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});return false;}
  }
}
registerProcessor('vital-peak-controller',PeakControllerProcessor);
