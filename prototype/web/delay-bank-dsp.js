// Independent PCM implementation. All buffers and coefficients are prepared
// outside the sample loop. Each active tap has a stable original bank index.
export const BANK_LEVELS=Object.freeze(['dryLevel','wetLevel','inputLevel','feedbackLevel']);
const valid=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const clean=x=>Number.isFinite(x)?Math.max(-32,Math.min(32,x)):0;
const level=x=>x===1?1:Math.expm1(Math.log(11)*x)/10;
const validFilter=f=>f&&[0,1,2,3,4].includes(f.kind)&&[1,2,3].includes(f.stages)&&valid(f.cutoff,0,1)&&valid(f.resonance,0,1);
export function normalizeDelayBank(e){
  if(e?.type!=='delayBank'||!valid(e.bpm,10,999)||!Array.isArray(e.banks)||e.banks.length<1||e.banks.length>8||
     typeof e.oversample!=='boolean'||!BANK_LEVELS.every(k=>valid(e[k],0,1))||
     (e.minBpm!==undefined&&!valid(e.minBpm,10,e.bpm)))return null;
  let previous=-1;
  for(const b of e.banks){
    if(!b||!Number.isInteger(b.index)||b.index<=previous||b.index>7||![0,1,2,3].includes(b.delayMode)||
      ![b.tempoSync,b.postFilter,b.leaveFirst].every(x=>typeof x==='boolean')||
      ![b.inputPan,b.feedbackPan,b.separation,b.feedback,b.outputPan].every(x=>valid(x,-1,1))||
      ![b.inputGain,b.outputGain,b.nextGain].every(x=>valid(x,-2,2))||
      !valid(b.delayBeats,0,4)||!valid(b.delaySeconds,0,2)||!valid(b.stereoOffset,-.5,.5)||
      !validFilter(b.inputFilter)||!validFilter(b.feedbackFilter))return null;
    previous=b.index;
  }
  return {...e,approximate:true,implementationStatus:'partial'};
}
const duration=(b,bpm)=>b.tempoSync?b.delayBeats*60/bpm:b.delaySeconds;
function layout(effect,sr){
  const p=normalizeDelayBank(effect);
  if(!p||!valid(sr,8000,384000))throw new RangeError('Invalid Delay Bank configuration');
  const rate=sr*(p.oversample?2:1);
  const sizes=p.banks.map(b=>b.delayMode===0?0:Math.ceil(duration(b,p.minBpm??p.bpm)*rate)+Math.ceil(Math.abs(b.stereoOffset)*rate)+2);
  const bytes=sizes.reduce((sum,n)=>sum+8*n+1024,256);
  if(bytes>64*1024*1024)throw new RangeError('Delay Bank exceeds 64 MiB');
  return {p,rate,sizes,bytes};
}
export const delayBankMemoryBytes=(effect,sr=48000)=>layout(effect,sr).bytes;
export function delayBankTailSeconds(effect){
  const e=normalizeDelayBank(effect);if(!e)throw new TypeError('Invalid Delay Bank');
  let longest=0,chain=0,prev;
  for(const b of e.banks){
    if(!prev?.nextGain||prev.index+1!==b.index)chain=0;
    const fb=Math.abs(b.feedback)*e.feedbackLevel;
    const count=fb===0?1:fb>=1?Infinity:Math.ceil(Math.log(1e-5)/Math.log(fb));
    if(b.delayMode)chain+=Math.abs(b.stereoOffset)+Math.max(1/8000,duration(b,e.bpm))*count;
    if(b.inputFilter.kind||b.feedbackFilter.kind)chain+=.25;
    longest=Math.max(chain,longest);prev=b;
  }
  return Math.min(60,longest);
}

