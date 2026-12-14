import {performanceKeys} from './performance-take.js';
import {noteName} from './music.js';

let sequence=0;
const ns='http://www.w3.org/2000/svg';
const node=(tag,attrs={})=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};

// Original vector artwork with notched ivory keys, raised ebony sharps and a
// fallboard. The visible key groups are also the actual touch/keyboard targets.
export function renderPianoKeyboard(container,base){
  const id='vital-keys-'+sequence++,svg=node('svg',{viewBox:'0 0 960 420',preserveAspectRatio:'none',class:'real-piano',role:'group','aria-label':'Пианино: нажимайте белые и чёрные клавиши'});
  const defs=node('defs');defs.innerHTML=`
    <linearGradient id="${id}-case" x2="0" y2="1"><stop stop-color="#4d4f50"/><stop offset=".16" stop-color="#202425"/><stop offset=".8" stop-color="#101617"/><stop offset="1" stop-color="#53605f"/></linearGradient>
    <linearGradient id="${id}-ivory"><stop stop-color="#c4c4b7"/><stop offset=".045" stop-color="#f4f1df"/><stop offset=".45" stop-color="#fffdf0"/><stop offset=".92" stop-color="#e7e5d6"/><stop offset="1" stop-color="#b6b9b0"/></linearGradient>
    <linearGradient id="${id}-ivory-down"><stop stop-color="#b3b6ad"/><stop offset=".1" stop-color="#e8e8d8"/><stop offset=".8" stop-color="#e5e3d1"/><stop offset="1" stop-color="#b6c5b7"/></linearGradient>
    <linearGradient id="${id}-ebony"><stop stop-color="#05090a"/><stop offset=".13" stop-color="#303638"/><stop offset=".48" stop-color="#181e20"/><stop offset=".9" stop-color="#121719"/><stop offset="1" stop-color="#020607"/></linearGradient>
    <linearGradient id="${id}-ebony-down"><stop stop-color="#030606"/><stop offset=".15" stop-color="#171e1d"/><stop offset=".85" stop-color="#101615"/><stop offset="1" stop-color="#07100d"/></linearGradient>
    <linearGradient id="${id}-shine" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".15"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <pattern id="${id}-grain" width="7" height="19" patternUnits="userSpaceOnUse"><path d="M1 0v19M5 3v12" stroke="#706d52" stroke-opacity=".028" stroke-width=".6"/></pattern>`;
  svg.append(defs,node('rect',{width:960,height:420,rx:10,fill:`url(#${id}-case)`}),node('path',{d:'M12 23H948',stroke:'#868c85','stroke-opacity':.5}),node('rect',{x:14,y:30,width:932,height:380,rx:6,fill:'#0a0f10'}));
  const keys=performanceKeys(base),white=keys.filter(n=>!n.black),W=116,X=16,Y=32,H=372,BH=229,BW=72;
  const blackBoundaries=new Set();let index=0;
  for(const key of keys){if(key.black)blackBoundaries.add(index);else index++;}
  const makeGroup=(key,black)=>node('g',{'data-key':key,class:`piano-note ${black?'black':'white'}`,role:'button',tabindex:0,'aria-label':`Сыграть ${noteName(key)}`,style:`--pressed-fill:url(#${id}-${black?'ebony':'ivory'}-down)`});
  white.forEach((n,i)=>{
    const x=X+i*W,li=blackBoundaries.has(i)?BW/2+2:0,ri=blackBoundaries.has(i+1)?BW/2+2:0,g=makeGroup(n.key,false);
    const d=`M${x+li+1} ${Y}H${x+W-ri-1}V${Y+BH}H${x+W-1}V${Y+H-7}Q${x+W-1} ${Y+H} ${x+W-8} ${Y+H}H${x+8}Q${x+1} ${Y+H} ${x+1} ${Y+H-7}V${Y+BH}H${x+li+1}Z`;
    g.append(node('path',{d,class:'key-face',fill:`url(#${id}-ivory)`,stroke:'#8b9085','stroke-width':1}),node('path',{d,fill:`url(#${id}-grain)`,'pointer-events':'none'}),node('path',{d:`M${x+4} ${Y+H-13}H${x+W-4}`,stroke:'#fff9e8','stroke-opacity':.7,'pointer-events':'none'}),node('rect',{x:x+7,y:Y+H-7,width:W-14,height:3,rx:1,class:'key-light',fill:'#94cda3','pointer-events':'none'}));
    const label=node('text',{x:x+W/2,y:Y+H-27,'text-anchor':'middle',class:'key-name','pointer-events':'none',fill:'#6d786f'});label.textContent=noteName(n.key);g.append(label);svg.append(g);
  });
  index=0;
  for(const n of keys){
    if(!n.black){index++;continue;}
    const x=X+index*W-BW/2,g=makeGroup(n.key,true),hit=node('rect',{x,y:Y,width:BW,height:BH,fill:'transparent',class:'black-key-hit'});g.dataset.center=x+BW/2;g.append(hit);
    const d=`M${x} ${Y}H${x+BW}L${x+BW-2} ${Y+BH-6}Q${x+BW-3} ${Y+BH+3} ${x+BW-10} ${Y+BH+3}H${x+8}Q${x+1} ${Y+BH+3} ${x} ${Y+BH-6}Z`;
    g.append(node('path',{d:`M${x+3} ${Y+10}H${x+BW+4}V${Y+BH+7}H${x+2}Z`,fill:'#000','fill-opacity':.28,'pointer-events':'none'}),node('path',{d,class:'key-face',fill:`url(#${id}-ebony)`,stroke:'#020606','stroke-width':2}),node('path',{d:`M${x+8} ${Y+2}H${x+BW-8}L${x+BW-10} ${Y+BH-20}H${x+9}Z`,fill:`url(#${id}-shine)`,'pointer-events':'none'}),node('path',{d:`M${x+8} ${Y+BH-17}H${x+BW-8}`,stroke:'#7e8986','stroke-opacity':.35,'pointer-events':'none'}),node('rect',{x:x+11,y:Y+BH-9,width:BW-22,height:2,rx:1,class:'key-light',fill:'#9bd8a9','pointer-events':'none'}));
    const label=node('text',{x:x+BW/2,y:Y+BH-32,'text-anchor':'middle',class:'key-name','pointer-events':'none',fill:'#b4bdb9'});label.textContent=noteName(n.key);g.append(label);svg.append(g);
  }
  svg.append(node('rect',{x:16,y:25,width:928,height:12,fill:'#000','fill-opacity':.35,'pointer-events':'none'}));container.append(svg);
  const fit=()=>{
    const {width,height}=svg.getBoundingClientRect();if(!width||!height)return;
    const scale=960/width,ratio=(width/960)/(height/420);
    for(const g of svg.querySelectorAll('[data-key]')){
      const label=g.querySelector('.key-name'),x=Number(label.getAttribute('x')),y=Number(label.getAttribute('y'));
      label.setAttribute('font-size',Math.min(42,(g.classList.contains('black')?12:15)*scale));
      // Keep note labels at their physical font proportions even on tall phones.
      label.setAttribute('transform',`translate(${x} ${y}) scale(1 ${ratio}) translate(${-x} ${-y})`);
      const hit=g.querySelector('.black-key-hit');if(hit){const w=Math.min(W-2,Math.max(BW,44*scale));hit.setAttribute('x',Number(g.dataset.center)-w/2);hit.setAttribute('width',w);}
    }
  };
  const observer=new ResizeObserver(fit);observer.observe(svg);fit();return()=>observer.disconnect();
}
