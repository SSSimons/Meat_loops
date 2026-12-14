// Independent Love Philter bank graph, output patterns and XY maps. No native code, host or devices.
const biquadTypes=['biquadLP','biquadBP','biquadHP'];
const filterTypes=['svf','lp','ladderLP',...biquadTypes];
const curveFlags=[0,0x1000000,0x2000000,0xff000000].flatMap(base=>[base,base+1,base+2]);
const valid=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
function curve(points,maxX){
  if(!Array.isArray(points)||points.length<2||points.length>256)return null;
  let previous=0;const out=[];
  for(const p of points){if(!p||!valid(p.x,previous,maxX)||!valid(p.y,0,1)||!valid(p.tension??0,-1,1)||
      (p.sourceFlags!==undefined&&(!Number.isInteger(p.sourceFlags)||p.sourceFlags<0||p.sourceFlags>0xffffffff||!curveFlags.includes((p.sourceFlags&~0x10000)>>>0))))return null;
    out.push({...p,tension:p.tension??0});previous=p.x;}
  return out[0].x===0&&previous>0?out:null;
}
function modulator(m={}){
  if(!m||typeof m!=='object'||Object.keys(m).some(k=>!['modX','modY','pattern','lfo'].includes(k)))return null;
  const out={};for(const key of ['modX','modY'])if(m[key]!==undefined){const points=curve(m[key],1+1e-7);if(!points||Math.abs(points.at(-1).x-1)>1e-7)return null;out[key]=points;}
  if(m.pattern!==undefined){const p=m.pattern,points=curve(p?.points,1024);if(!points||p.timeUnit!=='beats'||p.loopStart!==0||p.loopEnd!==points.at(-1).x)return null;out.pattern={...p,points};}
  if(m.lfo!==undefined){
    const lfo=m.lfo;
    if(!lfo||!valid(lfo.cyclesPerBeat,0,16.01)||!valid(lfo.shape,-42,42)||
       !valid(lfo.phase,0,1)||!valid(lfo.amplitude,-1,1))return null;
    out.lfo={...lfo};
  }
  return out;
}
export function normalizeLovePhilter(e={}){
  const banks=e.banks??[{index:0,stages:1,cutoff:.5,resonance:.5,lowGain:1,bandGain:0,highGain:0,inputGain:1,outputGain:1,toNextGain:0}],result=[];
  if(!Array.isArray(banks)||banks.length>8||![1,2,4,8,16].includes(e.oversample??1)||!valid(e.masterGain??1,0,3)||
    !valid(e.modX??.5,0,1)||!valid(e.modY??.5,0,1)||(e.smoothMod!==undefined&&typeof e.smoothMod!=='boolean'))return null;
  let previous=-1;for(const b of banks){if(!b||!Number.isInteger(b.index)||b.index<=previous||b.index>7||!Number.isInteger(b.stages)||b.stages<0||b.stages>3||
    !valid(b.cutoff,0,1)||!valid(b.resonance,0,1)||!valid(b.lowGain,0,1)||!valid(b.bandGain,0,1)||!valid(b.highGain,0,1)||
    !valid(b.inputGain,-3,3)||!valid(b.outputGain,0,3)||!valid(b.toNextGain,-3,3)||!valid(b.pan??0,-1,1))return null;
    const panMod=modulator(b.panMod),volumeMod=modulator(b.volumeMod),cutoffMod=modulator(b.cutoffMod),resonanceMod=modulator(b.resonanceMod),filterType=b.filterType??'svf';if(!panMod||!volumeMod||!cutoffMod||!resonanceMod||panMod.pattern||resonanceMod.pattern||volumeMod.lfo||cutoffMod.lfo||resonanceMod.lfo||!filterTypes.includes(filterType)||!valid(b.cutoffAmount??1,0,2))return null;
    if(filterType!=='svf'&&(b.lowGain!==1||b.bandGain!==0||b.highGain!==0))return null;
    const ladder=filterType==='ladderLP',drive=b.drive??.5;
    if(ladder&&(b.stages>1||!valid(drive,0,1)))return null;
    result.push({...b,filterType,...(ladder?{drive}:{}),pan:b.pan??0,panMod,volumeMod,cutoffMod,resonanceMod,cutoffAmount:b.cutoffAmount??1});previous=b.index;}
  return {...e,type:'lovePhilter',banks:result,oversample:e.oversample??1,masterGain:e.masterGain??1,modX:e.modX??.5,modY:e.modY??.5,smoothMod:e.smoothMod??false,approximate:true,implementationStatus:'partial'};
}
function compile(points){return points?.map(p=>{const k=Math.log(1000001)*Math.abs(p.tension);return {...p,k,den:Math.expm1(k)};});}
export function loveCurveAt(points,x){
  let previous=points[0];
  for(let i=1;i<points.length;i++){
    const next=points[i];
    if(x<next.x){
      let u=Math.max(0,(x-previous.x)/(next.x-previous.x));
      const mode=next.sourceFlags&255;
      if(mode===2)u=0;
      else if(next.tension){
        const mirrored=mode===1&&u>=.5;
        if(mode===1)u=mirrored?2*(1-u):2*u;
        const k=next.k??Math.log(1000001)*Math.abs(next.tension);
        const denominator=next.den??Math.expm1(k);
        u=next.tension<0?Math.expm1(k*u)/denominator:1-Math.expm1(k*(1-u))/denominator;
        if(mode===1)u=mirrored?1-u*.5:u*.5;
      }
      return previous.y+(next.y-previous.y)*u;
    }
    previous=next;
  }
  return previous.y;
}
function compileMod(m){return {lfo:m.lfo?{...m.lfo,denominator:Math.expm1(Math.abs(m.lfo.shape))}:null,modX:compile(m.modX),modY:compile(m.modY),pattern:m.pattern?{...m.pattern,points:compile(m.pattern.points)}:null};}
function modAt(m,x,y,beat,pan=false){let v=pan?0:1;
  if(m.modX){const a=loveCurveAt(m.modX,x);v=pan?v+a-.5:v*a;}
  if(m.modY){const a=loveCurveAt(m.modY,y);v=pan?v+a-.5:v*a;}
  if(m.pattern){const p=m.pattern,t=((beat%p.loopEnd)+p.loopEnd)%p.loopEnd;v*=loveCurveAt(p.points,t);}
  if(!pan)return v;
  const lfo=m.lfo;
  if(!lfo)return v*2;
  const position=lfo.phase+beat*lfo.cyclesPerBeat;
  const phase=position-Math.floor(position);
  const triangle=4*Math.abs(phase-.5)-1;
  const magnitude=Math.abs(triangle);
  let shaped=magnitude;
  if(lfo.shape<0)shaped=Math.expm1(-lfo.shape*magnitude)/lfo.denominator;
  else if(lfo.shape>0)shaped=1-Math.expm1(lfo.shape*(1-magnitude))/lfo.denominator;
  return v*2+lfo.amplitude*Math.sign(triangle)*shaped;
}

