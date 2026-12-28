// Host adapter only. A native ASIO host must supply an FFT convolution engine.
// Embedded IR is project data, never loaded from an FL Studio installation.
import {readPcmWave} from './sampler.js';
import {createPatcherPrimitive} from './patcher-primitives.js';
import {reverbStereoSideGain} from './reverb-dsp.js';
export function normalizeConvolver(effect){
  const {inputSeparation=0,wetSeparation=0}=effect??{};
  if(typeof effect?.impulseWave!=='string'||effect.impulseWave.length>5600000||!/^[A-Za-z0-9+/]*={0,2}$/.test(effect.impulseWave)||
    !Number.isInteger(effect.impulseFrames)||effect.impulseFrames<1||
    !Number.isInteger(effect.impulseRate)||effect.impulseRate<8000||effect.impulseRate>192000||
    effect.impulseFrames>effect.impulseRate*10||![1,2].includes(effect.impulseChannels)||
    ![inputSeparation,wetSeparation].every(x=>Number.isFinite(x)&&Math.abs(x)<=1)||
    ![effect.dryGain,effect.wetGain].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1))return null;
  return {...effect,inputSeparation,wetSeparation,type:'convolver',impulseSeconds:effect.impulseFrames/effect.impulseRate,normalizeImpulse:false,approximate:true};
}
export function convolverSeparationMatrix(value){
  const side=reverbStereoSideGain(value),same=(1+side)/2,cross=(1-side)/2;
  return [same,cross,cross,same];
}
export const convolverMemoryBytes=(e,rate)=>e.impulseFrames*e.impulseChannels*4+
  Math.ceil(e.impulseFrames*rate/e.impulseRate)*e.impulseChannels*4*16;
export function createConvolver(context,raw){
  const effect=normalizeConvolver(raw);if(!effect)throw new Error('Unsupported embedded convolution state');
  const bytes=Uint8Array.from(atob(effect.impulseWave),c=>c.charCodeAt(0));
  // Validate dimensions before the PCM reader can allocate from untrusted WAV.
  const probe={createBuffer(channels,frames,rate){
    if(channels!==effect.impulseChannels||frames!==effect.impulseFrames||rate!==effect.impulseRate)
      throw new Error('Impulse dimensions differ from declared bounds');
    return context.createBuffer(channels,frames,rate);
  }};
  const decoded=readPcmWave(bytes.buffer,probe);if(!decoded)throw new Error('Unsupported impulse PCM');
  const source=decoded.buffer;
  for(let c=0;c<source.numberOfChannels;c++)for(const value of source.getChannelData(c))
    if(Math.abs(value)>32)throw new Error('Impulse PCM exceeds supported headroom');
  // Browser Convolver requires context-rate IR. Windowed sinc resampling runs
  // at preparation only; normalization is disabled to preserve imported gain.
  let impulse=source;
  if(source.sampleRate!==context.sampleRate){
    const frames=Math.ceil(source.length*context.sampleRate/source.sampleRate),ratio=source.sampleRate/context.sampleRate;
    impulse=context.createBuffer(source.numberOfChannels,frames,context.sampleRate);
    const cutoff=Math.min(1,1/ratio);
    for(let c=0;c<source.numberOfChannels;c++){
      const input=source.getChannelData(c),output=impulse.getChannelData(c);
      for(let i=0;i<frames;i++){
        const position=i*ratio,center=Math.floor(position);let sum=0,weight=0;
        for(let j=center-24;j<=center+24;j++){
          const distance=position-j;if(Math.abs(distance)>=24)continue;
          const x=distance*cutoff,w=(x===0?1:Math.sin(Math.PI*x)/(Math.PI*x))*cutoff*(.5+.5*Math.cos(Math.PI*distance/24));
          weight+=w;if(j>=0&&j<input.length)sum+=input[j]*w;
        }
        output[i]=weight?sum/weight:0;
      }
    }
  }
  const input=context.createGain(),output=context.createGain(),dry=context.createGain(),wet=context.createGain();
  dry.gain.value=effect.dryGain;wet.gain.value=effect.wetGain;input.connect(dry).connect(output);
  const nodes=[input,output,dry,wet];
  const separate=(source,value)=>{
    if(!value)return source;
    const stage=createPatcherPrimitive(context,{type:'stereoMatrix',matrix:convolverSeparationMatrix(value)});
    source.connect(stage.input);nodes.push(...stage.nodes);return stage.output;
  };
  const send=separate(input,effect.inputSeparation);
  separate(wet,effect.wetSeparation).connect(output);
  let processor,disposed=false;
  const install=()=>{
    if(processor){send.disconnect(processor);processor.disconnect();processor.buffer=null;}
    processor=context.createConvolver();processor.normalize=false;processor.buffer=impulse;
    send.connect(processor).connect(wet);
  };
  install();
  return {input,output,nodes,processorErrors:[],latencySamples:0,
    resetState(){if(!disposed)install();},
    disconnect(){if(disposed)return;disposed=true;processor.disconnect();processor.buffer=null;for(const n of nodes)n.disconnect();}};
}