// Mid/side width and panning are combined once, with extra headroom for
// negative feedback separation. Matrix order is LL, LR, RL, RR.
function matrix(pan,gain,sep=0){
  const width=sep>0?Math.expm1(Math.log(5)*sep)/4:sep;
  const a=Math.min(1,Math.max(0,-pan)+width)*.5,b=Math.min(1,Math.max(0,pan)+width)*.5;
  const l=gain*(1-Math.max(0,pan)),r=gain*(1+Math.min(0,pan));
  return [l*(1-a),l*a,r*b,r*(1-b)];
}
class Filter{
  constructor(f,sr){
    const {kind,stages}=f;this.state=new Float64Array(stages*4);
    const low=kind===1,high=kind===4;
    const curve=Math.expm1(Math.log(1501)*f.cutoff);
    const hz=22050*(low?.003+curve*.0006646666443:.0001+curve*.0003999333421);
    const w=2*Math.PI*Math.min(hz/sr,.45351474),s=Math.sin(w),c=Math.cos(w);
    const q=(.1+.02495*Math.expm1(Math.log(2001)*f.resonance))**(1/stages);
    const bandwidth=.01+.1199*Math.expm1(Math.log(101)*f.resonance);
    const alpha=low||high?s/(2*q):s*Math.sinh(Math.LN2*.5*bandwidth*w/(s*stages));
    const norm=1/(1+alpha);
    this.a1=-2*c*norm;this.a2=(1-alpha)*norm;
    this.b0=norm*(low?(1-c)/2:high?(1+c)/2:kind===2?alpha:1);
    this.b1=low?2*this.b0:high?-2*this.b0:kind===2?0:this.a1;
    this.b2=kind===2?-this.b0:this.b0;
  }
  process(x,ch){
    const z=this.state;
    for(let i=ch;i<z.length;i+=4){
      const y=x*this.b0+z[i];
      z[i]=x*this.b1-y*this.a1+z[i+2];z[i+2]=x*this.b2-y*this.a2;x=y;
    }
    return x;
  }
}
class Tap{
  constructor(b,sr,size,bpm){
    this.b=b;this.sr=sr;this.size=size;
    this.input=matrix(b.inputPan,b.inputGain);this.output=matrix(b.outputPan,b.outputGain);
    this.fb=matrix(b.feedbackPan,b.feedback*(1+Math.min(0,b.separation)*.5),b.separation);
    this.filter=b.inputFilter.kind?new Filter(b.inputFilter,sr):null;
    this.damping=b.feedbackFilter.kind?new Filter(b.feedbackFilter,sr):null;
    this.left=new Float32Array(size);this.right=new Float32Array(size);
    this.offset=Math.round(Math.abs(b.stereoOffset)*sr);
    this.tempo(bpm);this.reset();
  }
  reset(){
    this.left.fill(0);this.right.fill(0);this.pos=0;
    this.filter?.state.fill(0);this.damping?.state.fill(0);this.l=this.r=0;
  }
  tempo(bpm){
    this.delay=Math.max(1,Math.round(duration(this.b,bpm)*this.sr));
    if(this.size&&this.delay+this.offset>=this.size)throw new RangeError('Tempo outside Delay Bank buffer');
  }
  tick(x,y,nextL,nextR,feedback){
    const b=this.b,m=this.input;
    let l=x*m[0]+y*m[1]+nextL,r=x*m[2]+y*m[3]+nextR;
    if(this.filter&&!b.postFilter){l=this.filter.process(l,0);r=this.filter.process(r,1);}
    if(this.size){
      const p=this.pos,n=this.size,at=(p+this.delay)%n,shift=(at+this.offset)%n;
      const a=this.left[p],c=this.right[p];this.left[p]=this.right[p]=0;
      // Offset the excitation only. Recirculating echoes stay on the beat.
      this.left[b.stereoOffset<0?shift:at]+=clean(l);
      this.right[b.stereoOffset>0?shift:at]+=clean(r);
      const u=this.damping?this.damping.process(a,0):a,v=this.damping?this.damping.process(c,1):c;
      const f=this.fb,fl=clean((u*f[0]+v*f[1])*feedback),fr=clean((u*f[2]+v*f[3])*feedback);
      const ping=b.delayMode===3;
      this.left[at]+=ping?fr:fl;this.right[at]+=ping?fl:fr;
      l=b.leaveFirst?a:ping?fr:fl;r=b.leaveFirst?c:ping?fl:fr;
      if(b.delayMode===2){const swap=l;l=r;r=swap;}
      this.pos=p+1===n?0:p+1;
    }
    if(this.filter&&b.postFilter){l=this.filter.process(l,0);r=this.filter.process(r,1);}
    this.l=clean(l);this.r=clean(r);
  }
}
export class DelayBankKernel{
  constructor(effect,sampleRate=48000){
    const {p,rate,sizes}=layout(effect,sampleRate);
    this.p=p;this.bpm=p.bpm;this.out=new Float64Array(2);
    this.taps=p.banks.map((b,i)=>new Tap(b,rate,sizes[i],p.bpm));
    this.levels={};this.gains={};
    for(const key of BANK_LEVELS)this.setControl(key,p[key]);
    this.reset();
  }
  setControl(name,value){
    if(name==='bpm'){
      if(value===this.bpm)return;
      if(!valid(value,10,999))throw new RangeError('Invalid Delay Bank tempo');
      for(const tap of this.taps)tap.tempo(value);
      this.bpm=value;return;
    }
    if(this.levels[name]===value)return;
    if(!BANK_LEVELS.includes(name)||!valid(value,0,1))throw new RangeError('Invalid Delay Bank level');
    this.levels[name]=value;this.gains[name]=name==='feedbackLevel'?value:level(value);
  }
  reset(){
    for(const tap of this.taps)tap.reset();
    this.lastL=this.lastR=this.wetL=this.wetR=0;this.out.fill(0);
  }
  tick(l,r){
    const g=this.gains,x=l*g.inputLevel,y=r*g.inputLevel;
    let a=0,b=0,nextL=0,nextR=0;
    for(let i=0;i<this.taps.length;i++){
      const tap=this.taps[i],m=tap.output;
      tap.tick(x,y,nextL,nextR,g.feedbackLevel);
      a+=m[0]*tap.l+m[1]*tap.r;b+=m[2]*tap.l+m[3]*tap.r;
      const send=this.taps[i+1]?.b.index===tap.b.index+1?tap.b.nextGain:0;
      nextL=tap.l*send;nextR=tap.r*send;
    }
    this.wetL=a;this.wetR=b;
  }
  process(left,right=left){
    const l=clean(left),r=clean(right),g=this.gains;
    let a=0,b=0;
    if(this.p.oversample){
      a=this.wetL*.25;b=this.wetR*.25;
      this.tick((l+this.lastL)*.5,(r+this.lastR)*.5);
      a+=this.wetL*.5;b+=this.wetR*.5;this.lastL=l;this.lastR=r;
    }
    this.tick(l,r);
    const weight=this.p.oversample?.25:1;
    this.out[0]=l*g.dryLevel+(a+this.wetL*weight)*g.wetLevel;
    this.out[1]=r*g.dryLevel+(b+this.wetR*weight)*g.wetLevel;
    return this.out;
  }
}
