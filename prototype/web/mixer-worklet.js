import {feedbackSample} from './feedback-dsp.js';
class FeedbackGuard extends AudioWorkletProcessor{
  constructor(){super();this.active=true;this.port.onmessage=e=>{if(e.data?.type==='dispose')this.active=false;};}
  process(inputs,outputs){if(!this.active)return false;const input=inputs[0],out=outputs[0];for(let ch=0;ch<out.length;ch++)for(let i=0;i<out[ch].length;i++)out[ch][i]=feedbackSample(input[ch]?.[i]??input[0]?.[i]??0);return true;}
}
registerProcessor('vital-feedback-guard',FeedbackGuard);
