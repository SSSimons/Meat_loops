// Independent fractional-delay modulation, with decoded saved physical controls.
// Pure sample-rate-explicit kernel can be hosted by a future native ASIO adapter.
export const PATCHER_MODULATION_CONTROLS={delaySeconds:[0,.03],depthSeconds:[0,.02],stereoPhase:[0,1],damping:[0,1],feedback:[-.98,.98],dryGain:[0,1],wetGain:[-1,1],crossGain:[-1,1],rate0:[0,5],rate1:[0,5],rate2:[0,5]};
const CHORUS_TABLE_SIZE=4096;
const chorusTables=[];
function chorusTable(shape){
  return chorusTables[shape]??=Float64Array.from({length:CHORUS_TABLE_SIZE},(_,index)=>{
    const phase=index/(CHORUS_TABLE_SIZE/2);
    const wave=phase<1?4*phase*(1-phase):-4*(phase-1)*(2-phase);
    if(shape===0)return .5+.5*wave;
    if(shape===1)return .5+.5*wave**3;
    const angle=phase*Math.PI;
    const multi=(Math.sin(angle)+(Math.sin(3*angle)+Math.sin(2*angle))/3)*3/5;
    return .5+.5*(shape===2?multi:multi**3);
  });
}
function chorusPole(cutoff,rate){
  const t=Math.tan(Math.PI*Math.min(cutoff,rate/4.1)/rate);
  return (1-t)/(1+t);
}
export function normalizePatcherModulation(effect){
  if(effect?.type!=='patcherModulation'||!['flanger','chorus'].includes(effect.algorithm))return null;
  const ranges={delaySeconds:[0,.03],depthSeconds:[0,.02],stereoPhase:[0,1],damping:[0,1],feedback:[-.98,.98],dryGain:[0,1],wetGain:[-1,1],crossGain:[-1,1]};
  for(const [name,[lo,hi]] of Object.entries(ranges))if(typeof effect[name]!=='number'||!Number.isFinite(effect[name])||effect[name]<lo||effect[name]>hi)return null;
  const count=effect.algorithm==='chorus'?3:1;
  if(!Array.isArray(effect.ratesHz)||effect.ratesHz.length!==count||effect.ratesHz.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>5))return null;
  const shapes=effect.chorusWaveforms;
  const custom=shapes!==undefined||effect.chorusCrossover!==undefined||effect.chorusCutoffHz!==undefined;
  if(custom&&(effect.algorithm!=='chorus'||!Array.isArray(shapes)||shapes.length!==3||shapes.some(v=>!Number.isInteger(v)||v<0||v>3)||
    !['full','lowpass','highpass'].includes(effect.chorusCrossover)||!Number.isFinite(effect.chorusCutoffHz)||effect.chorusCutoffHz<8||effect.chorusCutoffHz>13000))return null;
  return {...effect,ratesHz:[...effect.ratesHz],...(custom?{chorusWaveforms:[...shapes]}:{}),approximate:true,implementationStatus:'partial'};
}
function checkedRate(rate){if(!Number.isFinite(rate)||rate<8000||rate>192000)throw new Error('Unsupported modulation sample rate');return rate;}
export function patcherModulationMemoryBytes(effect,rate){
  if(!normalizePatcherModulation(effect))throw new Error('Invalid modulation controls');
  return 2*(Math.ceil(checkedRate(rate)*.06)+4)*8+512;
}
export function patcherModulationTailSeconds(effect){
  const p=normalizePatcherModulation(effect);if(!p)return 0;
  const maximum=p.delaySeconds+p.depthSeconds;
  const delayTail=maximum*(p.feedback===0?1:1+Math.log(1e-5)/Math.log(Math.abs(p.feedback)));
  const filterTail=p.chorusWaveforms&&p.chorusCrossover!=='full'?Math.log(1e-15)/Math.log(chorusPole(p.chorusCutoffHz,48000))/48000:0;
  return Math.min(30,delayTail+filterTail);
}
export class PatcherModulationKernel{
  constructor(effect,sampleRate){
    this.p=normalizePatcherModulation(effect);if(!this.p)throw new Error('Invalid modulation controls');
    this.rate=checkedRate(sampleRate);this.size=Math.ceil(this.rate*.06)+4;
    this.buffers=[new Float64Array(this.size),new Float64Array(this.size)];
    this.out=new Float64Array(2);this.filtered=new Float64Array(2);
    this.osc=this.p.ratesHz.map(hz=>({sin:0,cos:1,stepSin:Math.sin(2*Math.PI*hz/this.rate),stepCos:Math.cos(2*Math.PI*hz/this.rate)}));
    this.phaseSin=Math.sin(this.p.stereoPhase*2*Math.PI);this.phaseCos=Math.cos(this.p.stereoPhase*2*Math.PI);
    if(this.p.chorusWaveforms){
      this.tables=this.p.chorusWaveforms.map(chorusTable);
      this.tableIndices=new Float64Array(3);
      this.tableSteps=Float64Array.from(this.p.ratesHz,hz=>hz*CHORUS_TABLE_SIZE/this.rate);
      this.phaseOffset=Math.round(this.p.stereoPhase*CHORUS_TABLE_SIZE);
      this.previousInput=new Float64Array(2);
      this.pole=chorusPole(this.p.chorusCutoffHz,this.rate);
      this.lowPass=this.p.chorusCrossover==='lowpass';
      this.bandGain=this.lowPass?(1-this.pole)*.5:(1+this.pole)*.5;
    }
    this.reset();
  }
  reset(){this.buffers.forEach(b=>b.fill(0));this.out.fill(0);this.filtered.fill(0);this.previousInput?.fill(0);this.tableIndices?.fill(0);this.position=0;this.frame=0;for(const o of this.osc){o.sin=0;o.cos=1;}}
  // A host may update physical controls at a block boundary without replacing
  // history buffers or restarting the oscillators.
  setControl(name,value){
    const range=PATCHER_MODULATION_CONTROLS[name];
    if(!range||!Number.isFinite(value)||value<range[0]||value>range[1])throw new Error('Invalid modulation control');
    if(name.startsWith('rate')){
      const index=Number(name.slice(4)),o=this.osc[index];if(!o||this.p.ratesHz[index]===value)return;
      this.p.ratesHz[index]=value;o.stepSin=Math.sin(2*Math.PI*value/this.rate);o.stepCos=Math.cos(2*Math.PI*value/this.rate);
      if(this.tableSteps)this.tableSteps[index]=value*CHORUS_TABLE_SIZE/this.rate;
      return;
    }
    if(this.p[name]===value)return;this.p[name]=value;
    if(name==='stereoPhase'){this.phaseSin=Math.sin(value*2*Math.PI);this.phaseCos=Math.cos(value*2*Math.PI);this.phaseOffset=Math.round(value*CHORUS_TABLE_SIZE);}
  }
  read(channel,seconds){
    const distance=Math.max(1,Math.min(this.size-2,seconds*this.rate)),offset=this.position-distance;
    const floor=Math.floor(offset),fraction=offset-floor,a=floor<0?floor+this.size:floor,b=a+1===this.size?0:a+1;
    return this.buffers[channel][a]*(1-fraction)+this.buffers[channel][b]*fraction;
  }
  filterChorus(channel,input){
    const previous=this.previousInput[channel];
    this.previousInput[channel]=input;
    const sample=this.bandGain*(this.lowPass?input+previous:input-previous)+this.pole*this.filtered[channel];
    this.filtered[channel]=Math.abs(sample)<1e-30?0:sample;
    return this.filtered[channel];
  }
  process(left,right=left){
    if(!Number.isFinite(left))left=0;if(!Number.isFinite(right))right=0;
    const p=this.p;let a=0,b=0;
    if(p.algorithm==='flanger'){
      const o=this.osc[0],lfoL=o.sin,lfoR=o.sin*this.phaseCos+o.cos*this.phaseSin;
      a=this.read(0,p.delaySeconds+p.depthSeconds*(.5+.5*lfoL));
      b=this.read(1,p.delaySeconds+p.depthSeconds*(.5+.5*lfoR));
      this.filtered[0]+=p.damping*(a-this.filtered[0]);this.filtered[1]+=p.damping*(b-this.filtered[1]);
      a=this.filtered[0];b=this.filtered[1];
      this.buffers[0][this.position]=left+p.feedback*a;this.buffers[1][this.position]=right+p.feedback*b;
    }else if(this.tables){
      const full=p.chorusCrossover==='full';
      this.buffers[0][this.position]=full?left:this.filterChorus(0,left);
      this.buffers[1][this.position]=full?right:this.filterChorus(1,right);
      for(let voice=0;voice<3;voice++){
        const table=this.tables[voice],phase=this.tableIndices[voice],index=phase|0;
        a+=this.read(0,p.delaySeconds+p.depthSeconds*table[index]);
        b+=this.read(1,p.delaySeconds+p.depthSeconds*table[(index+this.phaseOffset)&(CHORUS_TABLE_SIZE-1)]);
        const next=phase+this.tableSteps[voice];
        this.tableIndices[voice]=next>=CHORUS_TABLE_SIZE?next-CHORUS_TABLE_SIZE:next;
      }
    }else{
      this.buffers[0][this.position]=left;this.buffers[1][this.position]=right;
      for(const o of this.osc){
        a+=this.read(0,p.delaySeconds+p.depthSeconds*(.5+.5*o.sin));
        b+=this.read(1,p.delaySeconds+p.depthSeconds*(.5+.5*(o.sin*this.phaseCos+o.cos*this.phaseSin)));
      }
    }
    this.out[0]=left*p.dryGain+a*p.wetGain+b*p.crossGain;
    this.out[1]=right*p.dryGain+b*p.wetGain+a*p.crossGain;
    if(++this.position===this.size)this.position=0;
    if(this.tables)return this.out;
    this.frame++;
    for(const o of this.osc){const s=o.sin*o.stepCos+o.cos*o.stepSin;o.cos=o.cos*o.stepCos-o.sin*o.stepSin;o.sin=s;
      if((this.frame&4095)===0){const norm=Math.hypot(o.sin,o.cos);o.sin/=norm;o.cos/=norm;}}
    return this.out;
  }
}
// Context is supplied by the caller. This adapter never opens physical devices.
export function createPatcherModulation(context,effect,{dynamic=false}={}){
  const p=normalizePatcherModulation(effect);if(!p)throw new Error('Invalid modulation controls');
  patcherModulationMemoryBytes(p,context.sampleRate);
  const processor=new AudioWorkletNode(context,'vital-patcher-modulation',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',processorOptions:{effect:p,dynamicControls:dynamic}});
  const patcherParameters=[];
  if(dynamic)for(const name of Object.keys(PATCHER_MODULATION_CONTROLS)){
    const index=name.startsWith('rate')?Number(name.slice(4)):null;
    if(index!==null&&index>=p.ratesHz.length)continue;
    const read=index===null?e=>e[name]:e=>e.ratesHz[index],param=processor.parameters.get(name);param.value=read(p);
    patcherParameters.push({name,param,read});
  }
  const processorErrors=[];processor.port.onmessage=({data})=>{if(data?.type==='dsp-error')processorErrors.push({type:p.type,message:String(data.message||'Modulation DSP error')});};
  processor.addEventListener('processorerror',event=>processorErrors.push({type:p.type,message:event.message||'Modulation processorerror'}));
  let disposed=false;
  return {input:processor,output:processor,nodes:[processor],patcherParameters,latencySamples:0,processorErrors,
    resetState(){if(!disposed)processor.port.postMessage({type:'seek'});},
    disconnect(){if(disposed)return;disposed=true;processor.port.postMessage({type:'dispose'});processor.disconnect();}};
}
