// Portable FLM3 voice specifications. No native tables or host resources.
// Parameter numbering: Ka1-S/LYNX-SHARE, docs/analise/FLM_FORMAT.md.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const step=(x,n)=>Math.floor(Math.fround(x*n));
const cutoff=v=>2**(4+10.3*v);
const miniTime=v=>(.95*v+.05)**4;
export const miniRelease=v=>Math.max(.008,2.84*miniTime(v));
function sawTime(v){
  let x=2**v;
  for(let i=0;i<6;i++)x=2**(x-1);
  return Math.min(6,2**(5*(x-1))-1);
}
export function mobileTranspose(type,v){
  if(type===23)return step(v,24)-12;
  if(type===0)return Math.trunc((v-.5)*24);
  return Math.trunc(Math.fround(v*48)-24)||0;
}
function envelope(a,d,s,r,depth){
  return {attack:clamp(a,.002,4),decay:clamp(d,.004,6),sustain:s,release:clamp(r,.008,6),depth};
}
export function normalizeMobilePatch(raw){
  const type=raw?.type,v=raw?.values;
  if(![0,2,23].includes(type)||!Array.isArray(v)||v.length!==({0:44,2:75,23:60})[type]||
     !Array.from(v).every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw new Error('FLM · PRMS');
  const patch={type,values:v.slice()};
  if(type===2){
    const w=raw.waves??[18,18];
    if(!Array.isArray(w)||w.length!==2||!Array.from(w).every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff))throw new Error('FLM · CSTM');
    patch.waves=w.slice();
  }
  return patch;
}
// GMSynth amplitude coefficients (static REA check at RVA 0x64f0f0).
// The editable decay/release durations represent five/six time constants.
const gmsAttack=v=>Math.log(1.25)*100*v**4/8.82;
const gmsDecay=v=>5*(200*v**7+.001)/8.82;
export function gmsLevelAt(t,p){
  if(t<p.attack)return -5*Math.expm1(-Math.log(1.25)*Math.max(0,t)/p.attack);
  return p.sustain+(1-p.sustain)*Math.exp(-5*(t-p.attack)/p.decay);
}
export function mobileDefaults({type,values:v}){
  if(type===0)return {attack:16.44*miniTime(v[22]),decay:31.18*miniTime(v[23]),sustain:v[24],release:miniRelease(v[25]),
    cutoff:cutoff(v[9]),resonance:12*v[10],drive:v[26]>.5?v[27]:0};
  if(type===23)return {attack:sawTime(.9*v[28]),decay:sawTime(v[29]),sustain:v[30],release:sawTime(.85*v[31]+.05),
    cutoff:cutoff(v[19]),resonance:12*v[20],gain:v[32]**2};
  return {attack:gmsAttack(v[3]),decay:gmsDecay(v[4]),sustain:v[5]**2,release:6*(v[6]+.001)/8.82,
    cutoff:cutoff(v[21]),resonance:12*v[22],gain:10**((66*v[1]-48)/20)};
}
// Timbres without a public analytic waveform use an independent approximation.
const gmWave=id=>({18:'sine',22:'square',26:'triangle',21:'square',17:'sawtooth',7:'triangle',8:'square'})[id]||'sawtooth';
export function mobileVoice({type,values:v,waves},key,velocity){
  const voices=[],model={voices,filter:'lowpass',noise:0,tracking:0};
  const pitch=mobileTranspose(type,v[type===0?2:type===23?36:28]);
  const add=(wave,level,offset=0,pan=0,pulse=0)=>voices.push({wave,level,ratio:2**((pitch+offset)/12),pan:clamp(pan,-1,1),pulse});
  if(type===23){
    const count=1+step(v[4],11),curve=2*v[7]-1,power=1+curve*(curve<0?.9:4),balance=2*v[33]-1;
    for(let i=0;i<count;i++){
      const x=count===1?.5:i/(count-1),spread=count===1?0:2*x**power-1;
      add('sawtooth',10**(-.05*count),spread*v[5]**2,balance+(2*x-1)*v[6],v[2]>.5?.03+.47*v[1]:0);
    }
    if(v[3])add('square',.5*v[3],-12,balance);
    model.tracking=(key-48)*v[21]/12+velocity/128*v[27]*10.3;
    model.env=envelope(sawTime(v[22]),sawTime(v[23]),v[24],sawTime(v[25]),(2*v[26]-1)*8);
  }else if(type===0){
    const mode=step(v[6],9),mod=v[7];
    if(mode===5){
      for(let i=0;i<8;i++)add('sawtooth',.25,12*Math.log2(1+(i*.0125-.05)*mod));
    }else if(mode===4){
      for(const sign of [-1,1])add('square',.5,sign*.5*mod);
    }else if(mode===2)add('square',1,0,0,.03+.47*mod);
    else {add('sawtooth',1-mod);if(mod)add('square',mod);}
    model.noise=v[8];
    model.tracking=(key-48)*v[11]/12+(velocity/128-.5)*v[12]*14;
    model.env=envelope(16.44*miniTime(v[13]),31.18*miniTime(v[14]),v[15],miniRelease(v[16]),(2*v[17]-1)*10);
  }else{
    const mix=2*v[13]-1,count=1+step(v[42],3),shift=mobileTranspose(2,v[11])+v[12]-.5;
    const interval=[0,12*Math.log2(1.5),12][step(v[43],2)];
    const norm=.5*(1-v[20]**2)/(1+.15*(count-1));
    for(let i=0;i<count;i++){
      const pos=count===1?0:2*i/(count-1)-1,detune=pos*v[44]*.5+(i%2?interval:0),pan=2*v[2]-1+pos*v[45];
      add(gmWave(waves[0]),(1-Math.abs(mix))*norm,detune,pan);
      if(mix||v[15])add(gmWave(waves[1]),mix*norm,shift+detune,pan);
    }
    if(step(v[16],3)===1)model.fm=v[15]*4;
    model.noise=v[20]**2;
    model.filter=v[23]===1?'highpass':'lowpass';
    model.tracking=(key-48)*v[24]/12;
    model.env=envelope(gmsAttack(v[25]),gmsDecay(v[26]),0,.01,(2*v[27]-1)*6);
  }
  return model;
}
