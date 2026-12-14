// Gesture geometry only; editor transactions and scrolling belong to the UI host.
export class TwoFingerPan {
  constructor(){this.points=new Map();this.locked=false;this.origin=null;}
  center(){const p=[...this.points.values()].slice(0,2);return{x:p.reduce((s,v)=>s+v.x,0)/p.length,y:p.reduce((s,v)=>s+v.y,0)/p.length};}
  down(id,point,scroll){
    this.points.set(id,point);
    if(this.points.size===2&&!this.locked){this.locked=true;this.origin={...this.center(),...scroll};return true;}
    return false;
  }
  move(id,point){
    if(!this.points.has(id))return null;this.points.set(id,point);
    if(!this.origin||this.points.size<2)return null;
    const center=this.center();return{left:Math.max(0,this.origin.left+this.origin.x-center.x),top:Math.max(0,this.origin.top+this.origin.y-center.y)};
  }
  up(id){this.points.delete(id);if(this.points.size<2)this.origin=null;if(!this.points.size)this.locked=false;}
  reset(){this.points.clear();this.locked=false;this.origin=null;}
}
