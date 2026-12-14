// Independent dynamics implementation with physical units, reusable on desktop.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,d=0)=>Number.isFinite(v)?v:d;
const coefficient=(seconds,rate)=>seconds<=0?0:Math.exp(-1/(seconds*rate));
export const DYNAMICS_PARAMETERS=['threshold','ratio','knee','attack','release','makeup','ceiling','sustain','gateThreshold','gateFloor','gateRelease','limiterRelease','limiterSustain','saturationThreshold'];
export class DynamicsKernel{
  constructor(rate){this.rate=rate;this.reduction=0;this.lastAttack=-1;this.lastRelease=-1;}
  sample(detector,p){
    if(p.makeup!==this.lastMakeup){this.lastMakeup=p.makeup;this.makeupGain=10**(p.makeup/20);}
    if(p.ratio===1&&this.reduction===0)return this.makeupGain;
    const level=20*Math.log10(Math.max(1e-12,Math.abs(finite(detector)))),over=level-p.threshold,k=p.knee;
    let reduction=over<=-k/2?0:over>=k/2?(1-1/p.ratio)*over:(1-1/p.ratio)*(over+k/2)**2/(2*Math.max(k,1e-9));
    reduction=Math.max(0,reduction);
    if(p.attack!==this.lastAttack){this.attackCoefficient=coefficient(p.attack,this.rate);this.lastAttack=p.attack;}
    if(p.release!==this.lastRelease){this.releaseCoefficient=coefficient(p.release,this.rate);this.lastRelease=p.release;}
    const a=reduction>this.reduction?this.attackCoefficient:this.releaseCoefficient;
    this.reduction=a*this.reduction+(1-a)*reduction;
    return this.makeupGain*10**(-this.reduction/20);
  }
}
export function normalizeDynamics(f={}){
  const n=(k,d,a,b)=>typeof f[k]==='number'&&Number.isFinite(f[k])?clamp(f[k],a,b):d;
  return {...f,type:'sidechainCompressor',threshold:n('threshold',-18,-120,12),ratio:n('ratio',4,1,1000),knee:n('knee',6,0,48),attack:n('attack',.003,0,2),release:n('release',.15,.001,10),makeup:n('makeup',0,-120,24),ceiling:n('ceiling',4,.000001,8),
    lookahead:n('lookahead',0,0,.1),detectorMode:f.detectorMode==='rms'?'rms':'peak',sustain:n('sustain',0,0,1),
    limiterRelease:n('limiterRelease',.05,.001,10),limiterSustain:n('limiterSustain',0,0,1),
    gateThreshold:n('gateThreshold',-120,-120,0),gateFloor:n('gateFloor',1,0,1),gateRelease:n('gateRelease',.05,.001,10),
    saturationThreshold:n('saturationThreshold',8,.000001,8),
    sidechainFrom:Number.isInteger(f.sidechainFrom)&&f.sidechainFrom>=0&&f.sidechainFrom<=500?f.sidechainFrom:null};
}
export function dynamicsLatencySamples(effect,rate){return Math.round(normalizeDynamics(effect).lookahead*rate);}

