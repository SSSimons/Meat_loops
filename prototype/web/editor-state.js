// Host-independent editor state; no audio devices, DOM or project serialization.
// Relative snapping keeps the original offset of imported off-grid events.
export function dragGridTick(start,pixelDelta,pixelsPerBeat,ppq,step,free=false){
  const ticks=pixelDelta/pixelsPerBeat*ppq;
  return Math.max(0,start+(free?ticks:Math.round(ticks/step)*step));
}

// Follow the cell under the pointer, retaining the cell grabbed inside a clip.
// This avoids a half-cell dead zone and does not jump long clips on pickup.
export function pointerGridTick(start,pointerTick,grabTick,step,free=false){
  const delta=free?pointerTick-grabTick:(Math.floor(pointerTick/step)-Math.floor(grabTick/step))*step;
  return Math.max(0,start+delta);
}

export function cloneEvent(source,id,placement={}){
  return {...structuredClone(source),...placement,id};
}

export class NoteMemory {
  constructor(){this.channels=new Map();}
  get(channel){return this.channels.get(channel);}
  remember(note){this.channels.set(note.channel,structuredClone(note));}
  update(channel,changes){this.channels.set(channel,{...this.get(channel),...structuredClone(changes),channel});}
  create(placement,defaults){return cloneEvent({...defaults,...this.get(placement.channel)},placement.id,placement);}
}

export class PlaybackMarkers {
  constructor(){this.positions=new Map();}
  key(mode,patternId){return mode==='song'?'song':`pattern:${patternId}`;}
  get(mode,patternId){return this.positions.get(this.key(mode,patternId))||0;}
  select(mode,patternId,tick,end){
    const value=Math.min(Math.max(0,Number.isFinite(tick)?tick:0),Math.max(0,end-.0001));
    this.positions.set(this.key(mode,patternId),value);return value;
  }
}
