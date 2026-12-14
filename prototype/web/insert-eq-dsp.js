// Pure independent stereo kernel. Suitable for browser worklet or a future host.
import {biquadCoefficients} from './master-effects.js';
const types=['lowshelf','peaking','highshelf'],frequencies=[90,1500,8000];
const bounded=(v,a,b,f)=>typeof v==='number'&&Number.isFinite(v)?Math.max(a,Math.min(b,v)):f;
export function normalizeInsertEQ(raw){
  const source=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const sourceRaw={};if(source.sourceRaw&&typeof source.sourceRaw==='object')for(const id of [208,209,210,216,217,218,224,225,226])if(Number.isInteger(source.sourceRaw[id]))sourceRaw[id]=source.sourceRaw[id];
  return {enabled:source.enabled!==false,approximate:true,implementation:'independent-three-band-biquad',sourceRaw,
    invalidParameters:Array.isArray(source.invalidParameters)?source.invalidParameters.filter(id=>Number.isInteger(id)).slice(0,9):[],
    unknownParameters:Array.isArray(source.unknownParameters)?source.unknownParameters.slice(0,64).map(v=>String(v).slice(0,64)):[],
    fidelity:'gain-decoded-frequency-anchor-interpolation-q-approximate',bands:types.map((type,i)=>{
      const b=Array.isArray(source.bands)?source.bands[i]:null;
      return {type,enabled:b?.enabled!==false,frequency:bounded(b?.frequency,10,20000,frequencies[i]),
        gainDb:bounded(b?.gainDb,-18,18,0),q:bounded(b?.q,.1,12,Math.SQRT1_2)};
    })};
}
export function insertEQCoefficients(raw,sampleRate=48000){
  const eq=normalizeInsertEQ(raw);if(!eq.enabled)return [];
  return eq.bands.filter(b=>b.enabled&&Math.abs(b.gainDb)>1e-9).map(b=>
    biquadCoefficients(b.type,b.frequency,b.q,b.gainDb,sampleRate));
}
export class InsertEQKernel{
  constructor(sampleRate=48000){
    this.sampleRate=sampleRate;this.current=new Float64Array(15);this.target=new Float64Array(15);
    this.step=new Float64Array(15);this.state=[new Float64Array(12),new Float64Array(12)];
    this.remaining=0;this.flat=true;this.signature='';for(let b=0;b<3;b++)this.current[b*5]=this.target[b*5]=1;
  }
  update(raw,immediate=false){
    const eq=normalizeInsertEQ(raw),signature=JSON.stringify(eq);if(signature===this.signature)return;
    this.signature=signature;this.flat=!eq.enabled||eq.bands.every(b=>!b.enabled||b.gainDb===0);
    for(let b=0;b<3;b++){
      const band=eq.bands[b],coeff=eq.enabled&&band.enabled&&band.gainDb!==0?
        biquadCoefficients(band.type,band.frequency,band.q,band.gainDb,this.sampleRate):{feedforward:[1,0,0],feedback:[1,0,0]};
      this.target.set([...coeff.feedforward,...coeff.feedback.slice(1)],b*5);
    }
    this.remaining=immediate?0:Math.max(1,Math.round(this.sampleRate*.005));
    if(immediate)this.current.set(this.target);
    else for(let i=0;i<15;i++)this.step[i]=(this.target[i]-this.current[i])/this.remaining;
  }
  reset(){for(const state of this.state)state.fill(0);}
  process(inputs,outputs){
    const length=outputs[0]?.length||0;
    for(let frame=0;frame<length;frame++){
      if(this.remaining){for(let n=0;n<15;n++)this.current[n]+=this.step[n];if(!--this.remaining){this.current.set(this.target);if(this.flat)this.reset();}}
      for(let ch=0;ch<outputs.length;ch++){
        let x=inputs[ch]?.[frame]??inputs[0]?.[frame]??0;
        if(!this.flat||this.remaining){const state=this.state[Math.min(ch,1)],c=this.current;
          for(let b=0;b<3;b++){
            const k=b*5,s=b*4,y=c[k]*x+c[k+1]*state[s]+c[k+2]*state[s+1]-c[k+3]*state[s+2]-c[k+4]*state[s+3];
            state[s+1]=state[s];state[s]=x;state[s+3]=state[s+2];state[s+2]=Number.isFinite(y)?y:0;x=state[s+2];
          }
        }
        outputs[ch][frame]=x;
      }
    }
  }
}
