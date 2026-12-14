// Independent PCM kernels. Static saved-control evidence: research/stroll_fx_20261024/dynamics-delay.
import {Delay3Color,DELAY3_CONTROLS,delay3ColorMemoryBytes} from './delay3-color.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const num=(x,d)=>typeof x==='number'&&Number.isFinite(x)?x:d;
const gain=db=>10**(db/20);
const TRANS_BEATS=[.125,.25,.375,.5,.75,1,2,4,8];
const CYCLE=2*Math.PI;
function rate(sr){if(typeof sr!=='number'||!Number.isFinite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid DSP sample rate');return sr;}
export function normalizeStrollEffect(e={}){
  const n=(k,d,a,b)=>clamp(num(e[k],d),a,b);
  if(e.type==='effectorTrans')return {...e,mix:n('mix',1,0,1),depth:n('depth',.5,0,1),releaseControl:n('releaseControl',.5,0,1),
    rateControl:n('rateControl',0,0,1),tempoReduce:n('tempoReduce',0,0,1),bpm:n('bpm',120,10,999),effectBypass:e.effectBypass===true};
  if(e.type==='fruityCompressor')return {...e,thresholdDb:n('thresholdDb',0,-60,0),ratio:n('ratio',1,.4,30),
    makeupDb:n('makeupDb',0,-30,30),attackSeconds:n('attackSeconds',.015,0,.4),releaseSeconds:n('releaseSeconds',.2,.001,4),
    kneeDb:n('kneeDb',0,0,15),compressorMode:Math.round(n('compressorMode',0,0,7)),approximate:true};
  if(e.type==='fruityPhaser')return {...e,rateHz:n('rateHz',1,0,10),minDepth:n('minDepth',.1,0,1),maxDepth:n('maxDepth',.8,0,1),
    stereoPhase:n('stereoPhase',.25,0,.5),stages:Math.round(n('stages',8,3,23)),feedback:n('feedback',.4,0,1),
    dryMix:n('dryMix',.5,0,1),outputGain:n('outputGain',.8,0,1),approximate:true};
  if(e.type!=='delay3')return null;
  const p={...e,tempoSync:e.tempoSync!==false,keepPitch:e.keepPitch===true,delayMode:Math.round(n('delayMode',2,0,3)),
    delayBeats:n('delayBeats',2,1/192,4),delayTimeControl:n('delayTimeControl',(384-1)/767,0,1),
    bpm:n('bpm',120,10,999),inputGain:n('inputGain',1,0,1),timeRight:n('timeRight',1,0,1),
    timeSmooth:n('timeSmooth',.5,0,1),spread:n('spread',1,0,1),modulationRate:n('modulationRate',.495,0,.99),
    modulationSeconds:n('modulationSeconds',0,0,.1),cutoffModulation:n('cutoffModulation',0,0,.5),
    feedback:n('feedback',.625,0,1.25),filterMode:Math.round(n('filterMode',0,0,4)),
    cutoffControl:n('cutoffControl',1,0,1),resonance:n('resonance',0,0,1),distortion:n('distortion',0,0,1),
    saturationMode:Math.round(n('saturationMode',1,0,2)),hardness:n('hardness',0,0,1),symmetry:n('symmetry',0,0,1),
    diffusionAmount:n('diffusionAmount',0,0,1),diffusionSpread:n('diffusionSpread',.5,0,1),rateReductionControl:n('rateReductionControl',1,0,1),bitReductionControl:n('bitReductionControl',1,0,1),
    wetGain:n('wetGain',1,0,1),dryGain:n('dryGain',1,0,1),tone:n('tone',0,-1,1),approximate:true};
  return p;
}
export function delay3Seconds(e){const p=normalizeStrollEffect({...e,type:'delay3'});return p.tempoSync?p.delayBeats*60/p.bpm:
  ((((p.delayTimeControl*.94+.06)**3-.000216)*1.0002160466660799)*.999+.001);}
function delayRingLength(e,sr){const p=normalizeStrollEffect(e);return Math.ceil((delay3Seconds(p)+p.modulationSeconds+.001)*sr)+4;}
const hasColor=p=>p.dynamicColor||p.diffusionAmount>0&&p.delayMode!==3||p.rateReductionControl<1||p.bitReductionControl<1;
export function strollEffectMemoryBytes(e,sr=48000){rate(sr);if(e?.type==='delay3'){const p=normalizeStrollEffect(e);return (p.delayMode===3?0:delayRingLength(p,sr)*8)+128+(hasColor(p)?delay3ColorMemoryBytes(p,sr):0);}return e?.type==='fruityPhaser'?128+23*4*8:128;}
export function strollEffectTailSeconds(e){if(e?.type==='fruityPhaser')return 2;if(e?.type!=='delay3')return 0;const p=normalizeStrollEffect(e),d=delay3Seconds(p)+p.modulationSeconds;
  if(p.delayMode===3)return .1;return Math.min(30,d*(p.feedback<=0?1:p.feedback>=.999?40:Math.ceil(Math.log(.00001)/Math.log(p.feedback)))+(p.diffusionAmount>0?.3:0))+.1;}
export class StrollEffectKernel{
  constructor(effect,sr=48000){this.sampleRate=rate(sr);this.p=normalizeStrollEffect(effect);if(!this.p)throw new TypeError('Unsupported effect');
    this.output=new Float64Array(2);this.state=new Float64Array(14);this.pos=0;this.phase=0;
    if(this.p.type==='delay3'){
      if(this.p.delayMode!==3){const size=delayRingLength(this.p,sr);this.left=new Float32Array(size);this.right=new Float32Array(size);}
      if(hasColor(this.p))this.color=new Delay3Color(this.p,sr,delay3Seconds(this.p));
    }
    if(this.p.type==='fruityPhaser')this.allpass=new Float64Array(23*4);
    this.configure();}
  configure(){const p=this.p,sr=this.sampleRate;if(p.type==='effectorTrans'){
    // Effector TRANS uses a discrete beat division, then the Tempo multiplier.
    const beats=TRANS_BEATS[Math.round(p.rateControl*8)]*Math.pow(1-p.tempoReduce,2);
    this.cyclesPerBeat=1/Math.max(1/512,beats);
    this.phaseStep=CYCLE*(p.bpm/60)*this.cyclesPerBeat/sr;
    this.transReleaseCurve=1+50*Math.pow(1-p.releaseControl,2);
    this.transDrop=1-p.depth*p.depth;
  }else if(p.type==='fruityCompressor'){
    this.attack=p.attackSeconds===0?0:.1**(1/(p.attackSeconds*sr));this.release=.1**(1/(p.releaseSeconds*sr));this.makeup=gain(p.makeupDb);
  }else if(p.type==='fruityPhaser'){this.phaseStep=2*Math.PI*p.rateHz/sr;this.makeup=2*p.outputGain*Math.sqrt(1-p.feedback*p.feedback);
  }else{this.color?.configure(p,delay3Seconds(p));this.delay=delay3Seconds(p)*sr-(this.color?.diffusionFrames||0);this.mod=p.modulationSeconds*sr;this.phaseStep=2*Math.PI*p.modulationRate/sr;
    this.toneA=1-Math.exp(-2*Math.PI*1500/sr);
    this.filterBypass=p.filterMode>=3||p.cutoffControl===1&&p.resonance===0&&p.cutoffModulation===0&&p.filterMode===0;
    this.filterK=2-1.9*p.resonance;
    this.filterG=Math.tan(Math.PI*clamp(20*1000**p.cutoffControl,20,sr*.42)/sr);
    this.saturationDrive=1+24*p.distortion;this.saturationBias=p.symmetry*.25;
    this.saturationZero=p.saturationMode===0?this.saturationBias:p.saturationMode===2?Math.sin(this.saturationBias):Math.tanh(this.saturationBias);}}
  reset(){this.state.fill(0);this.output.fill(0);this.left?.fill(0);this.right?.fill(0);this.allpass?.fill(0);this.color?.reset();this.pos=0;this.phase=0;}
  advanceInitialSilence(frames){
    if(this.p.type==='effectorTrans'){
      for(let i=0;i<frames;i++)this.process(0,0);
      return;
    }
    if(this.p.type!=='fruityCompressor')for(let i=0;i<frames;i++)this.phase=(this.phase+this.phaseStep)%(2*Math.PI);
    if(this.left)this.pos=(this.pos+frames)%this.left.length;
    this.color?.advanceSilence(frames);
    this.output.fill(0);
  }
  setControl(name,value){if(!Object.hasOwn(this.p,name)||typeof value!=='number'||!Number.isFinite(value))return false;
    if(this.p[name]===value)return true;
    if(this.p.type==='delay3'&&Object.hasOwn(DELAY3_CONTROLS,name)){
      const [lo,hi]=DELAY3_CONTROLS[name];value=clamp(value,lo,hi);
      if(name==='diffusionAmount'&&value>0&&this.p.delayMode!==3&&!this.color?.buffers)return false;
      if((name==='rateReductionControl'||name==='bitReductionControl')&&value<1&&!this.color)return false;
      this.p[name]=value;this.configure();return true;
    }
    const next=normalizeStrollEffect({...this.p,[name]:value});if(this.left&&delayRingLength(next,this.sampleRate)>this.left.length)return false;
    if(next.type==='delay3'&&(this.p.delayMode===3)!==(next.delayMode===3))return false;
    if(next.type==='delay3'&&hasColor(next)&&!this.color)return false;
    if(this.color&&!this.color.configure(next,delay3Seconds(next)))return false;
    this.p=next;this.configure();return true;}
  read(buffer,delay){const size=buffer.length,t=(this.pos-clamp(delay,1,size-2)+size)%size,i=Math.floor(t),a=t-i;return buffer[i]*(1-a)+buffer[(i+1)%size]*a;}
  filter(x,ch,lfo){const p=this.p,sr=this.sampleRate,s=this.state;
    if(this.filterBypass)return x;
    // Independent resonant state-variable filter; the native filter law is not claimed.
    const g=p.cutoffModulation===0?this.filterG:Math.tan(Math.PI*clamp(20*1000**clamp(p.cutoffControl+lfo*p.cutoffModulation,0,1),20,sr*.42)/sr),k=this.filterK;
    const i=ch*2,v1=(s[i]+g*(x-s[i+1]))/(1+g*(g+k)),v2=s[i+1]+g*v1;
    s[i]=2*v1-s[i];s[i+1]=2*v2-s[i+1];
    return p.filterMode===1?x-k*v1-v2:p.filterMode===2?v1:p.filterMode===3?x-k*v1:p.filterMode===4?x:v2;}
  saturate(x){const p=this.p;if(p.distortion===0)return x;
    const drive=this.saturationDrive,bias=this.saturationBias;
    // Keep this independent waveshaper non-expansive inside the feedback loop.
    // Uncompensated drive made saved feedback < 1 self-oscillate indefinitely.
    const shaped=p.saturationMode===0?clamp(x*drive+bias,-1,1):
      p.saturationMode===2?Math.sin(clamp(x*drive+bias,-Math.PI/2,Math.PI/2)):
      Math.tanh(x*drive+bias);
    return (shaped-this.saturationZero)/drive;}
  process(left,right=left){left=Number.isFinite(left)?left:0;right=Number.isFinite(right)?right:0;
    const p=this.p,s=this.state,out=this.output;
    if(p.type==='effectorTrans'){
      const phase=this.phase/CYCLE;
      // The first 1% ramps into the drop; a quartic curve recovers to unity.
      let dip=phase*100;
      if(phase>=.01){const t=(phase-.01)/.99,t2=t*t;dip=Math.max(0,1-t2*t2*this.transReleaseCurve);}
      s[0]+=(dip-s[0])*.01;
      const g=p.effectBypass?1:1-p.mix*s[0]*this.transDrop;
      out[0]=left*g;out[1]=right*g;this.phase=(this.phase+this.phaseStep)%CYCLE;return out;
    }
    if(p.type==='fruityPhaser'){
      for(let ch=0;ch<2;ch++){
        const dry=ch?right:left,lfo=(1+Math.sin(this.phase+ch*2*Math.PI*p.stereoPhase))*.5;
        const a=clamp(-p.minDepth-lfo*(p.maxDepth-p.minDepth),-.9999,.9999);let x=dry+s[ch]*p.feedback*.99;
        for(let j=0;j<p.stages;j++){const i=ch*46+j*2,y=a*(x-this.allpass[i])+this.allpass[i+1];this.allpass[i]=y;this.allpass[i+1]=x;x=y;}
        s[ch]=x;out[ch]=(x+p.dryMix*(dry-x))*this.makeup;
      }
      this.phase=(this.phase+this.phaseStep)%(2*Math.PI);return out;
    }
    if(p.type==='fruityCompressor'){
      const peak=Math.max(Math.abs(left),Math.abs(right)),a=peak>s[0]?this.attack:this.release;s[0]=a*s[0]+(1-a)*peak;
      const db=20*Math.log10(Math.max(s[0],1e-20)),over=db-p.thresholdDb,k=p.kneeDb,slope=1/p.ratio-1;
      const gr=k===0?Math.max(0,over)*slope:over<=-k/2?0:over>=k/2?over*slope:(over+k/2)**2/(2*k)*slope;
      const g=gain(gr)*this.makeup;out[0]=left*g;out[1]=right*g;return out;
    }
    if(p.delayMode===3){let l=this.saturate(this.filter(left*p.inputGain,0,0)),r=this.saturate(this.filter(right*p.inputGain,1,0));if(this.color){const y=this.color.process(l,r);l=y[0];r=y[1];}s[4]+=this.toneA*(l-s[4]);s[5]+=this.toneA*(r-s[5]);out[0]=left*p.dryGain+(l+p.tone*(l-s[4]))*p.wetGain;out[1]=right*p.dryGain+(r+p.tone*(r-s[5]))*p.wetGain;return out;}
    const lfo=Math.sin(this.phase),dl=this.delay+lfo*this.mod,dr=this.delay*(p.delayMode===1?Math.max(.01,p.timeRight):1)-lfo*this.mod;
    let l=this.read(this.left,dl),r=this.read(this.right,dr),fl=this.saturate(this.filter(l,0,lfo)),fr=this.saturate(this.filter(r,1,-lfo));
    let writeL=left*p.inputGain+(p.delayMode===2?fr:fl)*p.feedback,writeR=right*p.inputGain+(p.delayMode===2?fl:fr)*p.feedback;
    if(this.color){const y=this.color.process(writeL,writeR);writeL=y[0];writeR=y[1];}
    this.left[this.pos]=clamp(writeL,-16,16);this.right[this.pos]=clamp(writeR,-16,16);
    const mid=(l+r)*.5;l=mid+(l-mid)*p.spread;r=mid+(r-mid)*p.spread;
    s[4]+=this.toneA*(l-s[4]);s[5]+=this.toneA*(r-s[5]);
    l+=p.tone*(l-s[4]);r+=p.tone*(r-s[5]);
    out[0]=left*p.dryGain+l*p.wetGain;out[1]=right*p.dryGain+r*p.wetGain;
    this.pos=(this.pos+1)%this.left.length;this.phase=(this.phase+this.phaseStep)%(2*Math.PI);return out;
  }
}
