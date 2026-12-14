// Lossless transport of browser float PCM: no resampling, gain or normalization.
export const MAX_RECORDING_BYTES=32*1024*1024;
export class RecordingPCM{
  constructor(rate,channels,maxBytes=MAX_RECORDING_BYTES){
    if(!Number.isInteger(rate)||rate<8000||rate>192000||![1,2].includes(channels))throw new Error('Неподдерживаемый формат записи.');
    this.rate=rate;this.channels=channels;this.frames=0;this.chunks=[];this.maxFrames=Math.floor((maxBytes-56)/(channels*4));this.peak=0;
  }
  append({offset,planes}){
    if(offset!==this.frames||!Array.isArray(planes)||planes.length!==this.channels)throw new Error('Нарушена последовательность аудиозаписи.');
    const frames=planes[0]?.length;
    if(!frames||planes.some(p=>!(p instanceof Float32Array)||p.length!==frames)||this.frames+frames>this.maxFrames)throw new Error('Некорректный размер аудиозаписи.');
    let peak=0;for(const p of planes)for(const x of p){if(!Number.isFinite(x))throw new Error('Некорректный PCM.');peak=Math.max(peak,Math.abs(x));}
    this.peak=peak;this.frames+=frames;this.chunks.push(planes);return frames;
  }
  get duration(){return this.frames/this.rate;}
  wav(){
    if(!this.frames)throw new Error('В записи нет аудиоданных.');
    const bytes=this.frames*this.channels*4,out=new ArrayBuffer(56+bytes),v=new DataView(out);
    const text=(at,s)=>[...s].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)));
    text(0,'RIFF');v.setUint32(4,out.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);
    v.setUint16(20,3,true);v.setUint16(22,this.channels,true);v.setUint32(24,this.rate,true);v.setUint32(28,this.rate*this.channels*4,true);
    v.setUint16(32,this.channels*4,true);v.setUint16(34,32,true);text(36,'fact');v.setUint32(40,4,true);v.setUint32(44,this.frames,true);
    text(48,'data');v.setUint32(52,bytes,true);let at=56;
    for(const chunk of this.chunks)for(let i=0;i<chunk[0].length;i++)for(const plane of chunk){v.setFloat32(at,plane[i],true);at+=4;}
    return out;
  }
}
