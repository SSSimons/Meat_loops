// Portable scratch playback. No host, device, files or Web Audio dependencies.
const finite=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;

export function normalizeWaveTraveller(value){
  if(value?.version!==1||!Array.isArray(value.patches)||value.patches.length!==120)throw new Error('Некорректное состояние Wave Traveller.');
  const curve=points=>{
    if(!Array.isArray(points)||points.length<2||points.length>256)throw new Error('Некорректная кривая скретча.');
    return Array.from(points,(p,i)=>{
      if(!finite(p?.x,0,1)||!finite(p.y,0,1)||!finite(p.tension,0,1)||![1,2,6].includes(p.mode)||i&&p.x<=points[i-1].x||i===0&&p.x!==0||i===points.length-1&&p.x!==1)throw new Error('Неподдерживаемая кривая скретча.');
      return {x:p.x,y:p.y,tension:p.tension,mode:p.mode};
    });
  };
  return {version:1,sourceVersion:1000005,selectedKey:Math.max(0,Math.min(119,Math.round(value.selectedKey)||0)),patches:Array.from(value.patches,(p,key)=>{
    if(p?.key!==key||!finite(p.steps,.125,8)||!finite(p.speed,.25,4)||!finite(p.attackMs,0,10000)||!finite(p.releaseMs,0,10000)||!finite(p.start,0,1)||!finite(p.end,0,1)||p.end<=p.start||!['tempo','absolute'].includes(p.timeMode)||!Array.isArray(p.gates)||!p.gates.length||p.gates.length>256)throw new Error('Некорректная клавиша скретча.');
    const gates=Array.from(p.gates,(g,i)=>{
      if(!finite(g?.x,0,1)||typeof g.enabled!=='boolean'||i&&g.x<p.gates[i-1].x)throw new Error('Некорректный гейт скретча.');
      return {x:g.x,enabled:g.enabled};
    });
    return {key,name:String(p.name||'').slice(0,150),steps:p.steps,speed:p.speed,attackMs:p.attackMs,releaseMs:p.releaseMs,start:p.start,end:p.end,timeMode:p.timeMode,gates,travel:curve(p.travel),volume:curve(p.volume)};
  })};
}

function weight(t,point){
  if(point.mode===2)return .5-.5*Math.cos(Math.PI*t);
  if(point.mode!==6||Math.abs(point.tension-.5)<1e-7)return t;
  const p=Math.max(.00001,Math.min(.99999,point.tension)),bend=(1-2*p)/(p*p);
  return Math.expm1(t*Math.log1p(bend))/bend;
}

export function compileScratchCurve(points){
  const table=new Float32Array(1024);let cursor=1;
  for(let segment=0;segment<points.length-1;segment++){
    const a=points[segment],b=points[segment+1],count=Math.max(2,Math.round((b.x-a.x)*1023));
    cursor=Math.max(0,cursor-1);
    for(let i=0;i<count&&cursor<table.length;i++)table[cursor++]=a.y+(b.y-a.y)*weight(i/(count-1),a);
  }
  return {table,last:Math.max(1,cursor-2)};
}

const lookup=(curve,position)=>{
  const index=Math.max(0,Math.min(curve.last,position)),i=Math.floor(index),f=index-i;
  return curve.table[i]+f*(curve.table[Math.min(1023,i+1)]-curve.table[i]);
};

// Six-point cubic interpolation, with zero padding at the source boundary.
export function scratchSample(data,position){
  const i=Math.floor(position),f=position-i;
  const m2=data[i-2]||0,m1=data[i-1]||0,zero=data[i]||0,p1=data[i+1]||0,p2=data[i+2]||0,p3=data[i+3]||0;
  const a=(m2-p3)/12+(p2-m1)*7/12+(zero-p1)*4/3;
  const b=m1*1.25-zero*7/3+p1*5/3-p2*.5+p3/12-m2/6;
  const c=(m2-p2)/12+(p1-m1)*2/3;
  return ((a*f+b)*f+c)*f+zero;
}

export function scratchDuration(patch,sourceFrames,sourceRate,bpm){
  // The saved tempo knob is in sixteenth-note steps, four per quarter beat.
  return patch.timeMode==='tempo'?patch.steps*15/bpm:(sourceFrames-1)*(patch.end-patch.start)/(sourceRate*patch.speed);
}

