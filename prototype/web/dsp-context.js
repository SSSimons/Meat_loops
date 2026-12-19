import {prepareSytrus} from './sytrus-voice.js';
import {prepareWaveTraveller} from './wave-traveller-voice.js';
const pending=new WeakMap(),prepared=new WeakSet();
export function prepareDsp(context){
  if(!context.audioWorklet||typeof globalThis.AudioWorkletNode!=='function')return Promise.resolve(false);
  if(!pending.has(context))pending.set(context,Promise.all([
    Promise.all(['multiband-compressor-worklet.js','transient-worklet.js','fruity-filter-worklet.js','fast-dist-worklet.js','delay-bank-worklet.js','delay2-worklet.js','clipper-worklet.js','motion-worklet.js','mixer-worklet.js','insert-eq-worklet.js','night-fx-worklet.js','night-classic-worklet.js','flex-limiter-worklet.js','patcher-modulation-worklet.js','flangus-worklet.js','waveshaper-worklet.js','stroll-effects-worklet.js','fast-lp-worklet.js','peak-controller-worklet.js','pitch-shifter-worklet.js','pitcher-worklet.js','love-philter-worklet.js','distructor-worklet.js','vintage-chorus-worklet.js','stereo-shaper-worklet.js','vintage-phaser-worklet.js','hyperchorus-worklet.js','spreader-worklet.js','panomatic-worklet.js'].map(name=>context.audioWorklet.addModule(new URL(name,import.meta.url))))
      .then(()=>{prepared.add(context);return true;}).catch(error=>{console.warn('Meat Loops: AudioWorklet эффектов недоступен, используется WaveShaper.',error);return false;}),
    prepareSytrus(context).catch(error=>{console.warn('Meat Loops: не удалось подготовить FM6.',error);return false;}),
    prepareWaveTraveller(context).catch(error=>{console.warn('Meat Loops: не удалось подготовить скретч-движок.',error);return false;}),
  ]).then(([effectsReady])=>effectsReady));
  return pending.get(context);
}
export const hasDsp=context=>prepared.has(context);
