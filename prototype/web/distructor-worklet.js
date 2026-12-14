import {DistructorKernel} from './distructor-dsp.js';
class DistructorProcessor extends AudioWorkletProcessor{
  constructor(options){super();try{this.kernel=new DistructorKernel(options.processorOptions.effect,sampleRate);}catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});throw error;}this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs){if(!this.kernel)return false;const input=inputs[0]||[],out=outputs[0];if(!out?.length)return true;
    if(this.failed){for(const a of out)a.fill(0);return true;}
    try{for(let i=0;i<out[0].length;i++){const p=this.kernel.process(input[0]?.[i]||0,input[1]?.[i]??input[0]?.[i]??0);
      if(!Number.isFinite(p[0])||!Number.isFinite(p[1]))throw new Error('Non-finite Distructor output');out[0][i]=p[0];if(out[1])out[1][i]=p[1];}}
    catch(error){this.failed=true;for(const a of out)a.fill(0);this.port.postMessage({type:'dsp-error',message:String(error)});}return true;}
}
registerProcessor('vital-distructor',DistructorProcessor);
