// Standalone Effector XY modes. Static control and signal-path observations:
// audits/2026-12-19/effector/REPORT.md. No audio host or plug-in dependencies.
export const XY_TYPES=['effectorCrusher','effectorVowel','effectorReverb'];
export const XY_CONTROLS={mix:[0,1],x:[0,1],y:[0,1]};
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(v,hi));
const signedDepth=v=>(2*v-1)*Math.abs(2*v-1);
const beats=[.125,.25,.375,.5,.75,1,2,4,8];
const tau=2*Math.PI;

export function normalizeXY(e){
  if(!XY_TYPES.includes(e?.type))return null;
  const n=(name,d,lo=0,hi=1)=>Number.isFinite(e[name])?clamp(e[name],lo,hi):d;
  return {...e,x:n('x',.5),y:n('y',.5),mix:n('mix',1),inputGain:n('inputGain',1),
    outputDb:n('outputDb',0,-24,24),rateControl:n('rateControl',.625),tempoReduce:n('tempoReduce',0),
    modX:n('modX',.5),modY:n('modY',.5),shape:Math.round(n('shape',0,0,2)),
    bpm:n('bpm',120,10,999),effectBypass:e.effectBypass===true,approximate:true};
}

// Each band shares its coefficients across the stereo pair. Morph the center
// frequencies, not the filtered outputs. Update only at control boundaries.
const formants=[[250,700,2500],[700,1250,2500],[250,2500,2700]];
const upper=[3500,4200,8500,10000,12000];
class Vowel {
  constructor(sr){
    this.sr=sr;
    this.coeff=new Float64Array(24);
    this.history=new Float64Array(36);
  }
  reset(){this.history.fill(0);}
  tune(x,y){
    const position=(3*x)%3,index=Math.floor(position),frac=position-index;
    const a=formants[index],b=formants[(index+1)%3],scale=2**(1.86*y-1);
    this.level=1-index/8;
    for(let i=0;i<8;i++){
      const hz=scale*(i<3?a[i]+(b[i]-a[i])*frac:upper[i-3]);
      // Out-of-band resonators must not fold back or turn unstable.
      const angle=tau*Math.min(hz/this.sr,.499),s=Math.sin(angle),inv=1/(1+s/24);
      this.coeff[3*i]=.5*s*inv*clamp((.5-hz/this.sr)*50);
      this.coeff[3*i+1]=2*Math.cos(angle)*inv;
      this.coeff[3*i+2]=(1-s/24)*inv;
    }
  }
  filter(sample,offset){
    const h=this.history,c=this.coeff,diff=sample-h[offset+1];
    h[offset+1]=h[offset];h[offset]=sample;
    let sum=0;
    for(let j=offset+2,i=0;i<24;i+=3,j+=2){
      const v=c[i]*diff+c[i+1]*h[j]-c[i+2]*h[j+1];
      h[j+1]=h[j];h[j]=Math.abs(v)<1e-12?0:v;
      sum+=h[j];
    }
    return sum*this.level;
  }
}