function cutoffAt(m,x,y,beat){let value=0;
  if(m.modX)value+=loveCurveAt(m.modX,x)-.5;
  if(m.modY)value+=loveCurveAt(m.modY,y)-.5;
  if(m.pattern){const p=m.pattern,t=((beat%p.loopEnd)+p.loopEnd)%p.loopEnd;value+=loveCurveAt(p.points,t)-.5;}
  return value;
}
// A separate two-integrator low-pass, not an SVF substitute. The saved
// exponential control scales guide the poles; native callback parity is unknown.
export function loveLPCoefficients(cutoff,resonance,stages,sampleRate,out={}){
  if(!valid(cutoff,0,1)||!valid(resonance,0,1)||!Number.isInteger(stages)||stages<1||stages>3||!valid(sampleRate,8000,6144000))throw new RangeError('Invalid Love Philter LP controls');
  const scale=Math.min(1.6,Math.expm1(Math.log(76)*cutoff)*.01324),angle=Math.min(1.2566370614359172,(scale+.007)*44100/sampleRate*Math.PI/2),frequency=2-2*Math.cos(angle);
  const q=(resonance===1?50:Math.expm1(Math.log(1001)*resonance)*.049+1)**(1/stages),feedback=Math.max(.1,1-Math.sqrt(frequency)/q);
  out.frequency=frequency;out.feedback=feedback;return out;
}

