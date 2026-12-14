import {WaveTravellerKernel} from './wave-traveller-dsp.js';
class VitalWaveTravellerProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(){return [{name:'pitch',defaultValue:0,minValue:-10800,maxValue:10800,automationRate:'a-rate'}];}
  constructor(options){
    super();const data=options.processorOptions;
    this.startFrame=data.startFrame;this.stopFrame=Infinity;this.releaseFrame=Infinity;this.ended=false;
    this.kernel=new WaveTravellerKernel(data.channels,data.sourceRate,data.patch,{sampleRate,bpm:data.bpm,elapsed:data.elapsed,gateDuration:data.gateDuration});
    this.port.onmessage=({data})=>{
      if(data?.type==='stop')this.stopFrame=Math.min(this.stopFrame,data.frame);
      else if(data?.type==='release')this.releaseFrame=Math.min(this.releaseFrame,data.frame);
    };
  }
  process(_inputs,outputs,parameters){
    if(this.ended)return false;
    const left=outputs[0][0],right=outputs[0][1],pitch=parameters.pitch;
    for(let i=0;i<left.length;i++){
      if(currentFrame+i<this.startFrame){left[i]=right[i]=0;continue;}
      if(currentFrame+i>=this.stopFrame){this.kernel.stop(this.kernel.age,.008);this.stopFrame=Infinity;}
      if(currentFrame+i>=this.releaseFrame){this.kernel.stop();this.releaseFrame=Infinity;}
      const pair=this.kernel.next(pitch.length>1?pitch[i]:pitch[0]);left[i]=pair[0];right[i]=pair[1];
    }
    if(this.kernel.finished){this.ended=true;this.port.postMessage({type:'ended'});return false;}
    return true;
  }
}
registerProcessor('vital-wave-traveller',VitalWaveTravellerProcessor);
