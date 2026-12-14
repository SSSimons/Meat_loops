import {eqResponse} from './master-effects.js';
export function drawEq(canvas,effect,sampleRate=48000){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  ctx.fillStyle='#23343a';ctx.fillRect(0,0,w,h);
  const x=f=>Math.log(f/20)/Math.log(1000)*w,y=db=>h/2-db*h/72;
  ctx.strokeStyle='#41535a';ctx.lineWidth=1;
  for(const f of [100,1000,10000]){ctx.beginPath();ctx.moveTo(x(f),0);ctx.lineTo(x(f),h);ctx.stroke();}
  for(const db of [-24,-12,0,12,24]){ctx.beginPath();ctx.moveTo(0,y(db));ctx.lineTo(w,y(db));ctx.stroke();}
  ctx.strokeStyle='#b9d78e';ctx.lineWidth=2;ctx.beginPath();
  for(let i=0;i<w;i++){const frequency=20*1000**(i/(w-1)),db=20*Math.log10(Math.max(1e-10,eqResponse(effect,Math.min(frequency,sampleRate*.499),sampleRate)));
    const height=Math.max(-h,Math.min(2*h,y(db)));if(i===0)ctx.moveTo(i,height);else ctx.lineTo(i,height);}
  ctx.stroke();ctx.fillStyle='#c5d3d7';ctx.font='12px sans-serif';ctx.fillText('20 Hz',5,h-5);ctx.fillText('1 kHz',x(1000)+5,h-5);ctx.fillText('20 kHz',w-48,h-5);
}
