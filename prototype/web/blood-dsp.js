// Independent overdrive using analytical IIR response and sine mathematics.
// Source controls were inspected statically; this is not the proprietary DSP.
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));
const finite=(value,fallback=0)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;
export const BLOOD_PARAMETERS=['preBand','color','preAmp','x100','postFilter','postGain'];
export function normalizeBlood(effect={}){
  const n=(name,fallback)=>clamp(finite(effect[name],fallback),0,1);
  return {...effect,type:'bloodOverdrive',preBand:n('preBand',0),color:n('color',.5),
    preAmp:n('preAmp',0),x100:effect.x100===true||finite(effect.x100)> .5,
    postFilter:n('postFilter',0),postGain:n('postGain',1),approximate:true,
    implementation:'independent-response-matched-iir-sine-three-band',
    fidelity:'independent-overdrive-not-null-tested-against-fl'};
}

// A bounded, continuously differentiable odd saturator, evaluated analytically.
export function bloodSaturate(value){
  return Math.sin(Math.PI*.5*clamp(finite(value),-1,1));
}

// Coefficients for a damped two-pole response, expressed through its continuous
// prototype and a bilinear transform. At 44.1 kHz the low/band/high numerators
// are f²z^-1, f(1-z^-1), (1-z^-1)² over their shared denominator. Unlike an
// exactly complementary crossover, their sum retains the high-frequency phase
// emphasis. These are independently derived transfer specifications, not native
// filter recurrence or lookup data. Other rates preserve the physical prototype.
function responseCoefficients(out,f,ratio){
  const square=f*f, a=4-2*f-square, t2=ratio*ratio;
  const norm=1/(a*t2+2*f*ratio+square);
  out[0]=(-2*a*t2+2*square)*norm;
  out[1]=(a*t2-2*f*ratio+square)*norm;
  out[2]=square*(1-t2)*norm;out[3]=2*square*(1+t2)*norm;out[4]=out[2];
  out[5]=2*f*(t2+ratio)*norm;out[6]=-4*f*t2*norm;out[7]=2*f*(t2-ratio)*norm;
  out[8]=4*t2*norm;out[9]=-8*t2*norm;out[10]=out[8];
}

// All storage is allocated once. The prefilter uses transposed direct form II
// to avoid an almost-integrating internal input state when Color approaches 0.
export class BloodKernel{
  constructor(options={}){
    this.sampleRate=clamp(finite(options.sampleRate,48000),8000,384000);
    this.state=new Float64Array(12);this.output=new Float64Array(2);
    this.smooth=1-.99975**(44100/this.sampleRate);
    this.ratio=this.sampleRate/44100;
    this.preCoefficients=new Float64Array(11);this.splitCoefficients=new Float64Array(11);
    responseCoefficients(this.splitCoefficients,.25,this.ratio);
    this.setParams(options);this.reset();
  }
  setParams(params={}){
    this.params=normalizeBlood({...this.params,...params});
    const p=this.params;
    this.targetDrive=1+(p.x100?2500:25)*p.preAmp**3;
    this.targetGain=p.postGain**2;this.targetBand=p.preBand;
    this.targetColor=p.color**3;
    this.targetPole=(.2+.7*p.postFilter)**(44100/this.sampleRate);
    // This control is not one of the four smoothed native coefficients.
    this.pole=this.targetPole;
  }
  reset(){
    this.state.fill(0);this.output.fill(0);this.drive=this.targetDrive;
    this.gain=this.targetGain;this.band=this.targetBand;this.color=this.targetColor;
    this.pole=this.targetPole;return this;
  }
  processSample(left,right,params){
    if(params)this.setParams(params);
    const a=this.smooth;
    this.drive+=(this.targetDrive-this.drive)*a;this.gain+=(this.targetGain-this.gain)*a;
    this.band+=(this.targetBand-this.band)*a;this.color+=(this.targetColor-this.color)*a;
    const state=this.state,pre=this.preCoefficients,split=this.splitCoefficients,residual=1-this.band;
    responseCoefficients(pre,this.color,this.ratio);
    const p0=pre[5]+residual*(pre[2]+pre[8]);
    const p1=pre[6]+residual*(pre[3]+pre[9]);
    const p2=pre[7]+residual*(pre[4]+pre[10]);
    for(let channel=0;channel<2;channel++){
      const index=channel*6,input=clamp(finite(channel?right:left),-64,64);
      let filtered;
      if(this.color<1e-8){filtered=residual*input;state[index]=state[index+1]=0;}
      else{
        filtered=p0*input+state[index];
        state[index]=p1*input-pre[0]*filtered+state[index+1];
        state[index+1]=p2*input-pre[1]*filtered;
      }
      const driven=filtered*this.drive;
      const previous=state[index+2],older=state[index+3];
      const w=driven-split[0]*previous-split[1]*older;
      const low=split[2]*w+split[3]*previous+split[4]*older;
      const band=split[5]*w+split[6]*previous+split[7]*older;
      const high=split[8]*w+split[9]*previous+split[10]*older;
      state[index+2]=w;state[index+3]=previous;
      const shaped=clamp((bloodSaturate(low)+bloodSaturate(band)+bloodSaturate(high))*this.gain,-1,1);
      state[index+4]=shaped*(1-this.pole)+state[index+4]*this.pole;
      state[index+5]=state[index+4]*(1-this.pole)+state[index+5]*this.pole;
      this.output[channel]=Number.isFinite(state[index+5])?state[index+5]:0;
      if(!Number.isFinite(state[index+5]))state.fill(0,index,index+6);
    }
    return this.output;
  }
  process(left,right,outL,outR,params){
    if(params)this.setParams(params);
    const count=Math.min(left?.length??0,outL?.length??0,outR?.length??0);
    for(let i=0;i<count;i++){const pair=this.processSample(left[i],right?.[i]??left[i]);outL[i]=pair[0];outR[i]=pair[1];}
    return this.output;
  }
}
