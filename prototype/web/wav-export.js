// Host-independent RIFF encoder. Input PCM is never modified.
const formats={pcm16:{bits:16,bytes:2,tag:1},pcm24:{bits:24,bytes:3,tag:1},float32:{bits:32,bytes:4,tag:3}};
export function encodeWavDetailed(buffer,options={}){
 const format=options.format??'pcm16',spec=formats[format];if(!spec)throw new RangeError('Неподдерживаемый формат WAV.');
 if(!Number.isInteger(buffer?.length)||buffer.length<1||!Number.isInteger(buffer.sampleRate)||buffer.sampleRate<8000||buffer.sampleRate>192000||!Number.isInteger(buffer.numberOfChannels)||buffer.numberOfChannels<1)throw new TypeError('Некорректный аудиобуфер.');
 if(options.channels!==undefined&&!['mono','stereo'].includes(options.channels))throw new RangeError('Неподдерживаемые каналы WAV.');
 const channels=options.channels==='mono'?1:options.channels==='stereo'?2:Math.min(2,buffer.numberOfChannels),frames=buffer.length;
 const left=buffer.getChannelData(0),right=buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1));
 if(left.length!==frames||right.length!==frames)throw new TypeError('Некорректная длина PCM.');
 const mono=options.channels==='mono'&&buffer.numberOfChannels>1;
 const value=(f,c)=>mono?(left[f]+right[f])*.5:(c?right[f]:left[f]);
 let peak=0;for(let f=0;f<frames;f++)for(let c=0;c<channels;c++){const x=value(f,c);if(!Number.isFinite(x))throw new Error('WAV содержит некорректный PCM.');peak=Math.max(peak,Math.abs(x));}
 const gain=options.normalize&&peak>0?10**(-1/20)/peak:1,header=spec.tag===3?56:44,bytes=frames*channels*spec.bytes;
 if(bytes+header+(bytes&1)>0xffffffff)throw new RangeError('WAV превышает размер RIFF.');
 const out=new ArrayBuffer(header+bytes+(bytes&1)),view=new DataView(out);
 const text=(at,s)=>{for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i));};
 text(0,'RIFF');view.setUint32(4,out.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);
 view.setUint16(20,spec.tag,true);view.setUint16(22,channels,true);view.setUint32(24,buffer.sampleRate,true);view.setUint32(28,buffer.sampleRate*channels*spec.bytes,true);view.setUint16(32,channels*spec.bytes,true);view.setUint16(34,spec.bits,true);
 if(spec.tag===3){text(36,'fact');view.setUint32(40,4,true);view.setUint32(44,frames,true);}
 text(header-8,'data');view.setUint32(header-4,bytes,true);
 let cursor=header,clippedSamples=0,seed=0x51294ab;
 const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
 const scale=2**(spec.bits-1),dither=options.dither===true&&spec.tag===1;
 for(let f=0;f<frames;f++)for(let c=0;c<channels;c++){
  let x=value(f,c)*gain;
  if(spec.tag===3)view.setFloat32(cursor,x,true);
  else{
   if(Math.abs(x)>1)clippedSamples++;x=Math.max(-1,Math.min(1,x));
   const integer=Math.max(-scale,Math.min(scale-1,Math.round(x*(x<0?scale:scale-1)+(dither?random()-random():0))));
   if(spec.bits===16)view.setInt16(cursor,integer,true);
   else{view.setUint8(cursor,integer&255);view.setUint8(cursor+1,(integer>>8)&255);view.setUint8(cursor+2,(integer>>16)&255);}
  }
  cursor+=spec.bytes;
 }
 return {data:out,peak,gain,clippedSamples,format,channels,sampleRate:buffer.sampleRate,duration:frames/buffer.sampleRate};
}
export function encodeWav(buffer,options){return encodeWavDetailed(buffer,options).data;}
