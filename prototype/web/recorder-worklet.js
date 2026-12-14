// Input is captured before the silent output. Microphone monitoring is never on.
class VoiceCapture extends AudioWorkletProcessor{
  constructor({processorOptions={}}){
    super();this.channels=processorOptions.channels===2?2:1;this.maxFrames=processorOptions.maxFrames;
    this.planes=Array.from({length:this.channels},()=>new Float32Array(4096));this.used=0;this.total=0;this.started=false;this.done=false;
    this.port.onmessage=({data})=>{if(data?.type==='stop')this.finish('stop');};
  }
  flush(){
    if(!this.used)return;const planes=this.planes.map(p=>p.slice(0,this.used));
    this.port.postMessage({type:'chunk',offset:this.total-this.used,planes},planes.map(p=>p.buffer));this.used=0;
  }
  finish(reason){if(this.done)return;this.done=true;this.flush();this.port.postMessage({type:'stopped',frames:this.total,reason});}
  process(inputs,outputs){
    for(const output of outputs)for(const plane of output)plane.fill(0);
    if(this.done)return false;const input=inputs[0];if(!input?.[0]?.length)return true;
    if(!this.started){this.started=true;this.port.postMessage({type:'started',time:currentFrame/sampleRate,rate:sampleRate});}
    for(let i=0;i<input[0].length;i++){
      if(this.total>=this.maxFrames){this.finish('limit');return false;}
      for(let c=0;c<this.channels;c++)this.planes[c][this.used]=input[c]?.[i]??input[0][i];
      this.used++;this.total++;if(this.used===4096)this.flush();
    }
    return true;
  }
}
registerProcessor('vital-voice-capture',VoiceCapture);
