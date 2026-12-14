// Independent stereo delay. The original plugin is neither embedded nor loaded.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const ranges={inputPan:[-1,1],inputGain:[0,2],dryGain:[0,2],feedback:[0,1],delayBeats:[0,4],stereoOffset:[-.5,.5],delayMode:[0,2],cutoff:[0,1],bpm:[10,999]};
export function normalizeDelay2(e){
  if(e?.type!=='delay2')return null;
  for(const [key,low,high] of [['inputPan',-1,1],['inputGain',0,2],['dryGain',0,2],['feedback',0,1],['delayBeats',0,4],['stereoOffset',-.5,.5],['cutoff',0,1],['bpm',10,999]])
    if(!finite(e[key])||e[key]<low||e[key]>high)return null;
  if(![0,1,2].includes(e.delayMode))return null;
  if(e.capacitySeconds!=null&&(!finite(e.capacitySeconds)||e.capacitySeconds<0||e.capacitySeconds>48.5))return null;
  if([e.inputLowCutHz,e.inputHighCutHz].some(value=>value!==undefined&&(!finite(value)||value<0||value>24000)))return null;
  return {...e,implementationStatus:'partial',approximate:true};
}
function dimensions(e,sr){
  const p=normalizeDelay2(e);if(!p)throw new TypeError('Unsupported Delay 2 state');
  if(!finite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid Delay 2 sample rate');
  const delay=Math.max(1,Math.round(p.delayBeats*60/p.bpm*sr)),offset=Math.round(Math.abs(p.stereoOffset)*sr);
  return {p,delay,offset,length:Math.max(delay+offset+1,Math.ceil((p.capacitySeconds||0)*sr)+2)};
}
export function delay2MemoryBytes(e,sr=48000){return dimensions(e,sr).length*8+64+64*(Number(!!e.inputLowCutHz)+Number(!!e.inputHighCutHz));}
export function delay2TailSeconds(e){const p=normalizeDelay2(e);if(!p)throw new TypeError('Unsupported Delay 2 state');
  return Math.min(60,Math.abs(p.stereoOffset)+p.delayBeats*60/p.bpm*(p.feedback===0?1:p.feedback>=1?100:Math.ceil(Math.log(1e-5)/Math.log(p.feedback)))+.1);
}
// Harmor's saved damping switch filters only the excitation in this profile.
class InputCut{
  constructor(hz,sr,highpass){
    const angle=2*Math.PI*Math.min(hz,sr*.49)/sr,cos=Math.cos(angle),sin=Math.sin(angle);
    const g=1/(1+sin);
    this.b0=(1+(highpass?cos:-cos))*.5*g;this.b1=(highpass?-2:2)*this.b0;
    this.a1=-2*cos*g;this.a2=(1-sin)*g;
    this.s1=new Float64Array(2);this.s2=new Float64Array(2);
  }
  process(x,ch){
    const y=this.b0*x+this.s1[ch];
    this.s1[ch]=this.b1*x-this.a1*y+this.s2[ch];this.s2[ch]=this.b0*x-this.a2*y;
    return y;
  }
  reset(){this.s1.fill(0);this.s2.fill(0);}
}
export class Delay2Kernel{
  constructor(effect,sampleRate=48000){
    const d=dimensions(effect,sampleRate);this.p=d.p;this.sampleRate=sampleRate;this.delay=d.delay;this.offset=d.offset;this.length=d.length;
    this.rings=[new Float32Array(d.length),new Float32Array(d.length)];this.filter=new Float64Array(2);this.output=new Float64Array(2);this.position=0;
    const p=this.p,a=Math.abs(p.inputPan),g=p.inputGain;
    this.matrix=p.inputPan<0?[g*(1-a*.5),g*a*.5,0,g*(1-a)]:[g*(1-a),0,g*a*.5,g*(1-a*.5)];
    this.pole=Math.min(1,Math.expm1(Math.log(21)*p.cutoff)/20*44100/sampleRate);
    this.inputLow=p.inputLowCutHz?new InputCut(p.inputLowCutHz,sampleRate,true):null;
    this.inputHigh=p.inputHighCutHz?new InputCut(p.inputHighCutHz,sampleRate,false):null;
  }
  reset(){for(const ring of this.rings)ring.fill(0);this.filter.fill(0);this.output.fill(0);this.inputLow?.reset();this.inputHigh?.reset();this.position=0;}
  setControl(name,value){
    const range=ranges[name];if(!range||!finite(value)||value<range[0]||value>range[1])return false;
    if(name==='delayMode')value=Math.round(value);
    const p=this.p;if(p[name]===value)return true;
    const delay=Math.max(1,Math.round((name==='delayBeats'?value:p.delayBeats)*60/(name==='bpm'?value:p.bpm)*this.sampleRate));
    const offset=Math.round(Math.abs(name==='stereoOffset'?value:p.stereoOffset)*this.sampleRate);
    if(delay+offset>=this.length)return false;
    p[name]=value;this.delay=delay;this.offset=offset;
    if(name==='inputPan'||name==='inputGain'){
      const a=Math.abs(p.inputPan),g=p.inputGain,m=this.matrix;
      if(p.inputPan<0){m[0]=g*(1-a*.5);m[1]=g*a*.5;m[2]=0;m[3]=g*(1-a);}
      else{m[0]=g*(1-a);m[1]=0;m[2]=g*a*.5;m[3]=g*(1-a*.5);}
    }
    if(name==='cutoff')this.pole=Math.min(1,Math.expm1(Math.log(21)*p.cutoff)/20*44100/this.sampleRate);
    return true;
  }
  process(left,right=left){
    left=finite(left)?left:0;right=finite(right)?right:0;
    const p=this.p,pos=this.position,length=this.length,m=this.matrix,l=this.rings[0][pos],r=this.rings[1][pos];
    this.rings[0][pos]=this.rings[1][pos]=0;
    let write=pos+this.delay;if(write>=length)write-=length;
    const offsetL=p.stereoOffset<0?this.offset:0,offsetR=p.stereoOffset>0?this.offset:0;
    let inL=write+offsetL,inR=write+offsetR;if(inL>=length)inL-=length;if(inR>=length)inR-=length;
    let a=left*m[0]+right*m[1],b=left*m[2]+right*m[3];
    if(this.inputLow){a=this.inputLow.process(a,0);b=this.inputLow.process(b,1);}
    if(this.inputHigh){a=this.inputHigh.process(a,0);b=this.inputHigh.process(b,1);}
    this.rings[0][inL]+=a;this.rings[1][inR]+=b;
    const ping=p.delayMode===2;
    this.filter[0]+=this.pole*(this.rings[0][write]+p.feedback*(ping?r:l)-this.filter[0]);
    this.filter[1]+=this.pole*(this.rings[1][write]+p.feedback*(ping?l:r)-this.filter[1]);
    this.rings[0][write]=this.filter[0];this.rings[1][write]=this.filter[1];
    this.output[0]=left*p.dryGain+(p.delayMode?r:l);this.output[1]=right*p.dryGain+(p.delayMode?l:r);
    if(++this.position===length)this.position=0;return this.output;
  }
}