function setBiquad(bank,cutoff,resonance,rate){
  const low=bank.filterType==='biquadLP', band=bank.filterType==='biquadBP';
  const scale=Math.expm1(Math.log(1501)*cutoff)*(low ? .0006646666443 : .0003999333421);
  const normalized=Math.min(scale,bank.filterType==='biquadHP' ? .6001 : 1.0001)+(low ? .003 : .0001);
  const angle=Math.min(2.849517146113191,2*Math.PI*normalized*44100/rate);
  const sine=Math.sin(angle),cosine=Math.cos(angle);
  let alpha,numerator;
  if(band){
    const bandwidth=.01+.119899995625*Math.expm1(Math.log(101)*resonance);
    alpha=sine*Math.sinh(Math.LN2*.5*bank.stages*bandwidth*angle/sine);
    numerator=alpha;
  }else{
    const q=(.1+.0249500013888*Math.expm1(Math.log(2001)*resonance))**(1/bank.stages);
    alpha=sine/(2*q);
    numerator=(low?1-cosine:1+cosine)*.5;
  }
  const inverse=1/(1+alpha);
  bank.b0=numerator*inverse;
  bank.b1=band?0:(low?2:-2)*bank.b0;
  bank.b2=band?-bank.b0:bank.b0;
  bank.a1=-2*cosine*inverse;
  bank.a2=(1-alpha)*inverse;
}

function setLadder(bank,cutoff,resonance,rate){
  // Type 11 has separate cutoff and drive laws. The portable model uses
  // four trapezoidal one-poles with a solved feedback loop and input saturation.
  const normalized=Math.min(.65,(.01+.01495*Math.expm1(Math.log(201)*cutoff))*22050/rate);
  const tangent=Math.tan(Math.PI*Math.min(.4,normalized));
  const g=tangent/(1+tangent);
  const drive=.12*Math.expm1(Math.log(251)*bank.drive);
  const correction=.9968+normalized*(1.8409-3.9364*normalized);
  const feedback=resonance*(1.9+.6*Math.min(1,drive))*correction;
  bank.ladderG=g;
  bank.ladderG2=g*g;
  bank.ladderG3=bank.ladderG2*g;
  bank.ladderDrive=drive;
  bank.ladderFeedback=feedback;
  bank.ladderInverse=1/(1+feedback*bank.ladderG3*g);
}

function ladderSample(bank,input,channel){
  const state=bank.state,at=channel*4,g=bank.ladderG;
  const history=(1-g)*(bank.ladderG3*state[at]+bank.ladderG2*state[at+1]+g*state[at+2]+state[at+3]);
  const driven=bank.ladderDrive>.001?Math.tanh(bank.ladderDrive*input)/bank.ladderDrive:input;
  let value=(driven-bank.ladderFeedback*history)*bank.ladderInverse;
  for(let stage=0;stage<4;stage++){
    const index=at+stage,step=g*(value-state[index]);
    value=state[index]+step;
    const next=value+step;
    state[index]=Math.abs(next)<1e-30?0:next;
  }
  return value*(1+bank.ladderFeedback);
}

function bankStateSize(bank){return bank.stages*(bank.filterType==='ladderLP'?8:4);}

