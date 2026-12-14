// Independent cached clip pitch processing; never runs in the realtime callback.
import {PitchShifterKernel} from './pitch-shifter-dsp.js';
const yieldTask=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(resolve=>{
  const channel=new MessageChannel();channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};channel.port2.postMessage(0);
});

export function clipPitchCents(channel){
  const s=channel?.sampler?.stretching;
  return s?.mode===5&&s.timeRaw===0&&s.multiplier===1&&Number.isFinite(s.pitchCents)&&Math.abs(s.pitchCents)<=1200?s.pitchCents:0;
}

export class ClipPitchCache{
  constructor(){this.entries=new Map();this.bytes=0;}
  prune(active){for(const [source,variants] of this.entries)if(!active.has(source)){for(const buffer of variants.values())this.bytes-=buffer.length*buffer.numberOfChannels*4;this.entries.delete(source);}}
  get(source,cents){
    if(!cents)return source;
    const buffer=this.entries.get(source)?.get(cents);
    if(!buffer)throw new Error('Сдвиг высоты аудиоклипа ещё не подготовлен. Перезапустите воспроизведение.');
    return buffer;
  }
  async prepare(context,source,cents,isCurrent=()=>true){
    if(!cents)return source;
    if(this.entries.get(source)?.has(cents))return this.get(source,cents);
    const bytes=source.length*source.numberOfChannels*4;
    if(source.numberOfChannels>2||bytes+this.bytes>64*1024*1024)throw new Error('Подготовка pitch аудиоклипов превышает бюджет 64 МБ или поддерживаемое стерео.');
    const kernel=new PitchShifterKernel({pitchCents:cents,formantCents:cents,correction:1,mix:1,durationSeconds:.05,density:3,engine:'fft',analysisChannel:0,detectorQuality:1},source.sampleRate);
    const output=context.createBuffer(source.numberOfChannels,source.length,source.sampleRate);
    const left=source.getChannelData(0),right=source.getChannelData(1<source.numberOfChannels?1:0);
    const dstL=output.getChannelData(0),dstR=source.numberOfChannels>1?output.getChannelData(1):null;
    const total=source.length+kernel.latencySamples;
    for(let base=0;base<total;base+=16384){
      if(!isCurrent())return null;
      const end=Math.min(total,base+16384);
      for(let i=base;i<end;i++){
        const y=kernel.process(i<source.length?left[i]:0,i<source.length?right[i]:0),at=i-kernel.latencySamples;
        if(at>=0){dstL[at]=y[0];if(dstR)dstR[at]=y[1];}
      }
      if(end<total)await yieldTask();
    }
    if(!isCurrent())return null;
    let variants=this.entries.get(source);if(!variants){variants=new Map();this.entries.set(source,variants);}
    variants.set(cents,output);this.bytes+=bytes;return output;
  }
}
