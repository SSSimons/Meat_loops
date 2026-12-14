// Independent PCM kernel. The host owns devices, time and graph construction.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const roundEven=v=>{const f=Math.floor(v),r=v-f;return r===.5?f+(Math.abs(f)%2):Math.round(v);};
export function waveShaperRawControls(e){return [Math.log1p(3*e.preGain)/Math.log(4)*128,e.mix*128,Math.log1p(10*e.postGain)/Math.log(11)*128].map(v=>Math.abs(v-Math.round(v))<1e-9?Math.round(v):v);}
export function normalizeWaveShaper(effect){
  if(!effect||!Array.isArray(effect.points)||effect.points.length<2||effect.points.length>1024)return null;
  if(![1,2,4,8,16].includes(effect.oversample??1))return null;
  const preGain=effect.preGain??1,mix=effect.mix??1,postGain=effect.postGain??1;
  if(!finite(preGain)||preGain<0||preGain>5||!finite(mix)||mix<0||mix>1||!finite(postGain)||postGain<0||postGain>12)return null;
  for(const name of ['bipolar','removeDC','interpolate','smooth'])if(effect[name]!==undefined&&typeof effect[name]!=='boolean')return null;
  let previous=-1;const points=[];
  for(const p of effect.points){
    if(!p||!finite(p.x)||p.x<previous||p.x<0||p.x>1||!finite(p.y)||p.y<0||p.y>1||!finite(p.tension)||Math.abs(p.tension)>1)return null;
    if(p.sourceFlags!==undefined&&(!Number.isInteger(p.sourceFlags)||p.sourceFlags<0||p.sourceFlags>0xffffffff||![0,0x1000000,0x2000000,0xff000000,9,0x1000009,0x2000009,0xff000009].includes((p.sourceFlags&~0x10000)>>>0)))return null;
    points.push({...p});previous=p.x;
  }
  if(points[0].x!==0||points.at(-1).x!==1)return null;
  return {...effect,type:'waveshaper',points,preGain,mix,postGain,oversample:effect.oversample??1,
    bipolar:effect.bipolar??false,removeDC:effect.removeDC??false,interpolate:effect.interpolate??false,
    smooth:effect.smooth??false,implementationStatus:'partial',approximate:true};
}
export function waveShaperCurveAt(points,input){
  const x=clamp(input,0,1);let previous=points[0];
  for(let i=1;i<points.length;i++){
    const next=points[i];
    if(x<next.x){
      let u=(x-previous.x)/(next.x-previous.x);
      if((next.sourceFlags&255)===9){
        // Sine easing: direction follows tension, not cached graph UI flags.
        // Preparation stores abs(tension); evaluation blends linear and trig.
        const angle=u*Math.fround(Math.PI/2),ease=next.tension<0?1-Math.cos(angle):Math.sin(angle);
        u+=(ease-u)*Math.abs(next.tension);
      }else if(next.tension){const k=Math.log(1000001)*Math.abs(next.tension),d=Math.expm1(k);
        u=next.tension<0?Math.expm1(k*u)/d:1-Math.expm1(k*(1-u))/d;
      }
      return previous.y+(next.y-previous.y)*u;
    }
    previous=next;
  }
  return previous.y;
}
export function compileWaveShaperTable(points,bipolar){
  const table=new Int16Array(bipolar?32768:16384),last=table.length-1;
  // The first entry is the initial graph state before the first advance.
  for(let i=0;i<=last;i++){
    const y=i===0?points[0].y:waveShaperCurveAt(points,i/last);
    table[i]=clamp(roundEven(bipolar?y*65536-32768:y*32767),-32768,32767);
  }
  return table;
}
export function lookupWaveShaperTable(table,input,bipolar,interpolate){
  const last=table.length-1,index=bipolar?(input+1)*last*.5:Math.abs(input)*last;
  let y;
  if(interpolate){
    const n=clamp(Math.floor(index),0,last),f=clamp(index-n,0,1);
    y=table[n]+(table[Math.min(last,n+1)]-table[n])*f;
  }else y=table[clamp(roundEven(index),0,last)];
  return !bipolar&&input<0?-y:y;
}
export function oversamplingFir(factor){
  if(factor===1)return new Float64Array([1]);
  const length=12*factor+1,center=(length-1)/2,cutoff=.45/factor,h=new Float64Array(length);let sum=0;
  for(let i=0;i<length;i++){const t=i-center;h[i]=(t===0?2*cutoff:Math.sin(2*Math.PI*cutoff*t)/(Math.PI*t))*(.54-.46*Math.cos(2*Math.PI*i/(length-1)));sum+=h[i];}
  for(let i=0;i<length;i++)h[i]/=sum;
  return h;
}
function rate(sr){if(!finite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid WaveShaper sample rate');return sr;}
export function waveShaperLatencySamples(effect){const p=normalizeWaveShaper(effect);if(!p)throw new TypeError('Unsupported WaveShaper state');return p.oversample===1?0:12;}
export function waveShaperTailSeconds(effect,sampleRate=48000){rate(sampleRate);return (effect.removeDC?.3:0)+(waveShaperLatencySamples(effect)*2+2)/sampleRate;}
export function waveShaperMemoryBytes(effect){const p=normalizeWaveShaper(effect);if(!p)throw new TypeError('Unsupported WaveShaper state');const n=p.bipolar?32768:16384,k=p.oversample;return n*2+(12*k+1)*8+2*13*8+2*(12*k+1)*8+2*2*8+2*8;}
export class WaveShaperKernel{
  constructor(effect,sampleRate=48000){
    this.effect=normalizeWaveShaper(effect);if(!this.effect)throw new TypeError('Unsupported WaveShaper state');this.sampleRate=rate(sampleRate);
    const p=this.effect;this.factor=p.oversample;this.h=oversamplingFir(this.factor);this.inputs=[new Float64Array(13),new Float64Array(13)];
    this.shaped=[new Float64Array(this.h.length),new Float64Array(this.h.length)];this.dc=[new Float64Array(2),new Float64Array(2)];
    this.output=new Float64Array(2);this.inputPosition=0;this.shapedPosition=0;this.dcPole=Math.exp(-2*Math.PI*10/sampleRate);
    this.table=compileWaveShaperTable(p.points,p.bipolar);
    this.wet=p.postGain*p.mix;
    // Stationary coefficients from the saved pre/mix/post controls. Outer slot wet belongs to host.
    this.dry=(p.postGain-this.wet)*p.preGain*p.postGain;
    this.smoothing=[{pre:0,wet:0,dry:0},{pre:0,wet:0,dry:0}];this.smoothCoefficient=1-.1**(1/(sampleRate*.005));
  }
  setRawControls(pre,mix,post){
    if(pre===this.preRaw&&mix===this.mixRaw&&post===this.postRaw)return;
    this.preRaw=pre;this.mixRaw=mix;this.postRaw=post;
    const p=this.effect;p.preGain=(4**(clamp(pre,0,256)/128)-1)/3;p.mix=clamp(mix,0,128)/128;p.postGain=post===128?1:Math.expm1(Math.log(11)*clamp(post,0,256)/128)/10;
    this.wet=p.postGain*p.mix;this.dry=(p.postGain-this.wet)*p.preGain*p.postGain;
  }
  shape(x,channel=0){
    const p=this.effect,s=this.smoothing[channel];let pre=p.preGain,wet=this.wet,dry=this.dry;
    if(p.smooth){s.pre+=(pre-s.pre)*this.smoothCoefficient;s.wet+=(wet-s.wet)*this.smoothCoefficient;s.dry+=(dry-s.dry)*this.smoothCoefficient;pre=s.pre;wet=s.wet;dry=s.dry;}
    const y=lookupWaveShaperTable(this.table,x*pre,p.bipolar,p.interpolate);
    return x*dry+y*(wet/32768);
  }
  process(left,right=left){
    const k=this.factor,h=this.h,ip=this.inputPosition;this.inputs[0][ip]=finite(left)?left:0;this.inputs[1][ip]=finite(right)?right:0;
    for(let c=0;c<2;c++){
      let y;
      if(k===1)y=this.shape(this.inputs[c][ip],c);
      else{
        for(let phase=0;phase<k;phase++){
          let up=0;
          let read=ip;
          for(let n=phase;n<h.length;n+=k){up+=h[n]*this.inputs[c][read]*k;if(--read<0)read=12;}
          this.shaped[c][(this.shapedPosition+phase)%h.length]=this.shape(up,c);
        }
        const pos=this.shapedPosition;y=0;
        let read=pos;
        for(let n=0;n<h.length;n++){y+=h[n]*this.shaped[c][read];if(--read<0)read=h.length-1;}
      }
      if(this.effect.removeDC){const d=this.dc[c],out=y-d[0]+this.dcPole*d[1];d[0]=y;d[1]=Math.abs(out)<1e-30?0:out;y=out;}
      this.output[c]=finite(y)?y:0;
    }
    this.inputPosition=(ip+1)%13;this.shapedPosition=(this.shapedPosition+k)%h.length;return this.output;
  }
  reset(){for(const a of [...this.inputs,...this.shaped,...this.dc])a.fill(0);this.output.fill(0);this.inputPosition=0;this.shapedPosition=0;for(const s of this.smoothing)s.pre=s.wet=s.dry=0;}
}
