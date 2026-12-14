import {automationSegments,compileAutomation,tempoClock} from './automation.js';

export const TRANSPORT_MODE_KEY='vital.transportDisplay';
const nonnegative=value=>Number.isFinite(value)?Math.max(0,value):0;
const pad=value=>String(value).padStart(2,'0');
export function readTransportMode(storage){
  try{return (storage??globalThis.localStorage)?.getItem(TRANSPORT_MODE_KEY)==='seconds'?'seconds':'bars';}catch{return 'bars';}
}
export function saveTransportMode(mode,storage){
  try{(storage??globalThis.localStorage)?.setItem(TRANSPORT_MODE_KEY,mode==='seconds'?'seconds':'bars');}catch{}
}
export const nextTransportMode=mode=>mode==='seconds'?'bars':'seconds';
export function formatMusicalPosition(tick,ppq){
  const beat=nonnegative(tick)/(Number.isFinite(ppq)&&ppq>0?ppq:96);
  return `${String(Math.floor(beat/4)+1).padStart(3,'0')} : ${pad(Math.floor(beat%4)+1)} : ${pad(Math.min(99,Math.floor((beat%1)*100+1e-8)))}`;
}
export function formatElapsedTime(seconds){
  const hundredths=Math.floor(Math.min(nonnegative(seconds),Number.MAX_SAFE_INTEGER/100)*100+1e-8),whole=Math.floor(hundredths/100);
  const hours=Math.floor(whole/3600),minutes=Math.floor(whole/60)%60;
  return `${hours?hours+':':''}${pad(hours?minutes:Math.floor(whole/60))}:${pad(whole%60)}.${pad(hundredths%100)}`;
}
// Project edits invalidate this cache in render(); animation only evaluates it.
// Playing uses the engine's clock so both counters follow the same tempo map.
export function createTransportClockCache(){
  let cached=null;
  return {
    invalidate(){cached=null;},
    get(project,mode,patternId,playingClock){
      if(playingClock)return playingClock;
      if(!cached||cached.project!==project||cached.mode!==mode||cached.patternId!==patternId||cached.bpm!==project.bpm||cached.ppq!==project.ppq){
        cached={project,mode,patternId,bpm:project.bpm,ppq:project.ppq,clock:tempoClock(project,compileAutomation(automationSegments(project,mode,patternId)))};
      }
      return cached.clock;
    }
  };
}
