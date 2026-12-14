// Stereo capture into bounded transferable chunks; destination is silent mono.
class ExportTap extends AudioWorkletProcessor{
 constructor(options){super();const p=options.processorOptions;this.skip=p.skipFrames;this.frames=p.frames;this.at=0;this.used=0;this.block=16384;this.planes=[new Float32Array(this.block),new Float32Array(this.block)];}
 flush(){if(!this.used)return;const planes=this.planes.map(p=>this.used===this.block?p:p.slice(0,this.used));this.port.postMessage({type:'pcm',planes},planes.map(p=>p.buffer));this.planes=[new Float32Array(this.block),new Float32Array(this.block)];this.used=0;}
 process(inputs,outputs){
  for(const c of outputs[0]||[])c.fill(0);
  const input=inputs[0]||[],count=outputs[0]?.[0]?.length||128;
  for(let i=0;i<count;i++){
   if(this.skip>0){this.skip--;continue;}if(this.at>=this.frames)break;
   this.planes[0][this.used]=input[0]?.[i]??0;this.planes[1][this.used]=input[1]?.[i]??input[0]?.[i]??0;this.used++;this.at++;
   if(this.used===this.block)this.flush();
  }
  if(this.at===this.frames){this.flush();this.port.postMessage({type:'end',frames:this.at});this.at++;return false;}return true;
 }
}
registerProcessor('vital-export-tap',ExportTap);