function rate(sr){if(!valid(sr,8000,384000))throw new RangeError('Invalid Love Philter sample rate');return sr;}
export function lovePhilterLatencySamples(e){const p=normalizeLovePhilter(e);if(!p)throw new TypeError('Invalid Love Philter');return p.oversample>1&&p.banks.some(b=>b.stages)?12:0;}
export function lovePhilterTailSeconds(e,sr=48000){rate(sr);const p=normalizeLovePhilter(e);if(!p)throw new TypeError('Invalid Love Philter');let seconds=0;
  const factor=lovePhilterLatencySamples(p)?p.oversample:1;
  for(const b of p.banks)if(b.stages){if(b.filterType==='svf'||b.filterType==='ladderLP'){seconds=Math.max(seconds,1);continue;}
    if(biquadTypes.includes(b.filterType)){
      const c={...b};
      const cutoffs=Object.keys(b.cutoffMod).length?[0,1,b.cutoff]:[b.cutoff];
      const resonances=Object.keys(b.resonanceMod).length?[0,1,b.resonance]:[b.resonance];
      for(const cutoff of cutoffs)for(const resonance of resonances){
        setBiquad(c,cutoff,resonance,sr*factor);
        const d=c.a1*c.a1-4*c.a2;
        const pole=d<0?Math.sqrt(c.a2):(Math.abs(c.a1)+Math.sqrt(d))*.5;
        if(pole>0)seconds=Math.max(seconds,Math.min(30,b.stages*Math.log(1e-7)/Math.log(Math.min(.999999999,pole))/(sr*factor)));
      }
      continue;
    }
    const c=loveLPCoefficients(Object.keys(b.cutoffMod).length?0:b.cutoff,b.resonance,b.stages,sr*factor),trace=1+c.feedback-c.frequency,d=trace*trace-4*c.feedback,pole=d<0?Math.sqrt(c.feedback):Math.max(Math.abs((trace+Math.sqrt(d))/2),Math.abs((trace-Math.sqrt(d))/2));
    seconds=Math.max(seconds,pole>0?Math.min(30,b.stages*Math.log(1e-7)/Math.log(Math.min(.999999999,pole))/(sr*factor)):0);
  }return seconds+(lovePhilterLatencySamples(p)?24/sr:0);
}
export function lovePhilterMemoryBytes(e){const p=normalizeLovePhilter(e);if(!p)throw new TypeError('Invalid Love Philter');const k=lovePhilterLatencySamples(p)?p.oversample:1;return (p.banks.reduce((n,b)=>n+bankStateSize(b),0)+4+26+2*(12*k+1)+(12*k+1))*8;}
function coefficients(k){if(k===1)return new Float64Array([1]);const n=12*k+1,c=(n-1)/2,cutoff=.45/k,h=new Float64Array(n);let sum=0;
  for(let i=0;i<n;i++){const x=i-c;h[i]=(x===0?2*cutoff:Math.sin(2*Math.PI*cutoff*x)/(Math.PI*x))*(.54-.46*Math.cos(2*Math.PI*i/(n-1)));sum+=h[i];}for(let i=0;i<n;i++)h[i]/=sum;return h;}