// Delay lengths and output-tap offsets are expressed at the 20 kHz reference
// rate. Separate rings keep the diffusion and two feedback branches bounded.
const sizes=[142,107,379,277,672,4453,1800,3720,908,4217,2656,3163];
const frames=(v,sr)=>Math.max(1,Math.floor(v*sr/20000));
const decay=x=>Math.round(1+199*.75*x**3)/10;
export function xyMemoryBytes(e,sr){
  return 768+(e.type==='effectorReverb'?4*sizes.reduce((n,v)=>n+frames(v,sr),0):0);
}
export function xyTailSeconds(e){
  if(e.type==='effectorReverb')return 1.8*decay(e.x)+.8;
  return e.type==='effectorVowel'?.5:.02;
}
class Tank {
  constructor(sr){
    this.sr=sr;
    this.rings=sizes.map(v=>new Float32Array(frames(v,sr)));
    this.pos=new Uint32Array(sizes.length);
    this.taps=[266,2974,1913,2496,1690,187,1566,353,3627,1728,3173,1811,335,621].map(v=>frames(v,sr));
    this.loopSeconds=(this.rings[5].length+this.rings[7].length+this.rings[9].length+this.rings[11].length)/sr;
    this.hp=Math.exp(-tau*317/sr);
    this.reset();
  }
  reset(){
    for(const ring of this.rings)ring.fill(0);
    this.pos.fill(0);this.low=this.dampL=this.dampR=this.back=this.predelay=0;
  }
  tune(x,y){
    const time=decay(x),cutoff=Math.round(5+216*y*y)*100;
    this.g=.001**(this.loopSeconds/(4*time));
    const k=2-Math.cos(tau*Math.min(.49,cutoff/this.sr));
    this.damping=cutoff>=22100?1:1-k+Math.sqrt(k*k-1);
    this.wet=.3*10**(Math.round(421*(.5+.225*x**3)-361)/200);
  }
  stage(id,input,feedback=0){
    const ring=this.rings[id],i=this.pos[id],v=ring[i]-input*feedback;
    ring[i]=input+feedback*v;
    this.pos[id]=(i+1===ring.length)?0:i+1;
    return v;
  }
  tap(id,index){
    const r=this.rings[id],i=this.pos[id]-this.taps[index];
    return r[i<0?i+r.length:i];
  }
  process(input,out){
    this.low+=(input-this.low)*(1-this.hp);
    let v=this.stage(0,input-this.low,.65);
    v=this.stage(1,v,.65);
    v=this.stage(2,v,.60);
    v=this.stage(3,v,.60);
    const send=this.predelay,g=this.g;
    this.predelay=v;
    this.dampL+=this.damping*(send+this.back*g-this.dampL);
    const first=this.stage(5,this.stage(4,this.dampL,.68));
    const cross=this.stage(7,this.stage(6,first*g,.55));
    this.dampR+=this.damping*(send+cross*g-this.dampR);
    const second=this.stage(9,this.stage(8,this.dampR,.68));
    this.back=this.stage(11,this.stage(10,second*g,.55));
    const a=.25+.75*g,b=.7+.3*g,c=.2+.8*g,d=.6+.4*g,e=.5+.5*g;
    out[0]+=this.wet*(this.tap(9,0)-a*this.tap(9,1)-b*this.tap(10,2)-c*this.tap(11,3)
      +d*this.tap(5,4)+this.tap(6,5)+e*this.tap(7,6));
    out[1]+=this.wet*(a*this.tap(5,7)+this.tap(5,8)-b*this.tap(6,9)-c*this.tap(7,10)
      -d*this.tap(9,11)+this.tap(10,12)+e*this.tap(11,13));
  }
}

export class EffectorKernel {
  constructor(effect,sr){
    this.p=normalizeXY(effect);
    if(!this.p||!Number.isFinite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid Effector configuration');
    const p=this.p;
    this.output=new Float64Array(2);
    if(p.type==='effectorVowel')this.vowel=new Vowel(sr);
    if(p.type==='effectorReverb')this.tank=new Tank(sr);
    this.cycles=1/Math.max(1/512,beats[Math.round(p.rateControl*8)]*(1-p.tempoReduce)**2);
    this.dx=signedDepth(p.modX);this.dy=signedDepth(p.modY);
    this.gain=10**(p.outputDb/20);
    this.reset();
  }
  reset(){
    this.vowel?.reset();this.tank?.reset();
    this.counter=this.left=this.right=this.fade=0;
    this.mix=this.p.mix;
    this.output.fill(0);
    this.beginBlock(0);
  }
  beginBlock(beat,x=this.p.x,y=this.p.y,mix=this.p.mix){
    const phase=(beat*this.cycles)%1;
    const mod=this.p.shape===0?Math.sin(phase*tau):this.p.shape===1?1-2*phase:phase<=.5?1:-1;
    x=clamp(x+this.dx*mod);y=clamp(y+this.dy*mod);
    this.targetMix=clamp(mix);
    if(x===this.x&&y===this.y)return;
    this.x=x;this.y=y;
    if(this.vowel)this.vowel.tune(x,y);
    else if(this.tank)this.tank.tune(x,y);
    else {this.hold=1+128*x**3;this.steps=65536/(1+2048*y*y);}
  }
  process(left,right=left){
    const out=this.output,p=this.p;
    const l=left*p.inputGain,r=right*p.inputGain;
    out[0]=l;out[1]=r;
    if(!p.effectBypass){
      this.mix+=(this.targetMix-this.mix)*.01;
      if(this.vowel||this.tank){
        this.fade+=(1-this.fade)*.01;
        const wet=this.mix*this.fade;
        if(this.vowel){
          out[0]+=wet*(this.vowel.filter(l,0)-l);
          out[1]+=wet*(this.vowel.filter(r,18)-r);
        }else this.tank.process((l+r)*.5*wet,out);
      }else{
        if(this.counter<=0){
          this.counter+=this.hold;
          this.left=Math.trunc(l*this.steps)/this.steps;
          this.right=Math.trunc(r*this.steps)/this.steps;
        }
        this.counter--;
        out[0]+=this.mix*(this.left-l);out[1]+=this.mix*(this.right-r);
      }
    }
    out[0]*=this.gain;out[1]*=this.gain;
    return out;
  }
}
