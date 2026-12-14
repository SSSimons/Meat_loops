// PCM -> bounded WAV chunks. Sink is supplied by a host (browser disk/native file).
const formats={pcm16:{bits:16,bytes:2,tag:1},pcm24:{bits:24,bytes:3,tag:1},float32:{bits:32,bytes:4,tag:3}};
export function wavStreamHeader({frames,sampleRate,channels,format='pcm24'}){
 const spec=formats[format];if(!spec||!Number.isSafeInteger(frames)||frames<1||!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>192000||![1,2].includes(channels))throw new RangeError('Invalid WAV dimensions');
 const bytes=frames*channels*spec.bytes;if(!Number.isSafeInteger(bytes))throw new RangeError('WAV size exceeds safe integer range');
 const ordinary=spec.tag===3?56:44,rf64=bytes+ordinary+(bytes&1)-8>0xffffffff,header=ordinary+(rf64?36:0),out=new Uint8Array(header),v=new DataView(out.buffer);
 const text=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
 text(0,rf64?'RF64':'RIFF');v.setUint32(4,rf64?0xffffffff:header+bytes+(bytes&1)-8,true);text(8,'WAVE');let at=12;
 if(rf64){text(at,'ds64');v.setUint32(at+4,28,true);v.setBigUint64(at+8,BigInt(header+bytes+(bytes&1)-8),true);v.setBigUint64(at+16,BigInt(bytes),true);v.setBigUint64(at+24,BigInt(frames),true);v.setUint32(at+32,0,true);at+=36;}
 text(at,'fmt ');v.setUint32(at+4,16,true);v.setUint16(at+8,spec.tag,true);v.setUint16(at+10,channels,true);v.setUint32(at+12,sampleRate,true);v.setUint32(at+16,sampleRate*channels*spec.bytes,true);v.setUint16(at+20,channels*spec.bytes,true);v.setUint16(at+22,spec.bits,true);at+=24;
 if(spec.tag===3){text(at,'fact');v.setUint32(at+4,4,true);v.setUint32(at+8,Math.min(frames,0xffffffff),true);at+=12;}
 text(at,'data');v.setUint32(at+4,rf64?0xffffffff:bytes,true);
 return {header:out,dataBytes:bytes,fileBytes:header+bytes+(bytes&1),rf64,...spec};
}
export function createWavChunkEncoder({frames,sampleRate,sourceChannels=2,format='pcm24',channels='stereo',gain=1,dither=false}){
 if(!['stereo','mono'].includes(channels)||![1,2].includes(sourceChannels)||!Number.isFinite(gain)||gain<0)throw new TypeError('Invalid WAV options');
 const count=channels==='mono'?1:2,description=wavStreamHeader({frames,sampleRate,channels:count,format});let seed=0x51294ab,encoded=0,peak=0,clippedSamples=0;
 const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
 return {...description,channels:count,
  encode(planes){
   const length=planes[0]?.length;if(!length||planes.length!==sourceChannels||planes.some(p=>p.length!==length)||encoded+length>frames)throw new Error('Invalid WAV chunk sequence');
   const out=new Uint8Array(length*count*description.bytes),v=new DataView(out.buffer),scale=2**(description.bits-1);let at=0;
   for(let f=0;f<length;f++)for(let c=0;c<count;c++){
    const left=planes[0][f],right=planes[sourceChannels-1][f];let x=count===1&&sourceChannels===2?(left+right)*.5:(c?right:left);
    if(!Number.isFinite(x))throw new Error('Nonfinite export PCM');peak=Math.max(peak,Math.abs(x));x*=gain;
    if(description.tag===3)v.setFloat32(at,x,true);
    else{if(Math.abs(x)>1)clippedSamples++;x=Math.max(-1,Math.min(1,x));const n=Math.max(-scale,Math.min(scale-1,Math.round(x*(x<0?scale:scale-1)+(dither?random()-random():0))));
     if(description.bits===16)v.setInt16(at,n,true);else{v.setUint8(at,n&255);v.setUint8(at+1,(n>>8)&255);v.setUint8(at+2,(n>>16)&255);}}
    at+=description.bytes;
   }encoded+=length;return out;
  },
  finish(){if(encoded!==frames)throw new Error(`Incomplete WAV: ${encoded}/${frames} frames`);return {peak,gain,clippedSamples,frames,channels:count,format,sampleRate,duration:frames/sampleRate,bytes:description.fileBytes,rf64:description.rf64};},
 };
}
export class DiskWavSink{
 constructor(storage,options={}){this.storage=storage;this.options=options;this.frames=0;this.peak=0;this.queue=Promise.resolve();this.failure=null;this.closed=false;}
 async begin(meta){
  this.meta=meta;this.encoder=createWavChunkEncoder({...meta,channels:'stereo',sourceChannels:meta.channels,...this.options});
  this.writer=await this.storage.create(this.options.normalize?'source.f32':'export.wav');
  if(!this.options.normalize)await this.writer.write(this.encoder.header);
 }
 append(planes){
  this.queue=this.queue.then(async()=>{
   const n=planes[0]?.length;if(!n||planes.length!==this.meta.channels||planes.some(p=>p.length!==n)||this.frames+n>this.meta.frames)throw new Error('Export PCM sequence is invalid');
   if(this.options.normalize){
    const raw=new Uint8Array(n*this.meta.channels*4),v=new DataView(raw.buffer);let at=0;
    for(let i=0;i<n;i++){const l=planes[0][i],r=planes[this.meta.channels-1][i];if(!Number.isFinite(l)||!Number.isFinite(r))throw new Error('Nonfinite export PCM');
     this.peak=Math.max(this.peak,this.options.channels==='mono'?Math.abs((l+r)*.5):Math.abs(l),this.options.channels==='mono'?0:Math.abs(r));
     for(const p of planes){v.setFloat32(at,p[i],true);at+=4;}}
    await this.writer.write(raw);
   }else await this.writer.write(this.encoder.encode(planes));
   this.frames+=n;this.options.onProgress?.({phase:'render',frames:this.frames,totalFrames:this.meta.frames});
  }).catch(error=>{this.failure ||= error;throw error;});
  // Observe immediately even when called by a MessagePort callback.
  this.queue.catch(()=>{});return this.queue;
 }
 async drain(){await this.queue;if(this.failure)throw this.failure;}
 async finish(){
  await this.drain();if(this.frames!==this.meta.frames)throw new Error('Incomplete export PCM');
  if(this.options.normalize){
   await this.writer.close();this.writer=null;const source=await this.storage.read('source.f32');
   this.encoder=createWavChunkEncoder({...this.meta,channels:'stereo',sourceChannels:this.meta.channels,...this.options,gain:this.peak>0?10**(-1/20)/this.peak:1});
   this.writer=await this.storage.create('export.wav');await this.writer.write(this.encoder.header);
   for(let at=0;at<this.meta.frames;at+=16384){
    const length=Math.min(16384,this.meta.frames-at),raw=await source.slice(at*this.meta.channels*4,(at+length)*this.meta.channels*4).arrayBuffer(),v=new DataView(raw),planes=Array.from({length:this.meta.channels},()=>new Float32Array(length));let cursor=0;
    for(let i=0;i<length;i++)for(const p of planes){p[i]=v.getFloat32(cursor,true);cursor+=4;}
    await this.writer.write(this.encoder.encode(planes));this.options.onProgress?.({phase:'encode',frames:at+length,totalFrames:this.meta.frames});
   }
  }
  const result=this.encoder.finish();if(this.encoder.dataBytes&1)await this.writer.write(new Uint8Array(1));await this.writer.close();this.writer=null;this.closed=true;
  if(this.options.normalize)await this.storage.remove('source.f32');
  return {...result,file:await this.storage.read('export.wav')};
 }
 async abort(){try{await this.drain();}catch{}try{await this.writer?.abort();}finally{this.writer=null;await this.storage.dispose();}}
}
export async function createDiskWavSink(options){
 if(!globalThis.navigator?.storage?.getDirectory)throw new Error('Для дискового экспорта нужен современный браузер через HTTPS или localhost.');
 const root=await navigator.storage.getDirectory(),exports=await root.getDirectoryHandle('vital-wav-exports-v1',{create:true});
 // Only our generated, expired temporary export directories are eligible.
 for await(const [name] of exports.entries()){const match=/^wav-(\d+)-[a-f0-9-]+$/.exec(name);if(match&&Date.now()-Number(match[1])>86400000)try{await exports.removeEntry(name,{recursive:true});}catch{}}
 const name=`wav-${Date.now()}-${crypto.randomUUID()}`,dir=await exports.getDirectoryHandle(name,{create:true});
 return new DiskWavSink({async create(n){const h=await dir.getFileHandle(n,{create:true});return h.createWritable();},async read(n){return (await dir.getFileHandle(n)).getFile();},async remove(n){await dir.removeEntry(n);},async dispose(){await exports.removeEntry(name,{recursive:true});}},options);
}