export class LovePhilterKernel{
  constructor(effect={},sampleRate=48000){this.effect=normalizeLovePhilter(effect);if(!this.effect)throw new TypeError('Invalid Love Philter');this.sampleRate=rate(sampleRate);
    this.factor=lovePhilterLatencySamples(this.effect)?this.effect.oversample:1;this.h=coefficients(this.factor);this.input=[new Float64Array(13),new Float64Array(13)];this.filtered=[new Float64Array(this.h.length),new Float64Array(this.h.length)];this.output=new Float64Array(2);this.coreOutput=new Float64Array(2);
    this.banks=this.effect.banks.map(b=>{const scale=Math.expm1(Math.log(51)*b.cutoff)*.01590000092983246+.005;
      const hz=Math.min(sampleRate*this.factor*.4,44100*scale/Math.PI),g=Math.tan(Math.PI*hz/(sampleRate*this.factor)),damping=b.resonance>=1?.2:1-b.resonance*.8999999761581421;
      return {...b,currentCutoff:b.cutoff,currentResonance:b.resonance,isBiquad:biquadTypes.includes(b.filterType),resonanceMod:compileMod(b.resonanceMod),hasResonanceMod:Object.keys(b.resonanceMod).length>0,cutoffMod:compileMod(b.cutoffMod),hasCutoffMod:Object.keys(b.cutoffMod).length>0,panMod:compileMod(b.panMod),volumeMod:compileMod(b.volumeMod),panValue:b.pan,volumeValue:1,g,damping,a1:1/(1+g*(g+damping)),state:new Float64Array(bankStateSize(b))};});this.byIndex=Array(8).fill(null);for(const b of this.banks)this.byIndex[b.index]=b;this.ip=0;this.fp=0;this.modX=this.effect.modX;this.modY=this.effect.modY;this.x=this.modX;this.y=this.modY;this.beat=0;this.smoothPole=.01**(44100/(9216*sampleRate));this.modulated=this.banks.filter(b=>Object.values(b.panMod).some(Boolean)||Object.values(b.volumeMod).some(Boolean)||Object.values(b.cutoffMod).some(Boolean)||b.hasResonanceMod);for(const b of this.banks)if(b.stages&&b.filterType!=='svf')this.coefficients(b,b.cutoff,b.resonance);
  }
  setControl(index,field,value){const b=this.byIndex[index];if(!b||!['cutoff','resonance','cutoffAmount'].includes(field)||!valid(value,0,field==='cutoffAmount'?2:1))throw new RangeError('Invalid Love Philter bank control');
    if(b[field]===value)return;b[field]=value;
    if(field==='cutoffAmount')return;this.coefficients(b,field==='cutoff'?value:b.currentCutoff,field==='resonance'?value:b.currentResonance);
  }
  coefficients(b,cutoff,resonance=b.currentResonance){
    b.currentCutoff=cutoff;
    b.currentResonance=resonance;
    if(b.filterType==='ladderLP'){if(b.stages)setLadder(b,cutoff,resonance,this.sampleRate*this.factor);return;}
    if(b.isBiquad){if(b.stages)setBiquad(b,cutoff,resonance,this.sampleRate*this.factor);return;}
    if(b.filterType==='lp'){if(b.stages)loveLPCoefficients(cutoff,resonance,b.stages,this.sampleRate*this.factor,b);return;}
    const scale=Math.expm1(Math.log(51)*cutoff)*.01590000092983246+.005,hz=Math.min(this.sampleRate*this.factor*.4,44100*scale/Math.PI);b.g=Math.tan(Math.PI*hz/(this.sampleRate*this.factor));
    b.damping=resonance>=1?.2:1-resonance*.8999999761581421;b.a1=1/(1+b.g*(b.g+b.damping));
  }