export class WaveTravellerKernel {
  constructor(channels,sourceRate,patch,{sampleRate=48000,bpm=120,gateDuration=1,elapsed=0}={}){
    if(!channels?.length||!channels[0]?.length||!finite(sourceRate,8000,384000)||!finite(sampleRate,8000,384000)||!finite(bpm,10,999))throw new Error('Некорректный PCM скретча.');
    this.channels=channels;this.sampleRate=sampleRate;this.patch=patch;
    this.travel=compileScratchCurve(patch.travel);this.volume=compileScratchCurve(patch.volume);
    this.age=0;this.phase=0;this.step=this.travel.last/(scratchDuration(patch,channels[0].length,sourceRate,bpm)*sampleRate);
    this.sourceStart=Math.floor(patch.start*(channels[0].length-1));this.sourceEnd=Math.floor(patch.end*(channels[0].length-1));
    this.gateDuration=gateDuration;this.gateIndex=0;this.gate=true;this.level=1;
    this.previous=new Float64Array(2);this.dc=new Float64Array(2);this.output=new Float64Array(2);
    this.dcPole=1-126/sampleRate;this.stopAge=Infinity;this.stopLevel=1;this.releaseSeconds=Math.max(1/sampleRate,patch.releaseMs/1000);
    this.ring=new Float64Array(512);this.ringIndex=0;this.tailIndex=-1;this.finished=false;
    // Seek restores filter/gate history. Work is bounded by the traversal and
    // note duration, even when seeking hours into an already ended note.
    const frames=Math.min(Math.round(Math.max(0,elapsed)*sampleRate),Math.ceil((scratchDuration(patch,channels[0].length,sourceRate,bpm)+.01)*sampleRate),Math.ceil((gateDuration+this.releaseSeconds)*sampleRate));
    for(let i=0;i<frames&&!this.finished;i++)this.next();
  }
  stop(at=this.age,seconds=this.releaseSeconds){
    if(at<this.stopAge){this.stopAge=at;this.stopLevel=Math.min(1,this.age/Math.max(1/this.sampleRate,this.patch.attackMs/1000));this.releaseSeconds=Math.max(1/this.sampleRate,seconds);}
  }
  next(pitchCents=0){
    const out=this.output;out[0]=out[1]=0;if(this.finished)return out;
    if(this.age>=this.gateDuration)this.stop(this.gateDuration);
    if(this.age>=this.stopAge+this.releaseSeconds){this.finished=true;return out;}
    if(this.tailIndex>=0){
      const index=(this.ringIndex-1-this.tailIndex+256)&255,level=1-this.tailIndex/256;
      out[0]=this.ring[index*2]*level;out[1]=this.ring[index*2+1]*level;
      if(++this.tailIndex>=256)this.finished=true;
      this.age+=1/this.sampleRate;return out;
    }
    const phaseFraction=this.phase/this.travel.last,gates=this.patch.gates;
    while(this.gateIndex<gates.length&&phaseFraction>=gates[this.gateIndex].x)this.gate=gates[this.gateIndex++].enabled;
    this.level=this.level*.99+(this.gate?lookup(this.volume,this.phase)*.01:0);
    const attack=Math.min(1,(this.age+1/this.sampleRate)/Math.max(1/this.sampleRate,this.patch.attackMs/1000));
    const amplitude=this.age>=this.stopAge?Math.max(0,this.stopLevel-(this.age-this.stopAge)/this.releaseSeconds):attack;
    const source=this.sourceStart+Math.max(0,Math.min(1,lookup(this.travel,this.phase)))*(this.sourceEnd-this.sourceStart);
    for(let ch=0;ch<2;ch++){
      const sample=scratchSample(this.channels[Math.min(ch,this.channels.length-1)],source);
      const filtered=sample-this.previous[ch]+this.dcPole*this.dc[ch];this.previous[ch]=sample;this.dc[ch]=filtered;
      out[ch]=filtered*amplitude*this.level;this.ring[this.ringIndex*2+ch]=out[ch];
    }
    this.ringIndex=(this.ringIndex+1)&255;
    // Keys select independent scratches. Pitch expression adjusts traversal
    // speed, with the plugin's linear positive/reciprocal negative cents law.
    const cents=Math.max(-10800,Math.min(10800,Number(pitchCents)||0));
    this.phase+=this.step*(cents<0?1/(1-cents/1200):1+cents/1200);
    if(this.phase>this.travel.last)this.tailIndex=0;
    this.age+=1/this.sampleRate;return out;
  }
}
