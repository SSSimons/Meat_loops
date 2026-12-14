// Portable Spreader signal paths for imported and previously saved projects.
const MAX_DELAY_SECONDS=.0063492064364254475;
const FRACTIONS=[1,.73,.41,.19];
export function normalizeSpreader(effect={}){
  const width=effect.width??.5,separation=effect.separation??0,lowBypassHz=effect.lowBypassHz??0,monoBass=effect.monoBass??false;
  if(!Number.isFinite(width)||!Number.isFinite(separation)||width<0||width>1||Math.abs(separation)>1||
      !Number.isFinite(lowBypassHz)||(lowBypassHz!==0&&(lowBypassHz<10||lowBypassHz>10000))||typeof monoBass!=='boolean'||
      (effect.effectEnabled!==undefined&&typeof effect.effectEnabled!=='boolean'))return null;
  return {...effect,type:'spreader',width,separation,lowBypassHz,monoBass,
    effectEnabled:effect.effectEnabled??true,response:effect.response==='two-delay'?'two-delay':'legacy',
    approximate:true,implementationStatus:'partial'};
}
function rate(value){if(typeof value!=='number'||!Number.isFinite(value)||value<8000||value>384000)throw new RangeError('Unsupported Spreader sample rate');return value;}
function lengths(sampleRate){rate(sampleRate);return FRACTIONS.map(x=>Math.max(1,Math.round(sampleRate*MAX_DELAY_SECONDS*x)));}
const maxDelay=sampleRate=>Math.floor(rate(sampleRate)*MAX_DELAY_SECONDS);
export function spreaderMemoryBytes(effect,sampleRate=48000){const p=normalizeSpreader(effect);if(!p)throw new TypeError('Unsupported Spreader profile');
  if(p.response==='two-delay')return 8*(maxDelay(sampleRate)+1)+160;
  return 4*lengths(sampleRate).reduce((a,b)=>a+b,0)+32+(p.lowBypassHz>0?16:0);}
export function spreaderTailSeconds(effect={},sampleRate=48000){const p=normalizeSpreader(effect);if(!p)throw new TypeError('Unsupported Spreader profile');rate(sampleRate);
  if(p.response==='two-delay')return .04+34/(2*Math.PI*Math.max(10,p.lowBypassHz));
  if(!p.lowBypassHz)return .25;
  const t=Math.tan(Math.PI*Math.min(p.lowBypassHz,sampleRate*.45)/sampleRate),pole=Math.abs((1-t)/(1+t));
  return .25+Math.ceil(28/Math.max(1e-12,-Math.log(pole)))/sampleRate;
}
export class SpreaderKernel{
  constructor(effect={},sampleRate=48000){
    this.effect=normalizeSpreader(effect);if(!this.effect)throw new TypeError('Unsupported Spreader profile');
    this.sampleRate=rate(sampleRate);
    if(this.effect.response==='two-delay'){
      this.phaseNetwork=new SpreaderPhaseNetwork(this.effect,sampleRate);
      return;
    }
    this.rings=lengths(sampleRate).map(n=>new Float32Array(n));
    this.positions=new Uint32Array(4);this.output=new Float64Array(2);
    if(this.effect.lowBypassHz>0){const g=Math.tan(Math.PI*Math.min(this.effect.lowBypassHz,sampleRate*.45)/sampleRate);this.lowG=g/(1+g);this.lowState=new Float64Array(2);}
  }
  reset(){
    if(this.phaseNetwork){this.phaseNetwork.reset();return;}
    for(const ring of this.rings)ring.fill(0);this.positions.fill(0);this.output.fill(0);this.lowState?.fill(0);
  }
  process(left,right){
    if(!Number.isFinite(left)||!Number.isFinite(right))throw new RangeError('Non-finite Spreader input');
    if(this.phaseNetwork)return this.phaseNetwork.process(left,right);
    const e=this.effect,out=this.output;
    const mid=(left+right)*.5,side=(left-right)*.5;
    let lowMid=0,lowSide=0;
    if(this.lowState){const s=this.lowState,g=this.lowG,vm=(mid-s[0])*g,vs=(side-s[1])*g;
      lowMid=vm+s[0];lowSide=vs+s[1];s[0]=lowMid+vm;s[1]=lowSide+vs;}
    const highMid=mid-lowMid,highSide=side-lowSide;
    let signal=highMid;
    // Our phase decorrelator preserves the original mono sum. The tap ratios
    // are independent design choices, not recovered FL constants.
    for(let i=0;i<4;i++){
      const ring=this.rings[i],p=this.positions[i],delayed=ring[p],next=delayed-.5*signal;
      ring[p]=signal+.5*next;this.positions[i]=(p+1)%ring.length;signal=next;
    }
    if(!e.effectEnabled||(e.width===0&&e.separation===0&&!(e.monoBass&&this.lowState))){out[0]=left;out[1]=right;return out;}
    const widened=(e.monoBass?0:lowSide)+(1-e.separation)*(highSide+e.width*(signal-highMid)*.5);
    out[0]=mid+widened;out[1]=mid-widened;return out;
  }
}

