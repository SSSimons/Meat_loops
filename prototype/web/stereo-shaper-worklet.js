import {StereoShaperKernel} from './stereo-shaper-dsp.js';
class VitalStereoShaper extends AudioWorkletProcessor{
  constructor(options){super();this.kernel=new StereoShaperKernel(options.processorOptions.effect,sampleRate);this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs){
    if(!this.kernel)return false;const out=outputs[0];if(!out?.length)return true;
    if(this.failed){for(const channel of out)channel.fill(0);return true;}
    try{const input=inputs[0]||[],l=input[0],r=input[1]||l;
      for(let i=0;i<out[0].length;i++){
        const y=this.kernel.process(l?.[i]??0,r?.[i]??0);
        if(!Number.isFinite(y[0])||!Number.isFinite(y[1]))throw new Error('Nonfinite Stereo Shaper PCM');
        out[0][i]=y[0];if(out[1])out[1][i]=y[1];
      }
    }catch(error){this.failed=true;for(const channel of out)channel.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message||error)});}
    return true;
  }
}
registerProcessor('vital-stereo-shaper',VitalStereoShaper);
