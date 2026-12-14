import {EquoKernel} from './equo-dsp.js';
import {SqueezeKernel} from './squeeze-dsp.js';
import {EmphasisKernel} from './emphasis-dsp.js';

const effects={equo:EquoKernel,fruitySqueeze:SqueezeKernel,emphasis:EmphasisKernel};
class NightClassicEffect extends AudioWorkletProcessor{
  constructor({processorOptions:{effect}}){
    super();
    if(!Object.hasOwn(effects,effect.type))throw new TypeError('Unknown classic mixer effect');
    this.kernel=new effects[effect.type](effect,sampleRate);
    this.failed=false;
    this.port.onmessage=({data})=>{
      if(data?.type==='seek')this.kernel?.reset();
      if(data?.type==='dispose')this.kernel=null;
    };
  }
  process(inputs,outputs){
    if(!this.kernel)return false;
    const [left,right]=outputs[0]||[];
    if(!left)return true;
    const [inL,inR=inL]=inputs[0]||[];
    try{
      if(!this.failed)for(let i=0;i<left.length;i++){
        const y=this.kernel.process(inL?.[i]??0,inR?.[i]??0);
        if(!Number.isFinite(y[0])||!Number.isFinite(y[1]))throw new RangeError('Nonfinite mixer output');
        left[i]=y[0];
        if(right)right[i]=y[1];
      }
    }catch(error){
      this.failed=true;
      this.port.postMessage({type:'dsp-error',message:String(error)});
    }
    if(this.failed){left.fill(0);right?.fill(0);}
    return true;
  }
}
registerProcessor('vital-night-classic',NightClassicEffect);
