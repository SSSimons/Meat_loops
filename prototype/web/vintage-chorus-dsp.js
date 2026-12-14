// Independent stereo delay/colour kernel, without device/platform dependencies.
const finite=v=>typeof v==='number'&&Number.isFinite(v),TAU=2*Math.PI;
const normalized=['speed','phaseDifference','time1','time2','mix','feedback','highPass','gain','noise','startPhase'];
const booleans=['linked','mono','invertWet','noiseGate','tempoSync'];
export function normalizeVintageChorus(effect){
  if(!effect||effect.profile!=='vintage-chorus-v1'||![0,1,2].includes(effect.mode)||![0,1].includes(effect.waveform))return null;
  for(const name of normalized)if(!finite(effect[name])||effect[name]<0||effect[name]>1)return null;
  for(const name of booleans)if(typeof effect[name]!=='boolean')return null;
  if(effect.tempoSync)return null;
  return {...effect,type:'vintagechorus',approximate:true,implementationStatus:'partial'};
}
export function vintageChorusSettings(effect){
  const p=normalizeVintageChorus(effect);if(!p)throw new TypeError('Unsupported Vintage Chorus state');
  const common={gain:10**(12*p.gain/20),mono:p.mono,startPhase:p.startPhase,
    noiseGain:p.noise===0?0:10**((50*p.noise-90)/20),noiseGate:p.noiseGate};
  if(p.mode!==2){
    // Native I/II dispatch ignores the editable modulation/feedback/mix controls.
    if(p.linked)return {...common,rateHz:8,time1Seconds:.002850000048,time2Seconds:.003370000049,
      phaseDifference:.028611112386,waveform:1,mix:.5,invertWet:false,feedback:0,highPassHz:.5};
    return {...common,rateHz:p.mode===0?.4:.6,time1Seconds:.001079999958,time2Seconds:.005229999777,
      phaseDifference:.5,waveform:0,mix:.5,invertWet:false,feedback:0,highPassHz:.5};
  }
  return {...common,rateHz:10*p.speed*p.speed,time1Seconds:(.2+9.8*p.time1)/1000,
    time2Seconds:(.2+9.8*p.time2)/1000,phaseDifference:p.phaseDifference,waveform:p.waveform,
    mix:p.mix,invertWet:p.invertWet,feedback:.63*p.feedback,highPassHz:10+160*p.highPass*p.highPass};
}
function rate(sr){if(!finite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid Vintage Chorus sample rate');return sr;}
export function vintageChorusMemoryBytes(effect,sampleRate=48000){vintageChorusSettings(effect);rate(sampleRate);return 2*(Math.ceil(sampleRate*.02)+4)*4+(6+2)*8;}
export function vintageChorusTailSeconds(effect){const p=vintageChorusSettings(effect);return .02*Math.max(1,Math.ceil(Math.log(1e-6)/Math.log(Math.max(.01,p.feedback))))+Math.max(.3,14/(TAU*p.highPassHz));}
export class VintageChorusKernel{
  constructor(effect,sampleRate=48000){
    this.effect=normalizeVintageChorus(effect);if(!this.effect)throw new TypeError('Unsupported Vintage Chorus state');
    this.sampleRate=rate(sampleRate);this.settings=vintageChorusSettings(this.effect);const p=this.settings;
    this.length=Math.ceil(sampleRate*.02)+4;this.rings=[new Float32Array(this.length),new Float32Array(this.length)];
    this.filters=new Float64Array(6);this.output=new Float64Array(2);this.position=0;this.phase=p.startPhase*TAU;this.seed=0x6a09e667;this.envelope=0;
    this.highPole=Math.exp(-TAU*p.highPassHz/sampleRate);
    // Independent BBD colour surrogate: bounded 12kHz input/output low-pass.
    this.lowPole=Math.exp(-TAU*Math.min(12000,sampleRate*.45)/sampleRate);
  }
  random(){let x=this.seed|0;x^=x<<13;x^=x>>>17;x^=x<<5;this.seed=x>>>0;return (this.seed/2147483648)-1;}
  process(left,right=left){
    left=finite(left)?left:0;right=finite(right)?right:0;const p=this.settings;
    this.envelope=Math.max(Math.abs(left),Math.abs(right),this.envelope*.9995);
    for(let c=0;c<2;c++){
      const original=c===0?left:right,input=p.mono?(left+right)*.5:original,at=c*3;
      const phase=(this.phase+c*TAU*p.phaseDifference)%TAU;
      const lfo=p.waveform===0?(1+Math.sin(phase))*.5:1-Math.abs(phase/Math.PI-1);
      const delay=(p.time1Seconds+(p.time2Seconds-p.time1Seconds)*lfo)*this.sampleRate;
      let position=this.position-Math.max(1,delay);while(position<0)position+=this.length;
      const n=Math.floor(position),f=position-n,ring=this.rings[c];
      let wet=ring[n]*(1-f)+ring[(n+1)%this.length]*f;
      this.filters[at+1]=(1-this.highPole)*wet+this.highPole*this.filters[at+1];wet-=this.filters[at+1];
      const noise=(!p.noiseGate||this.envelope>1e-5)?this.random()*p.noiseGain:0;
      this.filters[at]=(1-this.lowPole)*(input+p.feedback*wet)+this.lowPole*this.filters[at];ring[this.position]=this.filters[at];
      this.filters[at+2]=(1-this.lowPole)*(wet+noise)+this.lowPole*this.filters[at+2];wet=this.filters[at+2];
      this.output[c]=(original*Math.sqrt(1-p.mix)+(p.invertWet?-wet:wet)*Math.sqrt(p.mix))*p.gain;
    }
    this.position=(this.position+1)%this.length;this.phase=(this.phase+TAU*p.rateHz/this.sampleRate)%TAU;return this.output;
  }
  reset(){for(const ring of this.rings)ring.fill(0);this.filters.fill(0);this.output.fill(0);this.position=0;this.phase=this.settings.startPhase*TAU;this.seed=0x6a09e667;this.envelope=0;}
}
