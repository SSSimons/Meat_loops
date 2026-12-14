import {SytrusKernel} from './sytrus-dsp.js';

class VitalSytrusProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(){return [
    {name:'pitch',defaultValue:0,minValue:-10800,maxValue:10800,automationRate:'a-rate'},
    {name:'gain',defaultValue:1,minValue:0,maxValue:4,automationRate:'a-rate'}
  ];}
  constructor(options){
    super();const data=options.processorOptions||{};
    this.startFrame=Math.max(0,Math.round(Number(data.startFrame)||0));
    this.kernel=new SytrusKernel({...data.patch,imageSpectra:data.imageSpectra},{...data.event,sampleRate,elapsed:data.elapsed,gateDuration:data.gateDuration});
    this.stopFrame=Infinity;this.ended=false;
    this.port.onmessage=({data:message})=>{
      if(message?.type==='patch')this.kernel.setPatch(message.patch);
      else if(message?.type==='stop')this.stopFrame=Math.min(this.stopFrame,Math.max(0,Number(message.frame)||0));
      else if(message?.type==='dispose'){this.ended=true;this.kernel.finished=true;}
    };
  }
  process(_inputs,outputs,parameters){
    if(this.ended)return false;
    const output=outputs[0];if(!output?.length)return true;
    const left=output[0],right=output[1]||left,pitch=parameters.pitch,gain=parameters.gain;
    for(let i=0;i<left.length;i++){
      const frame=currentFrame+i;
      if(frame<this.startFrame){left[i]=right[i]=0;continue;}
      if(frame>=this.stopFrame){this.kernel.stop(this.kernel.age,.015);this.stopFrame=Infinity;}
      const sample=this.kernel.next(pitch.length>1?pitch[i]:pitch[0]),level=gain.length>1?gain[i]:gain[0];
      left[i]=sample[0]*level;right[i]=sample[1]*level;
    }
    if(this.kernel.finished){this.ended=true;this.port.postMessage({type:'ended'});return false;}
    return true;
  }
}
registerProcessor('vital-sytrus',VitalSytrusProcessor);