class SpreaderPhaseNetwork{
  constructor(effect,sampleRate){
    const sr=sampleRate,maximum=maxDelay(sr);
    this.effect=effect;
    this.delay=Math.floor(maximum*effect.width);
    this.sideDelay=new Float32Array(maximum+1);
    this.midDelay=new Float32Array(maximum+1);
    this.split=new Float64Array(8);
    this.splitOutput=new Float64Array(4);
    this.phase=new Float64Array(6);
    this.output=new Float64Array(2);
    this.g=Math.tan(Math.PI*Math.min(Math.max(10,effect.lowBypassHz),sr*.45)/sr);
    this.denominator=1/(1+this.g*(this.g+Math.SQRT2));
    const reciprocal=1/Math.tan(Math.PI*Math.min(15000,sr*.45)/sr);
    this.phaseDivider=1/(1+reciprocal);
    this.phaseFeedback=1-reciprocal;
    this.phaseSlope=reciprocal*.5;
    this.reset();
  }
  reset(){
    for(const buffer of [this.split,this.splitOutput,this.phase,this.output,this.midDelay,this.sideDelay])buffer.fill(0);
    this.position=0;
  }
  crossover(input,offset){
    const state=this.split,g=this.g,d=this.denominator,k=Math.SQRT2;
    const band=(input-state[offset+1]-(k+g)*state[offset])*g*d;
    const bandSample=state[offset]+band;
    const low=state[offset+1]+g*bandSample;
    state[offset]+=2*band;state[offset+1]+=2*g*bandSample;
    const second=(low-state[offset+3]-(k+g)*state[offset+2])*g*d;
    const secondBand=state[offset+2]+second;
    const lowTwo=state[offset+3]+g*secondBand;
    state[offset+2]+=2*second;state[offset+3]+=2*g*secondBand;
    this.splitOutput[offset/2]=input-2*k*bandSample;
    this.splitOutput[offset/2+1]=lowTwo;
  }
  phasePair(input,index,polarity){
    const p=this.phase,previous=p[index];
    p[index+1]=polarity*((input+previous)*.5-polarity*this.phaseFeedback*p[index+1])*this.phaseDivider;
    p[index+2]=polarity*((input-previous)*this.phaseSlope-polarity*this.phaseFeedback*p[index+2])*this.phaseDivider;
    p[index]=input;
  }
  process(left,right){
    const {effect:e,output}=this;
    if(!e.effectEnabled){output[0]=left;output[1]=right;return output;}
    this.crossover(left,0);this.crossover(right,4);
    const [allL,lowL,allR,lowR]=this.splitOutput;
    const lowSum=lowL+lowR,allSum=allL+allR;
    const highL=allL-lowL,highR=allR-lowR;
    const at=this.position,read=(at-this.delay+this.midDelay.length)%this.midDelay.length;
    this.sideDelay[at]=highL-highR;this.midDelay[at]=allSum-lowSum;
    this.phasePair(-this.sideDelay[read],0,-1);
    this.phasePair(this.midDelay[read]*e.width,3,1);
    this.position=(at+1)%this.midDelay.length;
    const [,sideLow,sideHigh,,midLow,midHigh]=this.phase;
    const sum=allSum+sideHigh*.79621434;
    const common=.5*(sum+2*sideLow-(e.monoBass?0:lowSum));
    const difference=(.5*(lowSum-2*(sideLow-highL)-sum)+.39810717*(midHigh+sideHigh)+midLow+sideLow)*(1-e.separation);
    output[0]=common+(e.monoBass?0:lowL)+difference;
    output[1]=common+(e.monoBass?0:lowR)-difference;
    return output;
  }
}
