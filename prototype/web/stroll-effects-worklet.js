import {StrollEffectKernel} from './stroll-effects-dsp.js';
import {DELAY3_CONTROLS} from './delay3-color.js';
import {EffectorKernel,XY_CONTROLS} from './effector-dsp.js';
const delayFields=Object.keys(DELAY3_CONTROLS);
class EffectorProcessor extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return ['beat',...Object.keys(XY_CONTROLS)].map(name=>({name,defaultValue:0,minValue:0,
      maxValue:name==='beat'?1e8:1,automationRate:'k-rate'}));
  }
  constructor(options){
    super();
    this.kernel=new EffectorKernel(options.processorOptions.effect,sampleRate);
    this.port.onmessage=({data})=>{
      if(data?.type==='seek')this.kernel?.reset();
      if(data?.type==='dispose')this.kernel=null;
    };
  }
  process(inputs,outputs,params){
    const kernel=this.kernel;
    if(!kernel)return false;
    const [l,r]=outputs[0],left=inputs[0]?.[0],right=inputs[0]?.[1]??left;
    if(!l)return true;
    kernel.beginBlock(params.beat[0],params.x[0],params.y[0],params.mix[0]);
    for(let i=0;i<l.length;i++){
      const pair=kernel.process(left?.[i]||0,right?.[i]||0);
      if(!Number.isFinite(pair[0])||!Number.isFinite(pair[1])){
        l.fill(0);r?.fill(0);
        this.port.postMessage({type:'dsp-error',message:'Non-finite Effector output'});
        this.kernel=null;
        return false;
      }
      l[i]=pair[0];if(r)r[i]=pair[1];
    }
    return true;
  }
}
registerProcessor('ml-effector-xy',EffectorProcessor);
class StrollEffectsProcessor extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [
    {name:'beat',defaultValue:0,minValue:0,maxValue:1e8},
    {name:'bpm',defaultValue:120,minValue:10,maxValue:999,automationRate:'k-rate'}];}
  constructor(options){super();this.kernel=new StrollEffectKernel(options.processorOptions.effect,sampleRate);this.failed=false;this.pristine=true;
    const controls=options.processorOptions.effect.dynamicDelayControls;this.delayControls=Array.isArray(controls)?delayFields.filter(name=>controls.includes(name)):[];
    this.port.onmessage=({data})=>{if(data?.type==='seek'){this.kernel?.reset();this.pristine=true;}if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs,parameters={}){if(!this.kernel)return false;const input=inputs[0]||[],out=outputs[0];if(!out?.length)return true;
    if(this.failed){for(const a of out)a.fill(0);return true;}
    try{
      if(this.kernel.p.type==='delay3')for(const name of this.delayControls)if(parameters[name]&&this.kernel.p[name]!==parameters[name][0]&&!this.kernel.setControl(name,parameters[name][0]))throw new Error('Delay3 control requires host rebuild: '+name);
      // TRANS smooths gate phase even during silence before the first note.
      if(this.pristine&&this.kernel.p.type!=='effectorTrans'){
        for(const channel of input)if(channel.some(value=>value!==0)){this.pristine=false;break;}
        if(this.pristine){this.kernel.advanceInitialSilence(out[0].length);for(const channel of out)channel.fill(0);return true;}
      }
      if(this.kernel.p.type==='effectorTrans'&&parameters.bpm)this.kernel.setControl('bpm',parameters.bpm[0]);
      for(let i=0;i<out[0].length;i++){
      if(this.kernel.p.type==='effectorTrans'&&parameters.beat){
        const beat=parameters.beat.length>1?parameters.beat[i]:parameters.beat[0];
        this.kernel.phase=2*Math.PI*((beat*this.kernel.cyclesPerBeat)%1);
      }
      const p=this.kernel.process(input[0]?.[i]||0,input[1]?.[i]??input[0]?.[i]??0);
      if(!Number.isFinite(p[0])||!Number.isFinite(p[1]))throw new Error('Non-finite Stroll effect output');out[0][i]=p[0];if(out[1])out[1][i]=p[1];}}
    catch(error){this.failed=true;for(const a of out)a.fill(0);this.port.postMessage({type:'dsp-error',message:String(error)});}return true;}
}
registerProcessor('vital-stroll-effects',StrollEffectsProcessor);
class Delay3EffectsProcessor extends StrollEffectsProcessor{
  static get parameterDescriptors(){return delayFields.map(name=>{const [minValue,maxValue]=DELAY3_CONTROLS[name];return {name,minValue,maxValue,defaultValue:0,automationRate:'k-rate'};});}
}
registerProcessor('vital-delay3',Delay3EffectsProcessor);
