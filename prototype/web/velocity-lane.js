const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const VELOCITY_PADDING=7;
export function velocityAt(y,height){return Math.round(clamp((height-VELOCITY_PADDING-y)/Math.max(1,height-2*VELOCITY_PADDING),0,1)*128);}
export function velocityMarkers(notes,channel,ppq,zoom,scroll,width,height){
  return notes.filter(n=>n.channel===channel).map(note=>({note,x:note.start/ppq*zoom-scroll,
    y:height-VELOCITY_PADDING-clamp(note.velocity,0,128)/128*(height-2*VELOCITY_PADDING),
    cap:Math.max(6,Math.min(24,note.length/ppq*zoom-2))})).filter(m=>m.x+m.cap>=0&&m.x<=width);
}
export function velocityHit(markers,x,y,selected){
  return markers.filter(m=>Math.abs(x-m.x)<=6||(x>=m.x&&x<=m.x+m.cap&&Math.abs(y-m.y)<=7))
    .sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y)||Number(b.note.id===selected)-Number(a.note.id===selected)||Math.abs(x-a.x)-Math.abs(x-b.x))[0]?.note;
}
// Finger hit areas are wider than the visual dot. Desktop hit testing above is
// intentionally unchanged. Limit vertical distance for caps, preserve stems.
export function velocityTouchHit(markers,x,y,selected){
  return markers.filter(m=>Math.abs(x-m.x)<=18||(x>=m.x&&x<=m.x+m.cap&&Math.abs(y-m.y)<=18))
    .sort((a,b)=>{
      const score=m=>(x-m.x)**2+Math.min(18,Math.abs(y-m.y))**2;
      return score(a)-score(b)||Number(b.note.id===selected)-Number(a.note.id===selected);
    })[0]?.note;
}
