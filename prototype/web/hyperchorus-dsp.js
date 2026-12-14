// Portable independent multivoice chorus; original embedded DSP is never loaded.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const normalized=['delay','feedback','modRate','modAmount','movement','movementRate','mix','phaseDifference'];
const TAU=2*Math.PI;
const normal=v=>Math.abs(v)<2.2250738585072014e-308?0:v;
export function normalizeHyperChorus(raw){
  if(!raw||![4,8].includes(raw.lines))return null;
  for(const name of normalized)if(!finite(raw[name])||raw[name]<0||raw[name]>1)return null;
  if(!finite(raw.lowPassHz)||raw.lowPassHz<7140||raw.lowPassHz>22000||!finite(raw.highPassHz)||raw.highPassHz<120||raw.highPassHz>10900)return null;
  return {...raw,type:'hyperchorus',implementationStatus:'partial',approximate:true};
}
function rate(sr){if(!finite(sr)||sr<8000||sr>384000)throw new RangeError('Invalid Hyper Chorus sample rate');return sr;}
function sumTaps(ring,position,delays,start,end){
  const length=ring.length;
  let sum=0;
  for(let index=start;index<end;index++){
    let read=position-delays[index];
    if(read<0)read+=length;
    const frame=Math.floor(read),fraction=read-frame;
    sum+=ring[frame]*(1-fraction)+ring[frame+1===length?0:frame+1]*fraction;
  }
  return sum;
}
export function hyperChorusMemoryBytes(effect,sampleRate=48000){
  const p=normalizeHyperChorus(effect);
  if(!p)throw new TypeError('Unsupported Hyper Chorus');
  rate(sampleRate);
  const stereoTaps=Number.isInteger(p.lines*p.phaseDifference/2)?p.lines:0;
  return 2*(Math.ceil(sampleRate*.15)+4)*4+(6+4*p.lines+stereoTaps)*8;
}
export function hyperChorusTailSeconds(effect){const p=normalizeHyperChorus(effect);if(!p)throw new TypeError('Unsupported Hyper Chorus');const feedback=Math.abs((p.feedback*2-1)*.9);return .15*Math.max(1,Math.ceil(Math.log(1e-5)/Math.log(Math.max(.01,feedback))));}
export class HyperChorusKernel{
  constructor(effect,sampleRate=48000){
    this.effect=normalizeHyperChorus(effect);if(!this.effect)throw new TypeError('Unsupported Hyper Chorus');this.sampleRate=rate(sampleRate);
    const p=this.effect;this.length=Math.ceil(sampleRate*.15)+4;this.rings=[new Float32Array(this.length),new Float32Array(this.length)];
    this.filters=new Float64Array(4);this.output=new Float64Array(2);this.position=0;this.phase=0;this.movementPhase=0;
    this.delaySeconds=.001+.08*p.delay*p.delay;this.depthSeconds=.0001+.008*p.modAmount*p.modAmount;
    this.rateHz=.03+5*p.modRate*p.modRate;this.moveHz=.01+1.5*p.movementRate*p.movementRate;
    this.feedback=(p.feedback*2-1)*.9;
    this.lowPole=Math.exp(-TAU*Math.min(p.lowPassHz,sampleRate*.45)/sampleRate);
    this.highPole=Math.exp(-TAU*Math.min(p.highPassHz,sampleRate*.45)/sampleRate);
    this.offsets=Float64Array.from({length:p.lines*2},(_,i)=>TAU*(i%p.lines)/p.lines+Math.floor(i/p.lines)*Math.PI*p.phaseDifference);
    this.delays=new Float64Array(p.lines*2);
    const shift=p.lines*p.phaseDifference/2;
    // Integer stereo offsets rotate the same LFO bank; keep each channel's sum order.
    this.sharedShift=Number.isInteger(shift)?shift:null;
    this.rightTaps=this.sharedShift===null?null:new Float64Array(p.lines);
    this.phaseStep=TAU*this.rateHz/sampleRate;this.movementStep=TAU*this.moveHz/sampleRate;
  }
  sumSharedTaps(position,delays,lines,shift){
    const leftRing=this.rings[0],rightRing=this.rings[1],rightTaps=this.rightTaps;
    const length=this.length;
    let left=0,right=0;
    for(let voice=0;voice<lines;voice++){
      let read=position-delays[voice];
      if(read<0)read+=length;
      const frame=Math.floor(read),fraction=read-frame;
      const next=frame+1===length?0:frame+1;
      left+=leftRing[frame]*(1-fraction)+leftRing[next]*fraction;
      rightTaps[voice]=rightRing[frame]*(1-fraction)+rightRing[next]*fraction;
    }
    // The stereo LFO rotates tap indices. Sum in the original right-channel order.
    for(let voice=shift;voice<lines;voice++)right+=rightTaps[voice];
    for(let voice=0;voice<shift;voice++)right+=rightTaps[voice];
    this.output[0]=left;
    this.output[1]=right;
  }
  // Only valid while the rings/filters are pristine. Retain the exact phase
  // additions of the sample path so a later onset has identical modulation.
  advanceInitialSilence(frames){
    for(let i=0;i<frames;i++){
      this.phase+=this.phaseStep;if(this.phase>=TAU)this.phase-=TAU;
      this.movementPhase+=this.movementStep;if(this.movementPhase>=TAU)this.movementPhase-=TAU;
    }
    this.position=(this.position+frames)%this.length;this.output.fill(0);
  }
  process(left,right=left){
    const p=this.effect;left=finite(left)?left:0;right=finite(right)?right:0;
    const lines=p.lines,shift=this.sharedShift,delays=this.delays,position=this.position;
    const count=shift===null?lines*2:lines;
    for(let voice=0;voice<count;voice++){
      const offset=this.offsets[voice],movement=Math.sin(this.movementPhase+offset)*p.movement;
      const mod=Math.sin(this.phase+offset+movement);
      delays[voice]=Math.max(1,(this.delaySeconds+this.depthSeconds*(1+mod))*this.sampleRate);
    }
    if(shift!==null)this.sumSharedTaps(position,delays,lines,shift);
    for(let c=0;c<2;c++){
      const ring=this.rings[c];
      const start=c*lines;
      let sum=shift===null?sumTaps(ring,position,delays,start,start+lines):this.output[c];
      sum/=lines;
      const lp=c*2,hp=lp+1;
      this.filters[lp]=normal((1-this.lowPole)*sum+this.lowPole*this.filters[lp]);
      this.filters[hp]=normal((1-this.highPole)*this.filters[lp]+this.highPole*this.filters[hp]);
      const wet=this.filters[lp]-this.filters[hp],input=c===0?left:right;
      ring[position]=input+this.feedback*wet;
      this.output[c]=input*(1-p.mix)+wet*p.mix;
    }
    if(++this.position===this.length)this.position=0;
    this.phase+=this.phaseStep;if(this.phase>=TAU)this.phase-=TAU;
    this.movementPhase+=this.movementStep;if(this.movementPhase>=TAU)this.movementPhase-=TAU;return this.output;
  }
  reset(){for(const ring of this.rings)ring.fill(0);this.filters.fill(0);this.output.fill(0);this.position=0;this.phase=0;this.movementPhase=0;}
}
