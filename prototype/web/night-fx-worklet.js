import {ExtraEffectKernel,EXTRA_FX_CONTROLS,HarmorChorusKernel} from './extra-effects.js';
import {BloodKernel} from './blood-dsp.js';
import {HarmorRoomKernel,ReverbKernel} from './reverb-dsp.js';
import {MaximusKernel} from './maximus-dsp.js';
import {NIGHT_FX_CONTROLS,nightFxParameters,normalizeNightEffect,reverbPredelaySeconds,nightFxProcessorName} from './night-fx-model.js';

const definitions=new Map();
for(const controls of Object.values(NIGHT_FX_CONTROLS))for(const [name,[,minValue,maxValue]] of Object.entries(controls))
  definitions.set(name,{name,defaultValue:minValue,minValue,maxValue,automationRate:'k-rate'});
definitions.set('bpm',{name:'bpm',defaultValue:120,minValue:10,maxValue:999,automationRate:'k-rate'});

class NightEffect extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [...definitions.values()];}
  constructor(options){
    super();
    try{this.initialize(options);}catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});throw error;}
  }
  initialize(options){
    this.effect=normalizeNightEffect(options.processorOptions?.effect||{type:'bloodOverdrive'});this.type=this.effect.type;
    this.keys=nightFxParameters(this.type);this.values=Object.fromEntries(this.keys.map(k=>[k,Number(this.effect[k])]));this.values.bpm=NaN;
    const kernelEffect={...this.effect,enabled:true}; // Slot bypass is the host wet/dry path.
    if(this.type==='reeverb2'){
      const Room=this.effect.reverbTopology==='harmorRoom'?HarmorRoomKernel:ReverbKernel;
      this.kernel=new Room(kernelEffect,sampleRate);
    }else if(this.type==='harmorChorus')this.kernel=new HarmorChorusKernel(kernelEffect,sampleRate);
    else this.kernel=EXTRA_FX_CONTROLS[this.type]?new ExtraEffectKernel(kernelEffect,sampleRate):
      this.type==='bloodOverdrive'?new BloodKernel({...kernelEffect,sampleRate}):new MaximusKernel(kernelEffect,sampleRate);
    this.active=true;this.hasInput=false;
    this.port.onmessage=({data})=>{
      if(data?.type==='dispose')this.active=false;
      else if(data?.type==='seek'){this.kernel.reset();this.hasInput=false;}
      else if(data?.type==='patch'&&data.effect?.type===this.type){
        this.effect=normalizeNightEffect(data.effect);
        const params={...this.effect,...this.values,enabled:true};
        if(this.type==='reeverb2'&&this.effect.predelayTempo)params.predelay=reverbPredelaySeconds(this.effect,this.values.bpm);
        this.kernel.setParams(params);
        if(!this.hasInput&&this.type!=='harmorChorus')this.kernel.reset();
      }
    };
  }
  process(inputs,outputs,parameters){
    try{return this.render(inputs,outputs,parameters);}catch(error){this.port.postMessage({type:'dsp-error',message:String(error)});return false;}
  }
  render(inputs,outputs,parameters){
    if(!this.active)return false;
    const output=outputs[0];if(!output?.length)return true;
    let changed=false;
    for(const key of this.keys){const value=parameters[key][0];if(value!==this.values[key]){this.values[key]=value;changed=true;}}
    if((this.type==='reeverb2'||this.type==='luxeVerb')&&parameters.bpm[0]!==this.values.bpm){this.values.bpm=parameters.bpm[0];if(this.type==='luxeVerb')this.kernel.setTempo(this.values.bpm);else if(this.effect.predelayTempo)changed=true;}
    if(changed){
      const params={...this.effect,...this.values,enabled:true};
      if(this.type==='reeverb2'&&this.effect.predelayTempo)params.predelay=reverbPredelaySeconds(this.effect,this.values.bpm);
      this.kernel.setParams(params);
      if(!this.hasInput&&this.type!=='harmorChorus')this.kernel.reset();
    }
    const input=inputs[0],left=output[0],right=output[1]||left;
    // Unused mixer inserts need no DSP until their first nonzero input. Once
    // excited, keep rendering the complete tail; no silence gate truncates it.
    if(!this.hasInput){
      for(const channel of input||[])if(channel.some(value=>value!==0)){this.hasInput=true;break;}
      if(!this.hasInput){
        if(this.type==='harmorChorus')this.kernel.advance(left.length);
        left.fill(0);right.fill(0);return true;
      }
    }
    for(let i=0;i<left.length;i++){
      const l=input?.[0]?.[i]||0,r=input?.[1]?.[i]??l;
      const pair=this.type==='bloodOverdrive'?this.kernel.processSample(l,r):this.kernel.process(l,r);
      left[i]=Number.isFinite(pair[0])?pair[0]:0;right[i]=Number.isFinite(pair[1])?pair[1]:0;
    }
    return true;
  }
}
registerProcessor('vital-night-effect',NightEffect);

for(const type of Object.keys(NIGHT_FX_CONTROLS)){
  class TypedNightEffect extends NightEffect{
    static get parameterDescriptors(){return [...nightFxParameters(type),'bpm'].map(name=>definitions.get(name));}
  }
  registerProcessor(nightFxProcessorName(type),TypedNightEffect);
}