// Moving RMS, allocated once. Editing the window resets it without allocating.
export class RmsDetector{
  constructor(rate){this.rate=rate;this.buffer=new Float64Array(Math.ceil(rate)+1);this.window=0;this.windowSeconds=NaN;this.at=0;this.sum=0;this.used=0;}
  reset(){this.at=0;this.sum=0;this.used=0;}
  sample(value,seconds){
    // K-rate window controls are unchanged for almost every sample.
    if(seconds!==this.windowSeconds){this.windowSeconds=seconds;this.windowCount=Math.max(1,Math.min(this.buffer.length,Math.round(seconds*this.rate)));}
    const count=this.windowCount;
    if(count!==this.window){this.window=count;this.reset();}
    const square=finite(value)**2;this.sum+=square-(this.used<count?0:this.buffer[this.at]);this.used=Math.min(count,this.used+1);this.buffer[this.at]=square;
    this.at++;if(this.at>=count)this.at=0;return Math.sqrt(Math.max(0,this.sum)/count);
  }
}
export class DynamicsProcessorKernel{
  constructor(rate,options={}){
    this.rate=rate;this.options=normalizeDynamics(options);this.latencySamples=dynamicsLatencySamples(this.options,rate);
    this.compressor=new DynamicsKernel(rate);this.rms=new RmsDetector(rate);this.limiterRms=new RmsDetector(rate);
    this.size=this.latencySamples+2;this.left=new Float32Array(this.size);this.right=new Float32Array(this.size);
    this.peakValues=new Float64Array(this.size);this.peakIndices=new Float64Array(this.size);this.output=new Float64Array(2);this.reset();
  }
  reset(){
    this.left.fill(0);this.right.fill(0);this.rms.reset();this.limiterRms.reset();this.compressor.reduction=0;
    this.frame=0;this.head=0;this.tail=0;this.limiterGain=1;this.gateGain=1;this.output.fill(0);
  }
  sample(left,right,detector,p=this.options){
    left=finite(left);right=finite(right);detector=finite(detector);
    const detected=this.options.detectorMode==='rms'?this.rms.sample(detector,p.sustain):Math.abs(detector);
    const gain=this.compressor.sample(detected,p);left*=gain;right*=gain;
    const peak=Math.max(Math.abs(left),Math.abs(right)),frame=this.frame,oldest=frame-this.latencySamples;
    // Monotone deque tracks the future peaks relative to delayed output, O(1)
    // amortized work per sample instead of scanning the whole look-ahead.
    while(this.head!==this.tail&&this.peakIndices[this.head]<oldest){if(++this.head===this.size)this.head=0;}
    while(this.head!==this.tail){const previous=this.tail===0?this.size-1:this.tail-1;if(this.peakValues[previous]>peak)break;this.tail=previous;}
    this.peakValues[this.tail]=peak;this.peakIndices[this.tail]=frame;if(++this.tail===this.size)this.tail=0;
    const body=this.limiterRms.sample(peak,p.limiterSustain),futurePeak=Math.max(body,this.peakValues[this.head]);
    const target=Math.min(1,p.ceiling/Math.max(1e-12,futurePeak));
    if(p.limiterRelease!==this.lastLimiterRelease){this.lastLimiterRelease=p.limiterRelease;this.limiterReleaseCoefficient=coefficient(p.limiterRelease,this.rate);}
    this.limiterGain=target<this.limiterGain?target:this.limiterReleaseCoefficient*this.limiterGain+(1-this.limiterReleaseCoefficient)*target;
    if(p.gateThreshold!==this.lastGateThreshold){this.lastGateThreshold=p.gateThreshold;this.gateAmplitude=10**(p.gateThreshold/20);}
    const open=peak>=this.gateAmplitude,gateTarget=open?1:p.gateFloor;
    if(p.gateRelease!==this.lastGateRelease){this.lastGateRelease=p.gateRelease;this.gateReleaseCoefficient=coefficient(p.gateRelease,this.rate);}
    this.gateGain=open?1:this.gateReleaseCoefficient*this.gateGain+(1-this.gateReleaseCoefficient)*gateTarget;
    const at=frame%this.size;this.left[at]=left*this.gateGain;this.right[at]=right*this.gateGain;
    // size is latency + 2, so the delayed read is exactly at + 2 wrapped once.
    let read=at+2;if(read>=this.size)read-=this.size;const post=this.limiterGain;
    for(let ch=0;ch<2;ch++){
      let x=(ch?this.right[read]:this.left[read])*post,absolute=Math.abs(x),sat=p.saturationThreshold;
      if(sat<p.ceiling&&absolute>sat){const span=p.ceiling-sat;x=Math.sign(x)*(sat+span*Math.tanh((absolute-sat)/span));}
      this.output[ch]=clamp(x,-p.ceiling,p.ceiling);
    }
    this.frame=frame+1;return this.output;
  }
}
