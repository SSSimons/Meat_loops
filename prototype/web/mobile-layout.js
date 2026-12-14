// UI decisions only: never persist device/layout state inside a music project.
export const MOBILE_PANELS=['playlist','piano','rack','mixer','browser','perform'];
export function mobileLayout({width,height,coarse=false,preference='auto'}){
  if(preference==='desktop')return false;
  if(preference==='mobile')return true;
  return width<=700||(coarse&&Math.min(width,height)<=900&&Math.max(width,height)<=1400);
}
export function mobilePreference(value){return ['auto','mobile','desktop'].includes(value)?value:'auto';}
export function panPosition(start,point){
  return {left:Math.max(0,start.left+start.x-point.x),top:Math.max(0,start.top+start.y-point.y)};
}
