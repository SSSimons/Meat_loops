import {PitcherKernel} from './pitcher-dsp.js';
class Pitcher extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [{name:'speed',defaultValue:.7,minValue:0,maxValue:1,automationRate:'a-rate'},{name:'fineCents',defaultValue:0,minValue:-100,maxValue:100,automationRate:'a-rate'},{name:'gender',defaultValue:0,minValue:-100,maxValue:100,automationRate:'a-rate'},
    ...[0,1,2,3].map(i=>({name:'midiVoice'+i,defaultValue:-1,minValue:-1,maxValue:127,automationRate:'a-rate'}))];}
  constructor(options){super();this.kernel=new PitcherKernel(options.processorOptions.effect,sampleRate);this.failed=false;
    this.port.onmessage=({data})=>{if(data?.type==='seek')this.kernel?.reset();if(data?.type==='dispose')this.kernel=null;};}
  process(inputs,outputs,parameters={}){if(!this.kernel)return false;const out=outputs[0];if(!out?.length)return true;
    if(this.failed){for(const b of out)b.fill(0);return true;}
    try{const input=inputs[0]??[],l=input[0],r=input[1]??l;
      const voices=this.kernel.midiVoices?[parameters.midiVoice0,parameters.midiVoice1,parameters.midiVoice2,parameters.midiVoice3]:null;
      for(let i=0;i<out[0].length;i++){
      const speed=parameters.speed,fine=parameters.fineCents,gender=parameters.gender;this.kernel.setControls(speed?.[speed.length===1?0:i]??this.kernel.speed,fine?.[fine.length===1?0:i]??this.kernel.fineCents,gender?.[gender.length===1?0:i]??this.kernel.gender);
      if(voices)for(let voice=0;voice<4;voice++){const values=voices[voice];this.kernel.setMidiVoice(voice,values?.[values.length===1?0:i]??-1);}
      const y=this.kernel.process(l?.[i]??0,r?.[i]??0);out[0][i]=y[0];if(out[1])out[1][i]=y[1];}
    }catch(error){this.failed=true;for(const b of out)b.fill(0);this.port.postMessage({type:'dsp-error',message:String(error.message)});}return true;
  }
}
registerProcessor('vital-pitcher',Pitcher);
