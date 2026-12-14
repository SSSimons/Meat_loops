// Independent reconstruction profile; all physical control mappings are approximations.
const finite=v=>typeof v==='number'&&Number.isFinite(v),TAU=2*Math.PI;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const normal=v=>Math.abs(v)<2.2250738585072014e-308?0:v;
const normalized=['feedback','speed','startPhase','phaseDifference','mix','color','rate1','rate2','depthScale','depthPullDown'];
export function normalizeVintagePhaser(raw){
  if(!raw||raw.profile!=='vintagephaser-v3-independent-engine1')return null;
  for(const name of normalized)if(!finite(raw[name])||raw[name]<0||raw[name]>1)return null;
  for(const name of ['minimumRaw','maximumRaw','manualRaw'])if(!finite(raw[name])||raw[name]<125||raw[name]>2048000)return null;
  for(const [name,min,max] of [['colorFrequencyRaw',5000,650000],['inputHighPassRaw',2000,80000],['feedbackHighPassRaw',2000,80000],['driveRaw',5000,650000]])if(!finite(raw[name])||raw[name]<min||raw[name]>max)return null;
  if(!finite(raw.tension)||Math.abs(raw.tension)>1||![0,1].includes(raw.waveform))return null;
  for(const name of ['manual','mono','invertFeedback'])if(typeof raw[name]!=='boolean')return null;
  return {...raw,type:'vintagephaser',implementationStatus:'partial',approximate:true};
}
export function vintagePhaserMemoryBytes(effect){if(!normalizeVintagePhaser(effect))throw new TypeError('Unsupported Vintage Phaser');return (16+6+2+2+8+8)*8;}
export function vintagePhaserTailSeconds(effect){return Math.min(8,Math.max(.3,12/(2*Math.PI*Math.max(5,Math.min(effect.minimumRaw,effect.maximumRaw)/128)*(1-.85*effect.feedback))));}
export class VintagePhaserKernel{
  constructor(effect,sampleRate=48000){
    this.effect=normalizeVintagePhaser(effect);if(!this.effect)throw new TypeError('Unsupported Vintage Phaser');
    if(!finite(sampleRate)||sampleRate<8000||sampleRate>384000)throw new RangeError('Invalid Vintage Phaser sample rate');
    this.sampleRate=sampleRate;this.stages=new Float64Array(16);this.filters=new Float64Array(6);this.feedbackSamples=new Float64Array(2);this.output=new Float64Array(2);
    const p=this.effect;this.phase=p.startPhase*TAU;this.rateHz=.02+5*p.speed;
    this.inputPole=Math.exp(-TAU*Math.min(p.inputHighPassRaw/100,sampleRate*.45)/sampleRate);
    this.feedbackPole=Math.exp(-TAU*Math.min(p.feedbackHighPassRaw/100,sampleRate*.45)/sampleRate);
    this.shelfPole=Math.exp(-TAU*Math.min(p.colorFrequencyRaw/100,sampleRate*.45)/sampleRate);
    this.shelfGain=10**(p.color*12/20);this.feedback=p.feedback*.85*(p.invertFeedback?-1:1);
    this.drive=1+Math.log1p((p.driveRaw-5000)/5000);
    this.tensionScale=4*p.tension;this.tensionDenominator=Math.expm1(this.tensionScale);
    this.stageFactors=Float64Array.from({length:8},(_,stage)=>.9+.2*stage/7);
    this.coefficients=new Float64Array(8);this.coefficientFrequency=NaN;
    this.phaseStep=TAU*this.rateHz/sampleRate;
  }
  advanceInitialSilence(frames){
    for(let i=0;i<frames;i++){this.phase+=this.phaseStep;if(this.phase>=TAU)this.phase-=TAU;}
    this.output.fill(0);
  }
  process(left,right=left){
    const p=this.effect;left=finite(left)?left:0;right=finite(right)?right:0;if(p.mono)left=right=(left+right)/2;
    const wobble=1+.03*Math.sin(this.phase*(.5+p.rate1*2))+.03*Math.sin(this.phase*(.5+p.rate2*2));
    for(let c=0;c<2;c++){
      let phase=this.phase+c*TAU*p.phaseDifference;
      let lfo=p.waveform===0?(1+Math.sin(phase))/2:1-Math.abs(((phase/TAU)%1+1)%1*2-1);
      if(p.tension)lfo=Math.expm1(this.tensionScale*lfo)/this.tensionDenominator;
      lfo=clamp(lfo*(1+p.depthScale)-p.depthPullDown,0,1);
      const min=p.minimumRaw/128,max=p.maximumRaw/128;
      let freq=p.manual?p.manualRaw/128:min+(max-min)*lfo;
      freq*=wobble;
      freq=clamp(freq,5,this.sampleRate*.45);
      // Equal stereo frequency needs the same bank once, not sixteen tangents.
      if(freq!==this.coefficientFrequency){
        for(let stage=0;stage<8;stage++){
          const t=Math.tan(Math.PI*freq*this.stageFactors[stage]/this.sampleRate);this.coefficients[stage]=(t-1)/(t+1);
        }
        this.coefficientFrequency=freq;
      }
      const input=p.mono?(left+right)*.5:c===0?left:right,low=c*3,feedbackLow=low+1,shelfLow=low+2;
      this.filters[low]=normal((1-this.inputPole)*input+this.inputPole*this.filters[low]);
      let x=input-this.filters[low]+this.feedback*this.feedbackSamples[c];
      x=Math.tanh(x*this.drive)/this.drive;
      for(let stage=0;stage<8;stage++){
        const a=this.coefficients[stage],at=c*8+stage;
        const y=a*x+this.stages[at];this.stages[at]=normal(x-a*y);x=y;
      }
      const previous=this.filters[feedbackLow];this.filters[shelfLow]=normal((1-this.shelfPole)*x+this.shelfPole*this.filters[shelfLow]);
      const colored=x+(this.shelfGain-1)*this.filters[shelfLow];
      // The feedback HP uses its own pole/history; no cross-channel state.
      this.filters[feedbackLow]=normal(this.feedbackPole*previous+(1-this.feedbackPole)*colored);
      this.feedbackSamples[c]=normal(colored-this.filters[feedbackLow]);
      const wet=(input+colored)*.5;this.output[c]=input*(1-p.mix)+wet*p.mix;
    }
    this.phase+=this.phaseStep;if(this.phase>=TAU)this.phase-=TAU;return this.output;
  }
  reset(){this.stages.fill(0);this.filters.fill(0);this.feedbackSamples.fill(0);this.output.fill(0);this.phase=this.effect.startPhase*TAU;this.coefficientFrequency=NaN;}
}