  setModulation(x,y){if(!valid(x,0,1)||!valid(y,0,1))throw new RangeError('Invalid Love Philter XY control');this.modX=x;this.modY=y;}
  filter(b,y,ch){const s=b.state;
    if(b.filterType==='ladderLP')return b.stages?ladderSample(b,y,ch):y;
    if(b.isBiquad){
      for(let j=0;j<b.stages;j++){
        const at=j*4+ch*2;
        const output=b.b0*y+s[at];
        const first=b.b1*y-b.a1*output+s[at+1];
        const second=b.b2*y-b.a2*output;
        s[at]=Math.abs(first)<1e-30?0:first;
        s[at+1]=Math.abs(second)<1e-30?0:second;
        y=output;
      }
      return y;
    }
    if(b.filterType==='lp'){for(let j=0;j<b.stages;j++){const at=j*4+ch*2,velocity=s[at+1]+(y-s[at])*b.frequency,level=s[at]+velocity,nextVelocity=velocity*b.feedback;
      s[at]=Math.abs(level)<1e-30?0:level;s[at+1]=Math.abs(nextVelocity)<1e-30?0:nextVelocity;y=s[at];}return y;}
    for(let j=0;j<b.stages;j++){const at=j*4+ch*2,v3=y-s[at+1],band=b.a1*(s[at]+b.g*v3),low=s[at+1]+b.g*band,high=y-b.damping*band-low;
    s[at]=Math.abs(2*band-s[at])<1e-30?0:2*band-s[at];s[at+1]=Math.abs(2*low-s[at+1])<1e-30?0:2*low-s[at+1];y=low*b.lowGain+band*b.bandGain+high*b.highGain;}return y;}
  core(left,right){let sumL=0,sumR=0,sendL=0,sendR=0,previous=-2;
    for(const b of this.banks){const l=this.filter(b,left*b.inputGain+(b.index===previous+1?sendL:0),0),r=this.filter(b,right*b.inputGain+(b.index===previous+1?sendR:0),1),gain=b.outputGain*b.volumeValue,p=b.panValue;
      sendL=l*b.toNextGain;sendR=r*b.toNextGain;previous=b.index;
      // Independent output pan matrix; sends remain before the output articulators.
      if(p===0){sumL+=l*gain;sumR+=r*gain;}
      else if(p>0){sumL+=l*(1-p)*gain;sumR+=(r*(1-p*.5)+l*p*.5)*gain;}
      else{sumL+=(l*(1+p*.5)-r*p*.5)*gain;sumR+=r*(1+p)*gain;}
    }this.coreOutput[0]=sumL*this.effect.masterGain;this.coreOutput[1]=sumR*this.effect.masterGain;return this.coreOutput;
  }
  process(left,right=left,beat=this.beat){if(!Number.isFinite(left)||!Number.isFinite(right)||!valid(beat,-1e12,1e12))throw new RangeError('Nonfinite Love Philter input/position');const k=this.factor,h=this.h;
    this.beat=beat+2/this.sampleRate;
    if(this.modulated.length){if(this.effect.smoothMod){this.x=this.modX+(this.x-this.modX)*this.smoothPole;this.y=this.modY+(this.y-this.modY)*this.smoothPole;}else{this.x=this.modX;this.y=this.modY;}
    const x=Math.round(this.x*1024)/1024,y=Math.round(this.y*1024)/1024;
    for(const b of this.modulated){b.panValue=Math.max(-1,Math.min(1,b.pan+modAt(b.panMod,x,y,beat,true)));b.volumeValue=modAt(b.volumeMod,x,y,beat);
      const cutoff=b.hasCutoffMod?Math.max(0,Math.min(1,b.cutoff+b.cutoffAmount*cutoffAt(b.cutoffMod,x,y,beat))):b.cutoff;
      const resonance=b.hasResonanceMod?Math.max(0,Math.min(1,b.resonance+cutoffAt(b.resonanceMod,x,y,beat))):b.resonance;
      if(cutoff!==b.currentCutoff||resonance!==b.currentResonance)this.coefficients(b,cutoff,resonance);
    }}
    this.input[0][this.ip]=left;this.input[1][this.ip]=right;
    if(k===1){const out=this.core(left,right);this.output[0]=out[0];this.output[1]=out[1];}
    else{
      for(let phase=0;phase<k;phase++){let l=0,r=0,read=this.ip;for(let j=phase;j<h.length;j+=k){l+=h[j]*this.input[0][read]*k;r+=h[j]*this.input[1][read]*k;if(--read<0)read=12;}
        const out=this.core(l,r);
        let at=this.fp+phase;
        if(at>=h.length)at-=h.length;
        this.filtered[0][at]=out[0];this.filtered[1][at]=out[1];
      }
      const [filteredLeft,filteredRight]=this.filtered;
      let leftSum=0,rightSum=0,tap=0;
      for(let read=this.fp;read>=0;read--){
        const coefficient=h[tap++];
        leftSum+=coefficient*filteredLeft[read];
        rightSum+=coefficient*filteredRight[read];
      }
      for(let read=h.length-1;tap<h.length;read--){
        const coefficient=h[tap++];
        leftSum+=coefficient*filteredLeft[read];
        rightSum+=coefficient*filteredRight[read];
      }
      this.output[0]=leftSum;this.output[1]=rightSum;
    }
    if(!Number.isFinite(this.output[0])||!Number.isFinite(this.output[1]))throw new RangeError('Nonfinite Love Philter output');
    if(++this.ip===13)this.ip=0;
    this.fp+=k;
    if(this.fp>=h.length)this.fp-=h.length;
    return this.output;
  }

  reset(){for(const b of this.banks){b.state.fill(0);if(b.hasCutoffMod||b.hasResonanceMod)this.coefficients(b,b.cutoff,b.resonance);}for(const b of this.input)b.fill(0);for(const b of this.filtered)b.fill(0);this.output.fill(0);this.coreOutput.fill(0);this.ip=0;this.fp=0;this.beat=0;this.x=this.modX;this.y=this.modY;}
}
