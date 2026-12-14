import {flexLimiterSettings} from './flex-limiter.js';
import {normalizeFlexPatch} from './flex-model.js';
// Align generator outputs before host channel controls and insert routing.
// The existing mixer PDC then aligns insert chains as before.
export function sourceLatencyPlan(project,rate=48000){
  const channels=new Map();let maximum=0,memoryBytes=0;
  for(const c of project.channels||[]){
    const settings=c.kind==='synth'&&c.instrument?.engine==='flex'?flexLimiterSettings(normalizeFlexPatch(c.instrument.flexPatch),rate):null;
    const frames=settings?.latencySamples||0;
    if(!Number.isSafeInteger(frames)||frames<0||frames>rate*2)throw new Error('Задержка инструмента превышает бюджет PDC.');
    maximum=Math.max(maximum,frames);memoryBytes+=settings?.memoryBytes||0;channels.set(c.id,frames);
  }
  const enabled=project.mixer?.pdc!==false;
  if(enabled)for(const frames of channels.values())memoryBytes+=(maximum-frames+1)*8;
  if(memoryBytes>64*1024*1024)throw new Error('Динамические инструменты и их PDC превышают бюджет 64 МБ.');
  return {enabled,maximum,latencySamples:enabled?maximum:0,memoryBytes,channels,
    padding:id=>enabled?Math.max(0,maximum-(channels.get(id)||0)):0};
}
