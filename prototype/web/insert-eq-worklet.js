import {InsertEQKernel} from './insert-eq-dsp.js';
import {biquadCoefficients,peq2ShelfQ} from './master-effects.js';
class VitalInsertEQ extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    const params=[{name:'enabled',defaultValue:1,minValue:0,maxValue:1,automationRate:'k-rate'}];
    for(let i=0;i<3;i++)for(const [name,value,min,max] of [['gainDb',0,-18,18],['frequency',[90,1500,8000][i],10,20000],['q',Math.SQRT1_2,.1,12]])params.push({name:name+i,defaultValue:value,minValue:min,maxValue:max,automationRate:'k-rate'});
    return params;
  }
  constructor(){super();this.kernel=new InsertEQKernel(sampleRate);this.active=true;this.first=true;this.last=new Float64Array(10);this.last.fill(NaN);
    this.port.onmessage=e=>{if(e.data?.type==='dispose')this.active=false;if(e.data?.type==='seek')this.kernel.reset();};
  }
  process(inputs,outputs,params){
    if(!this.active)return false;
    let changed=params.enabled[0]!==this.last[0];this.last[0]=params.enabled[0];let at=1;
    for(let i=0;i<3;i++)for(const key of ['gainDb','frequency','q']){const v=params[key+i][0];if(v!==this.last[at]){changed=true;this.last[at]=v;}at++;}
    if(changed){this.kernel.update({enabled:params.enabled[0]>=.5,bands:[0,1,2].map(i=>({gainDb:params['gainDb'+i][0],frequency:params['frequency'+i][0],q:params['q'+i][0]}))},this.first);this.first=false;}
    this.kernel.process(inputs[0],outputs[0]);return true;
  }
}
registerProcessor('vital-insert-eq',VitalInsertEQ);

class VitalPEQ2Shelf extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return [{name:'frequency',defaultValue:1000,minValue:10,maxValue:22000,automationRate:'k-rate'},
      {name:'gainDb',defaultValue:0,minValue:-36,maxValue:36,automationRate:'k-rate'}];
  }
  constructor({processorOptions:model}){
    super();
    this.model=model;this.active=true;
    this.state=[new Float64Array(4),new Float64Array(4)];
    this.port.onmessage=e=>{
      if(e.data?.type==='dispose')this.active=false;
      if(e.data?.type==='seek')for(const state of this.state)state.fill(0);
    };
  }
  process([input],[output],params){
    if(!this.active)return false;
    const frequency=params.frequency[0],gain=params.gainDb[0];
    if(frequency!==this.frequency||gain!==this.gain){
      this.frequency=frequency;this.gain=gain;
      this.coefficients=biquadCoefficients(this.model.type,frequency,peq2ShelfQ(this.model.bandwidth,gain),gain,sampleRate);
    }
    const {feedforward:b,feedback:a}=this.coefficients;
    for(let channel=0;channel<output.length;channel++){
      const source=input?.[channel]??input?.[0],target=output[channel],state=this.state[channel];
      let [x1,x2,y1,y2]=state;
      for(let frame=0;frame<target.length;frame++){
        const x=source?.[frame]??0;
        const y=b[0]*x+b[1]*x1+b[2]*x2-a[1]*y1-a[2]*y2;
        x2=x1;x1=x;y2=y1;y1=y;
        target[frame]=y;
      }
      state[0]=x1;state[1]=x2;state[2]=y1;state[3]=y2;
    }
    return true;
  }
}
registerProcessor('vital-peq2-shelf',VitalPEQ2Shelf);
