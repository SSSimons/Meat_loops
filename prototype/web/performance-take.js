// Portable note capture: timestamps are seconds from the host audio clock.
// No timers, devices, DOM or audio buffers in the musical model.
export class PerformanceTake {
  constructor({ppq,bpm,startTime,channel,quantum=0,maxSeconds=300,maxNotes=4096}){
    if(![ppq,bpm,startTime,quantum,maxSeconds,maxNotes].every(Number.isFinite)||ppq<=0||bpm<=0||maxSeconds<=0||maxNotes<1)throw Error('Invalid recording clock');
    Object.assign(this,{ppq,bpm,startTime,channel,quantum:Math.max(0,quantum),maxSeconds,maxNotes});
    this.active=new Map();this.notes=[];this.finished=false;
  }
  tick(time){return Math.max(0,Math.min(this.maxSeconds,time-this.startTime))*this.ppq*this.bpm/60;}
  snap(tick){return this.quantum?Math.round(tick/this.quantum)*this.quantum:tick;}
  on(id,key,velocity,time){
    if(!Number.isFinite(time)||!Number.isInteger(key)||key<0||key>131||!Number.isFinite(velocity)||velocity<=0||velocity>128||this.finished||time<this.startTime||time>this.startTime+this.maxSeconds||this.notes.length+this.active.size>=this.maxNotes||this.active.has(id))return false;
    this.active.set(id,{key,velocity,start:this.snap(this.tick(time))});return true;
  }
  off(id,time){
    const n=this.active.get(id);if(!n)return;
    this.active.delete(id);const end=Number.isFinite(time)?this.snap(this.tick(time)):n.start;
    const note={...n,channel:this.channel,length:Math.max(this.quantum||1,end-n.start),pan:0,finePitch:120,slide:false,portamento:false,colorGroup:0,flags:0x4000};
    this.notes.push(note);return note;
  }
  finish(time){for(const id of [...this.active.keys()])this.off(id,time);this.finished=true;return this.notes.slice().sort((a,b)=>a.start-b.start||a.key-b.key);}
  get length(){return Math.max(this.ppq*4,Math.ceil(Math.max(1,...this.notes.map(n=>n.start+n.length))/(this.ppq*4))*this.ppq*4);}
}

export function countInBeat(time,startTime,bpm){return time>=startTime?0:Math.min(4,Math.max(1,5-Math.ceil((startTime-time)/(60/bpm))));}

export function performanceKeys(base=60){
  return Array.from({length:13},(_,i)=>({key:base+i,black:[1,3,6,8,10].includes((base+i)%12)}));
}
