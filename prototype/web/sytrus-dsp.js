/* Independent six-operator phase/ring modulation. No Image-Line code or tables.
 * A decoded patch supplies parameters; this kernel never selects a sound by name.
 * Matrix convention is source -> destination. Phase modulation is in radians;
 * the importer must state its native-to-radian conversion separately.
 */
import {createMangoCoefficients,updateMangoCoefficients,mangoSample} from './sytrus-mango.js';
import {compileWaveShaperTable,lookupWaveShaperTable,normalizeWaveShaper} from './waveshaper-dsp.js';

const TAU=2*Math.PI,OP_COUNT=6,MAX_POINTS=128,TABLE_SIZE=2048;
const nativeEnvelopeLogBase=Math.log(1000001);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const finite=(value,fallback,min,max)=>Number.isFinite(Number(value))?clamp(Number(value),min,max):fallback;
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const list=value=>Array.isArray(value)||ArrayBuffer.isView(value)?value:[];
const waveNames=new Set(['sine','triangle','saw','sawtooth','square','harmonics','noise']);

/** Values are linear amplitudes; envelope times are seconds, phases are cycles. */
export function normalizeSytrusEnvelope(input={},fallback={}){
  input=object(input);fallback=object(fallback);
  const points=[];let previous=0;
  for(const raw of list(input.points).slice(0,MAX_POINTS)){
    const p=object(raw),time=finite(p.time,previous,previous,120);
    points.push({time,value:finite(p.value,0,fallback.minValue??-8,fallback.maxValue??8),tension:finite(p.tension,0,-1,1),
      ...(p.curve==='symmetricExponential'||p.curve==='singleExponential'?{curve:p.curve}:{})});previous=time;
  }
  const sustainIndex=Math.round(finite(input.sustainIndex,-1,-1,points.length-1));
  const loopStart=Math.round(finite(input.loopStart,-1,-1,points.length-1));
  const loopEnd=Math.round(finite(input.loopEnd,sustainIndex,-1,points.length-1));
  return {enabled:input.enabled!==false,attack:finite(input.attack,fallback.attack??.002,0,30),
    decay:finite(input.decay,fallback.decay??.1,0,60),sustain:finite(input.sustain,fallback.sustain??1,fallback.minValue??-8,fallback.maxValue??8),
    release:finite(input.release??input.releaseSeconds,fallback.release??.15,.001,30),
    points,sustainIndex,loopStart:loopEnd>loopStart?loopStart:-1,loopEnd:loopEnd>loopStart?loopEnd:-1,
    ...(input.scaleRelease===true?{scaleRelease:true}:{}),
    ...(Number.isFinite(input.harmorReleaseTension)&&sustainIndex>=0&&sustainIndex<points.length-1?
      {harmorReleaseTension:clamp(input.harmorReleaseTension,-1,1),
        ...(input.harmorReleaseSymmetric===true?{harmorReleaseSymmetric:true}:{})}:{})};
}

export function normalizeSytrusPatch(value={}){
  const input=object(value),master=object(input.master),unison=object(master.unison);
  const operators=Array.from({length:OP_COUNT},(_,i)=>{
    const op=object(list(input.operators)[i]);
    const harmonics=Array.from(list(op.harmonics).slice(0,256),(x)=>finite(x,0,-8,8));
    const harmonicPhases=Array.from(list(op.harmonicPhases).slice(0,256),(x)=>finite(x,0,-1,1));
    const rawDecay=list(op.harmonicDecay);
    const harmonicDecay=op.waveform==='harmonics'&&harmonics.length&&rawDecay.length===harmonics.length?
      Array.from(rawDecay,x=>finite(x,0,0,1e6)):null;
    const amplitudeShapeRaw=Number.isInteger(op.amplitudeShapeRaw)?clamp(op.amplitudeShapeRaw,-128,128):0;
    return {enabled:op.enabled!==false,ratio:finite(op.ratio,1,0,64),offsetHz:finite(op.offsetHz,0,-20000,20000),
      detuneCents:finite(op.detuneCents,0,-2400,2400),phase:finite(op.phase,0,-256,256),level:finite(op.level,1,-4,4),
      pan:finite(op.pan,0,-1,1),waveform:waveNames.has(op.waveform)?op.waveform:'sine',harmonics,harmonicPhases,
      ...(op.oscillatorShape==='descendingSaw'?{oscillatorShape:op.oscillatorShape}:{}),
      ...(input.routingMode==='sytrus'&&op.freeRunningPhase===true?{freeRunningPhase:true}:{}),
      ...(amplitudeShapeRaw?{amplitudeShapeRaw}:{}),
      ...(harmonicDecay?{harmonicDecay}:{}),
      velocitySensitivity:finite(op.velocitySensitivity,0,0,1),
      envelope:normalizeSytrusEnvelope(op.envelope??{enabled:false,release:.008}),
      pitchEnvelope:op.pitchEnvelope?normalizeSytrusEnvelope(op.pitchEnvelope,{attack:0,decay:0,sustain:0,release:.15,minValue:-2400,maxValue:2400}):null,
      panEnvelope:op.panEnvelope?normalizeSytrusEnvelope(op.panEnvelope,{attack:0,decay:0,sustain:0,release:.15,minValue:-1,maxValue:1}):null};
  });
  const matrix=(source,limit)=>Array.from({length:OP_COUNT},(_,i)=>Array.from({length:OP_COUNT},(_,j)=>finite(list(list(source)[i])[j],0,-limit,limit)));
  const filters=Array.from({length:3},(_,i)=>{
    const f=object(list(input.filters)[i]),type=['lowpass','highpass','bandpass','notch','allpass','phaser','bypass'].includes(f.type)?f.type:'bypass';
    const vanillaHighpass=type==='highpass'&&f.cutoffMode==='vanillaHighpass';
    const m=object(f.mango),mango=type==='lowpass'&&typeof m.drive==='number'?{
      drive:finite(m.drive,0,0,1),resonance:finite(m.resonance,0,0,1),spread:m.spread===true,
      forceOversampling:m.forceOversampling===true,normalizeFeedback:m.normalizeFeedback===true}:null;
    const waveShaper=normalizeWaveShaper(f.waveShaper),cutoffMaps=object(f.cutoffMaps);
    const keyMap=normalizeCutoffMap(cutoffMaps.key),velocityMap=normalizeCutoffMap(cutoffMaps.velocity);
    return {enabled:f.enabled!==false,type,cutoff:finite(f.cutoff,20000,10,40000),resonance:finite(f.resonance,.707,.1,vanillaHighpass?50:24),
      stages:Math.round(finite(f.stages,1,1,mango?3:4)),keyTrack:finite(f.keyTrack,0,-2,2),level:finite(f.level,1,-4,4),pan:finite(f.pan,0,-1,1),
      inputs:Array.from({length:OP_COUNT},(_,op)=>finite(list(f.inputs)[op],0,-4,4)),output:finite(f.output,0,-4,4),
      cutoffEnvelopeAmount:finite(f.cutoffEnvelopeAmount,1,-8,8),
      cutoffMode:vanillaHighpass?'vanillaHighpass':f.cutoffMode==='normalized'?'normalized':'octaves',
      ...(type==='highpass'&&f.firstOrder===true?{firstOrder:true}:{}),
      cutoffNormalized:finite(f.cutoffNormalized,.5,-2,2),
      phaserOrder:Math.round(finite(f.phaserOrder,4,1,10)),phaserFeedback:finite(f.phaserFeedback,0,-.95,.95),
      cutoffEnvelope:f.cutoffEnvelope?normalizeSytrusEnvelope(f.cutoffEnvelope,{attack:0,decay:0,sustain:0,release:.15}):null,
      levelEnvelope:f.levelEnvelope?normalizeSytrusEnvelope(f.levelEnvelope):null,
      ...(keyMap.length||velocityMap.length?{cutoffMaps:{key:keyMap,velocity:velocityMap}}:{}),
      ...(mango?{mango}:{}),
      ...(waveShaper?{waveShaper}:{}),
      ...(f.levelEnvelopeBeforeFilter===true?{levelEnvelopeBeforeFilter:true}:{})};
  });
  return {schema:'vital-sytrus-patch-v1',version:1,operators,fm:matrix(input.fm,64),rm:matrix(input.rm,1),
    outputs:Array.from({length:OP_COUNT},(_,i)=>finite(list(input.outputs)[i],i===0?1:0,-4,4)),
    filters,filterRoutes:Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>finite(list(list(input.filterRoutes)[i])[j],0,-4,4))),
    fmDepthScale:finite(input.fmDepthScale,1,0,32),
    ...(input.routingMode==='sytrus'?{routingMode:'sytrus'}:{}),
    master:{gain:finite(master.gain,.22,0,4),pan:finite(master.pan,0,-1,1),transpose:finite(master.transpose,0,-48,48),
      ...(input.routingMode==='sytrus'&&[8,96].includes(master.filterFrames44100)?{filterFrames44100:master.filterFrames44100}:{}),
      unison:{voices:Math.round(finite(unison.voices,1,1,9)),detuneCents:finite(unison.detuneCents,0,0,200),
        panSpread:finite(unison.panSpread,0,0,1),phaseSpread:finite(unison.phaseSpread,0,0,1),
        ...(unison.mode===2?{mode:2,gainMix:finite(unison.gainMix,1,0,1)}:{})}},
    // Metadata is deliberately not executed, but survives project save/import.
    evidence:typeof input.evidence==='string'?input.evidence.slice(0,2048):undefined,
    calibration:Object.fromEntries(['pitch','levels','routing','fmPhaseScale','harmonicPhaseUnits','filters','articulations'].map(key=>[key,object(input.calibration)[key]===true]))};
}

function normalizeCutoffMap(raw){
  let previous=0;
  return list(raw).slice(0,MAX_POINTS).map(point=>{
    const [x,y]=list(point);
    previous=finite(x,previous,previous,1);
    return [previous,finite(y,0,-.5,.5)];
  });
}

function cutoffMapAt(points,position){
  if(!points.length)return 0;
  let [x,y]=points[0];
  if(position<x)return y;
  for(let i=1;i<points.length;i++){
    const [nextX,nextY]=points[i];
    if(position<nextX)return y+(nextY-y)*(position-x)/(nextX-x);
    x=nextX;y=nextY;
  }
  return y;
}

function shaped(t,tension){
  if(Math.abs(tension)<1e-6)return t;
  const bend=Math.expm1(tension*5);
  return Math.expm1(tension*5*t)/bend;
}
function nativeEnvelopeGain(position,tension,symmetric){
  const bend=tension*nativeEnvelopeLogBase;
  // A symmetric segment reflects its first half about the midpoint.
  const t=symmetric?2*Math.min(position,1-position):position;
  const gain=bend>0?Math.expm1(bend*(1-t))/Math.expm1(bend):
    bend<0?1-Math.expm1(-bend*t)/Math.expm1(-bend):1-t;
  return symmetric?.5+(position<=.5?.5:-.5)*gain:gain;
}
function segmentWeight(point,position){
  if(point.curve==='symmetricExponential'||point.curve==='singleExponential')
    return 1-nativeEnvelopeGain(position,point.tension,point.curve==='symmetricExponential');
  return shaped(position,point.tension);
}
function pointAt(env,time){
  const points=env.points;if(!points.length)return 0;
  if(time<=points[0].time)return points[0].value;
  for(let i=1;i<points.length;i++)if(time<points[i].time){
    const p=points[i-1],n=points[i],span=n.time-p.time;
    const position=span>0?(time-p.time)/span:1;
    const weight=segmentWeight(n,position);
    return p.value+(n.value-p.value)*weight;
  }
  return points.at(-1).value;
}
function heldTime(env,time){
  const points=env.points;
  if(env.loopStart>=0&&env.loopEnd>env.loopStart){
    const from=points[env.loopStart].time,to=points[env.loopEnd].time;
    if(to>from&&time>to)return from+(time-from)%(to-from);
  }
  if(env.sustainIndex>=0)return Math.min(time,points[env.sustainIndex].time);
  return time;
}
function heldEnvelope(env,time){
  if(!env.enabled)return 1;
  if(env.points.length)return pointAt(env,heldTime(env,time));
  if(env.attack>0&&time<env.attack)return time/env.attack;
  if(env.decay>0&&time<env.attack+env.decay)return 1+(env.sustain-1)*(time-env.attack)/env.decay;
  return env.sustain;
}
function releaseLength(env){
  if(env.points.length&&env.sustainIndex>=0&&env.sustainIndex<env.points.length-1)
    return clamp(env.points.at(-1).time-env.points[env.sustainIndex].time,.001,30);
  return env.release;
}
/** Pure evaluator also used by import diagnostics/tests. */
export function sytrusEnvelopeAt(envelope,time,gateTime=Infinity,forcedRelease=null){
  const env=envelope,timeBefore=Math.max(0,time),gate=Math.max(0,gateTime);
  if(timeBefore<gate)return heldEnvelope(env,timeBefore);
  const elapsed=timeBefore-gate,atGate=heldEnvelope(env,gate),duration=forcedRelease??releaseLength(env);
  if(elapsed>=duration)return 0;
  if(forcedRelease===null&&env.enabled&&env.harmorReleaseTension!==undefined){
    const gain=nativeEnvelopeGain(elapsed/duration,env.harmorReleaseTension,env.harmorReleaseSymmetric);
    return atGate*gain*gain;
  }
  if(forcedRelease===null&&env.enabled&&env.points.length&&env.sustainIndex>=0&&env.sustainIndex<env.points.length-1){
    const points=env.points,index=env.sustainIndex,origin=points[index].time;
    if(env.scaleRelease){
      const sustain=points[index].value;
      return sustain?atGate*pointAt(env,origin+elapsed)/sustain:atGate*(1-elapsed/duration);
    }
    // A short note starts its release at the actual level, not sustain's level.
    const first=points[index+1];
    if(elapsed<first.time-origin){
      const span=first.time-origin;
      return atGate+(first.value-atGate)*segmentWeight(first,span>0?elapsed/span:1);
    }
    return pointAt(env,origin+elapsed);
  }
  return atGate*(1-elapsed/duration);
}

function orderGraph(patch){
  const incoming=Array.from({length:OP_COUNT},()=>[]),outgoing=Array.from({length:OP_COUNT},()=>[]),degree=new Uint8Array(OP_COUNT);
  for(let src=0;src<OP_COUNT;src++)for(let dst=0;dst<OP_COUNT;dst++)if(patch.fm[src][dst]||patch.rm[src][dst]){
    incoming[dst].push({src,fm:patch.fm[src][dst]*patch.fmDepthScale,rm:patch.rm[src][dst]});
    if(src!==dst){outgoing[src].push(dst);degree[dst]++;}
  }
  const order=[];
  if(patch.routingMode==='sytrus'){
    for(let i=0;i<OP_COUNT;i++)order.push(i);
  }else{
    const done=new Uint8Array(OP_COUNT);
    for(let pass=0;pass<OP_COUNT;pass++)for(let i=0;i<OP_COUNT;i++)if(!done[i]&&degree[i]===0){
      done[i]=1;order.push(i);for(const dst of outgoing[i])degree[dst]--;
    }
    for(let i=0;i<OP_COUNT;i++)if(!done[i])order.push(i);
  }
  const position=new Uint8Array(OP_COUNT);order.forEach((value,index)=>position[value]=index);
  for(let dst=0;dst<OP_COUNT;dst++)for(const edge of incoming[dst])edge.delayed=position[edge.src]>=position[dst];
  // Cull unused operators recursively, including FM/RM sources of used operators.
  const usedFilters=new Uint8Array(3),filterDegree=new Uint8Array(3),filterOrder=[],filterDone=new Uint8Array(3);
  for(let i=0;i<3;i++)if(patch.filters[i].output)usedFilters[i]=1;
  for(let pass=0;pass<3;pass++)for(let dst=0;dst<3;dst++)if(usedFilters[dst])for(let src=0;src<3;src++)if(patch.filterRoutes[src][dst])usedFilters[src]=1;
  for(let src=0;src<3;src++)for(let dst=0;dst<3;dst++)if(src!==dst&&patch.filterRoutes[src][dst])filterDegree[dst]++;
  for(let pass=0;pass<3;pass++)for(let src=0;src<3;src++)if(!filterDone[src]&&filterDegree[src]===0){
    filterDone[src]=1;filterOrder.push(src);for(let dst=0;dst<3;dst++)if(src!==dst&&patch.filterRoutes[src][dst])filterDegree[dst]--;
  }
  for(let i=0;i<3;i++)if(!filterDone[i])filterOrder.push(i);
  const filterPosition=new Uint8Array(3);filterOrder.forEach((f,i)=>filterPosition[f]=i);
  const filterIncoming=patch.filters.map((_,dst)=>patch.filters.flatMap((__,src)=>patch.filterRoutes[src][dst]?[{src,gain:patch.filterRoutes[src][dst],delayed:filterPosition[src]>=filterPosition[dst]}]:[]));
  const used=new Uint8Array(OP_COUNT);for(let i=0;i<OP_COUNT;i++){
    if(patch.outputs[i])used[i]=1;
    for(let f=0;f<3;f++)if(usedFilters[f]&&patch.filters[f].inputs[i])used[i]=1;
  }
  for(let pass=0;pass<OP_COUNT;pass++)for(let dst=0;dst<OP_COUNT;dst++)if(used[dst])for(const edge of incoming[dst])used[edge.src]=1;
  return {order:order.filter(i=>used[i]&&patch.operators[i].enabled),incoming,filterOrder:filterOrder.filter(i=>usedFilters[i]),filterIncoming};
}

export function sytrusTailSeconds(value){
  const patch=normalizeSytrusPatch(value),graph=orderGraph(patch);
  return patchTail(patch,graph);
}
function patchTail(patch,graph,filterTail=patchFilterTail(patch,graph)){
  const envelopeTail=Math.max(.001,...graph.order.map(i=>releaseLength(patch.operators[i].envelope)),
    ...graph.filterOrder.map(i=>patch.filters[i].levelEnvelope?releaseLength(patch.filters[i].levelEnvelope):0));
  return Math.min(30,envelopeTail+filterTail);
}
function patchFilterTail(patch,graph){
  return graph.filterOrder.reduce((sum,i)=>{const f=patch.filters[i];
    const cutoff=f.cutoffMode==='vanillaHighpass'?vanillaHighpassHz(f.cutoffNormalized):f.cutoff;
    return sum+(f.enabled&&f.type!=='bypass'?Math.min(4,8*f.resonance*f.stages/(Math.PI*cutoff)):0);
  },0);
}

function vanillaHighpassHz(position){
  const scaled=(1501**clamp(position,0,2)-1)*.00039993334212340415;
  return 44100*(.0001+Math.min(scaled,.6001));
}
function patchFilterCoefficients(filter,key,sampleRate,modulation=0,target){
  const position=filter.cutoffNormalized+modulation;
  const vanillaHighpass=filter.cutoffMode==='vanillaHighpass';
  let frequency=filter.cutoff*2**modulation;
  if(vanillaHighpass)frequency=vanillaHighpassHz(position);
  else if(filter.cutoffMode==='normalized')frequency=20*1000**clamp(position*2,0,1);
  if(filter.keyTrack)frequency*=2**((key-60)/12*filter.keyTrack);
  if(filter.enabled&&filter.firstOrder){
    const tangent=Math.tan(Math.PI*clamp(frequency,10,sampleRate*.49)/sampleRate);
    const b0=1/(1+tangent),out=target??new Float64Array(5);
    out[0]=b0;out[1]=-b0;out[2]=0;out[3]=(tangent-1)*b0;out[4]=0;
    return out;
  }
  return coefficients(filter.enabled?filter.type:'bypass',frequency,filter.resonance,sampleRate,target,vanillaHighpass);
}

function coefficients(type,frequency,q,sampleRate,target=new Float64Array(5),vanillaHighpass=false){
  if(type==='bypass'){target[0]=1;target[1]=target[2]=target[3]=target[4]=0;return target;}
  const omega=vanillaHighpass?clamp(TAU*frequency/sampleRate,0,2.849517146113191):TAU*clamp(frequency,10,sampleRate*.49)/sampleRate;
  const cos=Math.cos(omega),alpha=Math.sin(omega)/(2*q),a0=1+alpha;
  let b0,b1,b2;
  if(type==='highpass'){b0=(1+cos)/2;b1=-(1+cos);b2=b0;}
  else if(type==='bandpass'){b0=alpha;b1=0;b2=-alpha;}
  else if(type==='notch'){b0=1;b1=-2*cos;b2=1;}
  else if(type==='allpass'||type==='phaser'){b0=1-alpha;b1=-2*cos;b2=1+alpha;}
  else {b0=(1-cos)/2;b1=1-cos;b2=b0;}
  target[0]=b0/a0;target[1]=b1/a0;target[2]=b2/a0;target[3]=-2*cos/a0;target[4]=(1-alpha)/a0;return target;
}
function filterSample(input,state,coefficient,stages,channel){
  let sample=input;const b0=coefficient[0],b1=coefficient[1],b2=coefficient[2],a1=coefficient[3],a2=coefficient[4];
  for(let stage=0;stage<stages;stage++){
    const offset=stage*4+channel*2,output=clamp(sample*b0+state[offset],-64,64);
    state[offset]=clamp(sample*b1-output*a1+state[offset+1],-64,64);state[offset+1]=clamp(sample*b2-output*a2,-64,64);sample=output;
  }
  return sample;
}

// Independent all-pass cascade with bounded feedback and dry/wet mix.
// This implements the filter family, not the proprietary Cherry response.
function phaserSample(input,state,coefficient,filter,channel){
  const feedbackOffset=40+channel,stages=filter.phaserOrder;
  const wet=filterSample(clamp(input+state[feedbackOffset]*filter.phaserFeedback,-32,32),state,coefficient,stages,channel);
  state[feedbackOffset]=wet;
  return (input+wet)*.5;
}

const filterShaperCache=new Map();
function filterShaperTable(shaper){
  if(!shaper?.mix)return null;
  const key=JSON.stringify([shaper.bipolar,shaper.interpolate,shaper.points]);
  let table=filterShaperCache.get(key);
  if(!table){
    const samples=compileWaveShaperTable(shaper.points,shaper.bipolar);
    table={samples,area:null};
    // Independent antialiasing for steep, odd transfer curves. Each integral
    // is in table coordinates, so a secant gives the mean over a sample.
    if(shaper.interpolate&&!shaper.bipolar&&samples[0]===0&&Math.abs(samples[1])>=32){
      const area=table.area=new Float64Array(samples.length);
      for(let i=1;i<samples.length;i++)area[i]=area[i-1]+.5*(samples[i-1]+samples[i]);
    }
    if(filterShaperCache.size>=16)filterShaperCache.delete(filterShaperCache.keys().next().value);
    filterShaperCache.set(key,table);
  }
  return table;
}

function shaperArea({samples,area},x){
  const last=samples.length-1;
  if(x>=last)return area[last]+(x-last)*samples[last];
  const i=Math.floor(x),f=x-i;
  return area[i]+f*(samples[i]+.5*f*(samples[i+1]-samples[i]));
}

function filterChannel(input,state,coefficient,filter,channel,shaperTable){
  let filtered;
  if(filter.enabled&&filter.mango)filtered=mangoSample(input,state,coefficient,channel);
  else if(filter.enabled&&filter.type==='phaser')filtered=phaserSample(input,state,coefficient,filter,channel);
  else filtered=filterSample(input,state,coefficient,filter.stages,channel);
  if(!shaperTable)return filtered;
  const shaper=filter.waveShaper;
  const x=filtered*shaper.preGain,{samples,area}=shaperTable;
  let wet;
  if(area){
    const at=42+channel,prev=state[at],scale=samples.length-1;
    state[at]=x;
    wet=Math.abs(x-prev)<1e-7?lookupWaveShaperTable(samples,(x+prev)*.5,false,true):
      (shaperArea(shaperTable,Math.abs(x)*scale)-shaperArea(shaperTable,Math.abs(prev)*scale))/((x-prev)*scale);
  }else wet=lookupWaveShaperTable(samples,x,shaper.bipolar,shaper.interpolate);
  wet/=32768;
  return filtered+(wet-filtered)*shaper.mix;
}

// Mipmapped Fourier tables limit partials to Nyquist as note pitch changes.
// This does not remove all sidebands created by deep phase modulation.
const tableCache=new Map();
function shapedWaveSpectrum(op){
  const count=256,sine=new Float64Array(count),cosine=new Float64Array(count);
  const saw=op.oscillatorShape==='descendingSaw';
  for(const [index,amplitude] of op.harmonics.entries()){
    if(!amplitude)continue;
    const harmonic=index+1,phase=TAU*(op.harmonicPhases[index]||0);
    for(let multiple=1;multiple<=(saw?Math.floor(count/harmonic):1);multiple++){
      const partial=harmonic*multiple-1,level=saw?amplitude*2/(Math.PI*multiple):amplitude;
      sine[partial]+=level*Math.cos(phase*multiple);
      cosine[partial]+=level*Math.sin(phase*multiple);
    }
  }
  const shape=op.amplitudeShapeRaw;
  if(shape){
    const samples=new Float64Array(TABLE_SIZE);
    for(let partial=0;partial<count;partial++){
      const sinGain=sine[partial],cosGain=cosine[partial];
      if(!sinGain&&!cosGain)continue;
      const step=TAU*(partial+1)/TABLE_SIZE;
      for(let i=0;i<TABLE_SIZE;i++)samples[i]+=sinGain*Math.sin(step*i)+cosGain*Math.cos(step*i);
    }
    let peak=1;
    for(const sample of samples)peak=Math.max(peak,Math.abs(sample));
    const power=Math.log(1e18)*Math.expm1(Math.log(21)*Math.abs(shape)/128)/20;
    const divisor=Math.expm1(power),boost=shape>0;
    for(let i=0;i<TABLE_SIZE;i++){
      const x=samples[i]/peak,magnitude=Math.abs(x);
      const y=boost?1-Math.expm1(power*(1-magnitude))/divisor:Math.expm1(power*magnitude)/divisor;
      samples[i]=Math.sign(x)*y;
    }
    // Analysis occurs once per cached waveform. The harmonic playback tables
    // still remove upper partials for high notes after the nonlinear shaping.
    for(let partial=0;partial<count;partial++){
      const step=TAU*(partial+1)/TABLE_SIZE,rotateSin=Math.sin(step),rotateCos=Math.cos(step);
      let oscillatorSin=0,oscillatorCos=1,sumSin=0,sumCos=0;
      for(const sample of samples){
        sumSin+=sample*oscillatorSin;sumCos+=sample*oscillatorCos;
        const nextSin=oscillatorSin*rotateCos+oscillatorCos*rotateSin;
        oscillatorCos=oscillatorCos*rotateCos-oscillatorSin*rotateSin;oscillatorSin=nextSin;
      }
      sine[partial]=2*sumSin/TABLE_SIZE;cosine[partial]=2*sumCos/TABLE_SIZE;
    }
  }
  return {harmonics:sine.map((value,i)=>Math.hypot(value,cosine[i])),
    harmonicPhases:sine.map((value,i)=>Math.atan2(cosine[i],value)/TAU)};
}

function waveTables(op){
  if(op.waveform==='sine'||op.waveform==='noise')return null;
  const hasWaveControls=op.waveform==='harmonics'&&(op.oscillatorShape||op.amplitudeShapeRaw);
  const key=JSON.stringify([op.waveform,op.harmonics,op.harmonicPhases,
    hasWaveControls?op.oscillatorShape:null,hasWaveControls?op.amplitudeShapeRaw:null]);
  if(tableCache.has(key))return tableCache.get(key);
  const {harmonics,harmonicPhases}=hasWaveControls?shapedWaveSpectrum(op):op;
  const levels=[];
  for(let count=1;count<=256;count*=2){
    const table=new Float32Array(TABLE_SIZE+1);
    for(let harmonic=1;harmonic<=count;harmonic++){
      let amplitude=harmonics[harmonic-1]||0,phase=TAU*(harmonicPhases[harmonic-1]||0);
      if(op.waveform==='saw'||op.waveform==='sawtooth')amplitude=(harmonic%2?1:-1)/harmonic;
      else if(op.waveform==='square')amplitude=harmonic%2?1/harmonic:0;
      else if(op.waveform==='triangle')amplitude=harmonic%2?((harmonic%4===1?1:-1)/(harmonic*harmonic)):0;
      if(!amplitude)continue;
      for(let sample=0;sample<TABLE_SIZE;sample++)table[sample]+=amplitude*Math.sin(TAU*harmonic*sample/TABLE_SIZE+phase);
    }
    // Basic shapes have unit peak; imported harmonic amplitude remains meaningful.
    let peak=0;if(op.waveform!=='harmonics')for(let i=0;i<TABLE_SIZE;i++)peak=Math.max(peak,Math.abs(table[i]));
    if(peak>0)for(let i=0;i<TABLE_SIZE;i++)table[i]/=peak;
    table[TABLE_SIZE]=table[0];levels.push(table);
  }
  if(tableCache.size>=32)tableCache.delete(tableCache.keys().next().value);
  tableCache.set(key,levels);return levels;
}
function wave(op,tables,phase,frequency,sampleRate){
  if(!tables)return Math.sin(phase);
  const allowed=Math.floor(sampleRate*.49/Math.max(.001,Math.abs(frequency)));
  const level=clamp(Math.floor(Math.log2(Math.max(1,allowed))),0,tables.length-1),table=tables[level];
  const position=((phase/TAU)%1+1)%1*TABLE_SIZE,index=Math.floor(position),mix=position-index;
  return table[index]+(table[index+1]-table[index])*mix;
}

function whiteNoise(frame,seed){
  const value=Math.imul((frame^seed)>>>0,0x9e3779b1);
  const mixed=Math.imul(value^(value>>>16),0x85ebca6b);
  return ((mixed^(mixed>>>13))>>>0)/0x80000000-1;
}

const IMAGE_SINE_SIZE=4096;
const IMAGE_ABSOLUTE_GAIN_ENERGY=1.6428422;
let imageSine;
const sineTable=()=>imageSine??=Float32Array.from({length:IMAGE_SINE_SIZE+1},(_,i)=>Math.sin(TAU*i/IMAGE_SINE_SIZE));

/** Harmonic amplitudes fall independently. Phases use the common oscillator clock. */
class DecayingHarmonics{
  constructor(op,sampleRate,age){
    const n=op.harmonics.length;
    this.indices=new Uint16Array(n);this.gains=new Float64Array(n);this.rates=new Float64Array(n);
    this.phases=op.harmonicPhases;this.table=sineTable();this.count=0;this.nyquist=sampleRate*.49;
    for(let i=0;i<n;i++){
      const gain=op.harmonics[i]*Math.exp(-op.harmonicDecay[i]*age);
      if(Math.abs(gain)<1e-10)continue;
      this.gains[i]=gain;this.rates[i]=Math.exp(-op.harmonicDecay[i]/sampleRate);
      this.indices[this.count++]=i;
    }
  }
  next(phase,hz){
    const root=phase/TAU,limit=this.nyquist/Math.max(.001,Math.abs(hz));
    let output=0,count=0;
    for(let active=0;active<this.count;active++){
      const i=this.indices[active],gain=this.gains[i];
      if(Math.abs(gain)<1e-10)continue;
      this.indices[count++]=i;this.gains[i]=gain*this.rates[i];
      const harmonic=i+1;
      if(harmonic>=limit)continue;
      const cycles=root*harmonic+(this.phases[i]||0);
      const position=(cycles-Math.floor(cycles))*IMAGE_SINE_SIZE,index=position|0,fraction=position-index;
      output+=gain*(this.table[index]+(this.table[index+1]-this.table[index])*fraction);
    }
    this.count=count;
    return output;
  }
}

function validImageSpectrum(image){
  const n=image?.frames*image?.partials,steps=image?.gainSteps??1,phase=image?.initialPhases;
  const loop=image?.loop,active=image?.activePartials;
  return Number.isInteger(image?.frames)&&image.frames>=1&&image.frames<=128&&
    [255,516].includes(image.partials)&&image.secondsPerFrame>=.0005&&image.secondsPerFrame<=1&&
    Number.isInteger(steps)&&steps>=1&&steps<=8&&n*steps<=131072&&
    image.amplitudes instanceof Float32Array&&image.amplitudes.length===n*steps&&
    (phase==null||phase instanceof Float32Array&&phase.length===image.partials)&&
    (image.dryAmplitudes==null||image.dryAmplitudes instanceof Float32Array&&image.dryAmplitudes.length===n*steps)&&
    (loop==null||(loop.mode==='pingpong'&&loop.start>=0&&loop.end<image.frames-1&&loop.end-loop.start>=.001&&
      loop.initial>=loop.start&&loop.initial<=loop.end&&image.loopIntegral instanceof Float64Array&&image.loopIntegral.length===n))&&
    (active==null||(active instanceof Uint16Array&&active.length<=image.partials&&
      active.every((index,i)=>index<image.partials&&(!i||index>active[i-1]))))&&
    (image.voices==null||(Array.isArray(image.voices)&&image.voices.length>=2&&image.voices.length<=9&&
      image.voices.every(voice=>voice&&voice.ratio>=.9&&voice.ratio<=1.1&&voice.pan>=-1&&voice.pan<=1&&
        voice.phase>=0&&voice.phase<=1&&voice.gain>0&&voice.gain<=1)))&&
    image.ratios instanceof Float32Array&&image.ratios.length===n;
}

function loopFrameAt(loop,distance){
  const span=loop.end-loop.start,period=2*span;
  const phase=(loop.initial-loop.start+distance)%period;
  return loop.start+Math.min(phase,period-phase);
}

class ImageSpectrumOscillator {
  constructor(image,sampleRate,unisonPhase=0){
    this.image=image;this.sampleRate=sampleRate;this.phases=new Float64Array(image.partials);
    if(image.initialPhases)this.phases.set(image.initialPhases);
    // Harmor offsets each partial by its ratio to the fundamental before
    // applying the resynthesis image's pitch changes.
    if(unisonPhase){
      const step=image.unisonPhaseByPartial?1:0;
      for(let i=0;i<image.partials;i++)this.phases[i]+=(1+i*step)*unisonPhase;
    }
    this.frameStep=1/(sampleRate*image.secondsPerFrame);
    this.autoGainMix=finite(image.autoGainMix,0,0,1);
    this.started=false;
    sineTable();
  }
  seek(frame,fraction,frequency){
    const {partials,secondsPerFrame,ratios,frames}=this.image;
    for(let i=0;i<partials;i++){
      let area=0;
      for(let f=0;f<frame;f++)area+=(ratios[f*partials+i]+ratios[(f+1)*partials+i])*.5;
      const a=ratios[frame*partials+i],b=ratios[Math.min(frame+1,frames-1)*partials+i];
      area+=fraction*(a+(b-a)*fraction*.5);
      const cycles=this.phases[i]+area*secondsPerFrame*frequency;
      this.phases[i]=cycles-Math.floor(cycles);
    }
  }
  seekLoop(distance,frequency){
    const {loop,partials,secondsPerFrame,activePartials}=this.image,span=loop.end-loop.start,period=2*span;
    const travelled=loop.initial-loop.start+distance;
    const turns=Math.floor(travelled/period),remainder=travelled%period;
    const position=loopFrameAt(loop,distance);
    for(let partial=0,count=activePartials?.length??partials;partial<count;partial++){
      const i=activePartials?activePartials[partial]:partial;
      const start=this.integralAt(loop.start,i),end=this.integralAt(loop.end,i);
      const oneWay=end-start,at=this.integralAt(position,i);
      const fraction=remainder<=span?at-start:2*oneWay-(at-start);
      const area=2*turns*oneWay+fraction+start-this.integralAt(loop.initial,i);
      const cycles=this.phases[i]+area*secondsPerFrame*frequency;
      this.phases[i]=cycles-Math.floor(cycles);
    }
  }
  integralAt(position,partial){
    const {partials,ratios,loopIntegral}=this.image;
    const frame=Math.floor(position),fraction=position-frame,from=frame*partials+partial;
    const a=ratios[from],b=ratios[from+partials];
    return loopIntegral[from]+fraction*(a+(b-a)*fraction*.5);
  }
  next(age,frequency,phaseOffset){
    const {frames,partials,secondsPerFrame,gainSteps=1,amplitudes,ratios,dryAmplitudes,loop,activePartials}=this.image;
    const distance=age/secondsPerFrame,position=loop?loopFrameAt(loop,distance):distance;
    const frame=Math.floor(position),fraction=position-frame;
    if(frame>=frames)return 0;
    if(!this.started){
      if(age>0){
        if(loop)this.seekLoop(distance,frequency);
        else this.seek(frame,fraction,frequency);
      }
      this.started=true;
    }
    const from=frame*partials,last=frame===frames-1,to=last?from:from+partials;
    const after=Math.min(frame+2,frames-1)*partials;
    const gainPosition=position*gainSteps,gainFrame=Math.floor(gainPosition);
    const gainFrom=gainFrame*partials,gainTo=Math.min(gainFrame+1,frames*gainSteps-1)*partials;
    const gainFraction=gainPosition-gainFrame,gainFade=last?1-fraction:1;
    const segment=Math.min(1-fraction,this.frameStep),remaining=this.frameStep-segment;
    const firstCentre=fraction+segment*.5,nextCentre=remaining*.5;
    const nextPosition=loop?loopFrameAt(loop,distance+this.frameStep):0;
    const loopNextFrame=Math.floor(nextPosition),loopNextFraction=nextPosition-loopNextFrame;
    const loopNextFrom=loopNextFrame*partials;
    const cycles=frequency*secondsPerFrame,step=frequency/this.sampleRate,phaseCycles=phaseOffset/TAU;
    let signal=0,energy=0,referenceEnergy=dryAmplitudes?0:IMAGE_ABSOLUTE_GAIN_ENERGY;
    for(let partial=0,count=activePartials?.length??partials;partial<count;partial++){
      const i=activePartials?activePartials[partial]:partial;
      const a=ratios[from+i],b=ratios[to+i],slope=b-a;
      const ratio=a+slope*fraction,delta=ratio*step;
      const nextA=loop?ratios[loopNextFrom+i]:0;
      const area=loop?(ratio+nextA+(ratios[loopNextFrom+partials+i]-nextA)*loopNextFraction)*.5*this.frameStep:
        (a+slope*firstCentre)*segment+(remaining>0?(b+(ratios[after+i]-b)*nextCentre)*remaining:0);
      const phase=this.phases[i],nextPhase=phase+area*cycles;
      this.phases[i]=nextPhase-Math.floor(nextPhase);
      const absolute=Math.abs(delta);
      if(absolute>=.49)continue;
      const bandGain=absolute>.46?(.49-absolute)/.03:1;
      if(dryAmplitudes){
        const dry=dryAmplitudes[gainFrom+i];
        referenceEnergy+=((dry+(dryAmplitudes[gainTo+i]-dry)*gainFraction)*bandGain)**2;
      }
      const gain=amplitudes[gainFrom+i];
      const amplitude=(gain+(amplitudes[gainTo+i]-gain)*gainFraction)*bandGain;
      if(amplitude===0)continue;
      if(this.autoGainMix)energy+=amplitude*amplitude;
      const shifted=phase+phaseCycles,pos=(shifted-Math.floor(shifted))*IMAGE_SINE_SIZE,index=Math.floor(pos);
      const value=imageSine[index]+(imageSine[index+1]-imageSine[index])*(pos-index);
      signal+=value*amplitude;
    }
    // The gain law uses spectral energy before note velocity and envelope gain.
    // Keep the end-of-image fade outside the energy calculation.
    if(energy>0){
      const match=clamp(Math.sqrt(referenceEnergy/energy),1/4096,4096);
      signal*=1+this.autoGainMix*(match-1);
    }
    return signal*gainFade;
  }
}

/** Per-note DSP state. next() returns a reused [left,right] pair: no audio-loop allocations. */
export class SytrusKernel {
  constructor(patch,options={}){
    this.sampleRate=finite(options.sampleRate,44100,8000,192000);
    this.key=finite(options.key,60,0,131);this.velocity=finite(options.velocity,100,0,128)/100;
    this.age=finite(options.elapsed,0,0,7200);this.gateTime=this.age+finite(options.gateDuration,.25,0,7200);
    this.noiseFrame=Math.round(this.age*this.sampleRate);
    this.noteStartFrame=Math.round(finite(options.noteStartSeconds,0,0,1e8)*this.sampleRate);
    this.startRatio=2**(finite(options.startCents,0,-10800,10800)/1200);
    this.noiseSeed=Math.imul(Math.round(finite(options.noiseSeed,0,0,1e9))+this.key,0x27d4eb2d);
    this.forcedRelease=null;this.fadeStart=Infinity;this.fadeDuration=.015;this.finished=false;this.frame=0;this.result=new Float64Array(2);
    this.envelopes=new Float64Array(OP_COUNT);this.pitchEnvelopes=new Float64Array(OP_COUNT);this.panEnvelopes=new Float64Array(OP_COUNT);
    this.layers=[];this.filterCoefficients=[];this.filterLevels=new Float64Array(3);this.cutoffOffsets=new Float64Array(3);
    this.filterLevelSteps=new Float64Array(3);
    this.setPatch(patch,true);
  }
  setPatch(value,initialize=false){
    const oldPatch=this.patch;
    this.patch=normalizeSytrusPatch(value);this.graph=orderGraph(this.patch);
    const interval=this.patch.master.filterFrames44100;
    this.filterFrames=interval?4*Math.max(1,Math.round(interval*this.sampleRate/(4*44100))):16;
    this.filterFrame=0;
    this.filterLevelSteps.fill(0);
    this.tables=this.patch.operators.map(op=>op.harmonicDecay?null:waveTables(op));
    const oldShapers=this.filterShaperTables;
    this.filterShaperTables=this.patch.filters.map(filter=>filterShaperTable(filter.waveShaper));
    const sameFilterState=oldPatch?.routingMode===this.patch.routingMode&&oldPatch?.filters.map((old,index)=>{
      const filter=this.patch.filters[index];
      return Boolean(old.enabled&&old.mango)===Boolean(filter.enabled&&filter.mango);
    });
    const images=this.patch.operators.map((_,i)=>validImageSpectrum(value?.imageSpectra?.[i])?value.imageSpectra[i]:null);
    const velocityPosition=Math.min(1,this.velocity*100/128);
    this.envelopeOffsets=images.map(image=>finite(image?.velocityAttackSeconds,0,0,120)*velocityPosition);
    this.imageEnd=this.graph.order.length&&this.graph.order.every(i=>images[i]&&!images[i].loop)?
      Math.max(...this.graph.order.map(i=>images[i].frames*images[i].secondsPerFrame)):Infinity;
    const unison=this.patch.master.unison,old=this.layers;
    const imageVoiceCount=Math.max(1,...images.map(image=>image?.voices?.length??1));
    const imageUnison=imageVoiceCount>1&&unison.voices===1;
    const nativeUnison=unison.mode===2&&unison.voices>1;
    const nativeLayerGain=nativeUnison?1-(3**(1-1/unison.voices)-1)*.5:1;
    this.outputGain=this.patch.master.gain/(nativeUnison?1:Math.sqrt(unison.voices));
    this.layers=Array.from({length:imageUnison?imageVoiceCount:unison.voices},(_,i)=>{
      const spread=unison.voices===1?0:i*2/(unison.voices-1)-1;
      // Saved mode 2 alternates detune polarity and mirrors it for odd counts.
      const flip=(i%2===1)!==(unison.voices%2===1&&2*i>unison.voices);
      const detuneSpread=nativeUnison?Math.abs(spread)*(flip?-1:1):spread;
      const phaseOffset=(nativeUnison?i/unison.voices:spread)*unison.phaseSpread;
      const layerGain=nativeUnison?nativeLayerGain*(unison.gainMix+2*(1-Math.abs(spread))*(1-unison.gainMix)):1;
      const detune=2**(detuneSpread*unison.detuneCents/1200);
      const phases=old[i]?.phases||new Float64Array(OP_COUNT),previous=old[i]?.previous||new Float64Array(OP_COUNT);
      if(initialize||!old[i])for(let op=0;op<OP_COUNT;op++){
        const spec=this.patch.operators[op],base=440*2**((this.key-69+this.patch.master.transpose)/12);
        const frequency=base*2**((spec.detuneCents+detuneSpread*unison.detuneCents)/1200)*spec.ratio+spec.offsetHz;
        // The oscillator clock runs from the song origin. Envelope age
        // still starts at the note, including when seeking into it.
        let cycles=phaseOffset+frequency*this.age;
        if(spec.freeRunningPhase){
          const hz=Math.max(0,(frequency-spec.offsetHz)*this.startRatio+spec.offsetHz);
          const increment=Math.fround(hz/this.sampleRate);
          cycles=phaseOffset+Math.fround(this.noteStartFrame*increment)+hz*this.age;
        }
        phases[op]=TAU*(cycles%1);
      }
      const decays=this.patch.operators.map(op=>op.harmonicDecay?new DecayingHarmonics(op,this.sampleRate,this.age):null);
      const slots=imageUnison?images.map(image=>image?.voices?.[i]??(i===0?{ratio:1,pan:0,phase:0,gain:1}:null)):null;
      return {phases,previous,decays,slots,images:images.map((image,index)=>
        image&&(!slots||slots[index])?new ImageSpectrumOscillator(image,this.sampleRate,slots?.[index]?.phase):null),
        current:new Float64Array(OP_COUNT),detune,pan:spread*unison.panSpread,outputGain:layerGain,
        filterState:this.patch.filters.map((filter,index)=>{
          if(!sameFilterState?.[index]||!old[i])return new Float64Array(44);
          const state=old[i].filterState[index];
          if(oldShapers[index]!==this.filterShaperTables[index]||
            oldPatch.filters[index].waveShaper?.preGain!==filter.waveShaper?.preGain)state.fill(0,42);
          return state;
        }),
        filterCurrent:new Float64Array(6),filterPrevious:old[i]?.filterPrevious||new Float64Array(6)};
    });
    const keyPosition=clamp((this.key+this.patch.master.transpose)/120,0,1);
    this.filterCoefficients=this.patch.filters.map((filter,index)=>{
      const maps=filter.cutoffMaps;
      const offset=maps?cutoffMapAt(maps.key,keyPosition)+cutoffMapAt(maps.velocity,velocityPosition):0;
      this.cutoffOffsets[index]=offset;
      return filter.enabled&&filter.mango?
        createMangoCoefficients(filter.mango,filter.stages,this.sampleRate,filter.cutoffNormalized+offset):
        patchFilterCoefficients(filter,this.key,this.sampleRate,offset);
    });
    this.filterTail=patchFilterTail(this.patch,this.graph);
    this.tailSeconds=patchTail(this.patch,this.graph,this.filterTail);
  }
  release(atTime=this.age,releaseSeconds=null){
    if(atTime<=this.gateTime){this.gateTime=Math.max(0,atTime);this.forcedRelease=releaseSeconds===null?null:finite(releaseSeconds,.015,.001,30);}
  }
  /** Transport stop is a short de-click even if a long patch release already began. */
  stop(atTime=this.age,seconds=.015){this.fadeStart=Math.min(this.fadeStart,Math.max(0,atTime));this.fadeDuration=finite(seconds,.015,.001,.1);}
  next(detuneCents=0){
    const result=this.result;result[0]=result[1]=0;
    if(this.finished)return result;
    const tail=this.forcedRelease??this.tailSeconds;
    if(this.age>=this.gateTime+tail||this.age>=this.imageEnd+this.filterTail||this.age>=this.fadeStart+this.fadeDuration){this.finished=true;return result;}
    const patch=this.patch,monoFilters=patch.routingMode==='sytrus';
    const base=440*2**((this.key-69+patch.master.transpose)/12+finite(detuneCents,0,-10800,10800)/1200);
    for(const i of this.graph.order){
      const op=patch.operators[i];
      const offset=this.envelopeOffsets[i];
      this.envelopes[i]=sytrusEnvelopeAt(op.envelope,this.age+offset,this.gateTime+offset,this.forcedRelease)*op.level*(1-op.velocitySensitivity+op.velocitySensitivity*this.velocity);
      this.pitchEnvelopes[i]=op.pitchEnvelope?.enabled?sytrusEnvelopeAt(op.pitchEnvelope,this.age,this.gateTime,this.forcedRelease):0;
      this.panEnvelopes[i]=op.panEnvelope?.enabled?sytrusEnvelopeAt(op.panEnvelope,this.age,this.gateTime,this.forcedRelease):0;
    }
    for(const index of this.graph.filterOrder){
      const f=patch.filters[index];
      if(!f.levelEnvelope?.enabled)this.filterLevels[index]=f.level;
      else if(patch.master.filterFrames44100&&f.levelEnvelopeBeforeFilter){
        // Interpolate the input gain between adjacent control ticks. Keep
        // this clock local to the voice, independent of host render chunks.
        if(this.filterFrame===0){
          const target=f.level*sytrusEnvelopeAt(f.levelEnvelope,this.age,this.gateTime,this.forcedRelease);
          if(!this.frame)this.filterLevels[index]=target;
          this.filterLevelSteps[index]=(target-this.filterLevels[index])/this.filterFrames;
        }
        this.filterLevels[index]+=this.filterLevelSteps[index];
      }else this.filterLevels[index]=f.level*sytrusEnvelopeAt(f.levelEnvelope,this.age,this.gateTime,this.forcedRelease);
      if(this.filterFrame===0&&f.cutoffEnvelope?.enabled){
        const value=this.cutoffOffsets[index]+sytrusEnvelopeAt(f.cutoffEnvelope,this.age,this.gateTime,this.forcedRelease)*f.cutoffEnvelopeAmount;
        if(f.enabled&&f.mango)updateMangoCoefficients(this.filterCoefficients[index],f.cutoffNormalized+value);
        else patchFilterCoefficients(f,this.key,this.sampleRate,value,this.filterCoefficients[index]);
      }
    }
    for(const layer of this.layers){
      const current=layer.current,previous=layer.previous;
      current.fill(0);
      for(const i of this.graph.order){
        const voice=layer.slots?.[i];
        if(layer.slots&&!voice)continue;
        const op=patch.operators[i];let modulation=0,ring=1;
        for(const edge of this.graph.incoming[i]){
          const source=edge.delayed?previous[edge.src]:current[edge.src];
          modulation+=edge.fm*source;
          if(edge.rm)ring*=(1-Math.abs(edge.rm))+edge.rm*source;
        }
        const hz=clamp(base*(voice?.ratio??layer.detune)*2**((op.detuneCents+this.pitchEnvelopes[i])/1200)*op.ratio+op.offsetHz,-this.sampleRate*.49,this.sampleRate*.49);
        const image=layer.images[i],decay=layer.decays[i],phase=layer.phases[i]+TAU*op.phase+modulation;
        const sample=op.waveform==='noise'?whiteNoise(this.noiseFrame+this.frame,this.noiseSeed^Math.imul(i+1,0xc2b2ae35)):
          image?image.next(this.age,hz,TAU*op.phase+modulation):
          decay?decay.next(phase,hz):wave(op,this.tables[i],phase,hz,this.sampleRate);
        current[i]=clamp(sample*ring*this.envelopes[i]*(voice?.gain??1),-32,32);
        layer.phases[i]=(layer.phases[i]+TAU*hz/this.sampleRate)%TAU;
        if(patch.outputs[i]){
          const pan=clamp(op.pan+this.panEnvelopes[i]+(voice?.pan??layer.pan)+patch.master.pan,-1,1),angle=(pan+1)*Math.PI/4;
          const level=current[i]*patch.outputs[i]*layer.outputGain;result[0]+=level*Math.cos(angle);result[1]+=level*Math.sin(angle);
        }
      }
      const filterCurrent=layer.filterCurrent;filterCurrent.fill(0);
      for(const index of this.graph.filterOrder){
        const f=patch.filters[index];let left=0,right=0;
        for(const i of this.graph.order)if(f.inputs[i]){
          const level=current[i]*f.inputs[i];
          if(monoFilters)left+=level;
          else{
            const op=patch.operators[i],pan=clamp(op.pan+this.panEnvelopes[i]+(layer.slots?.[i]?.pan??layer.pan)+patch.master.pan,-1,1),angle=(pan+1)*Math.PI/4;
            left+=level*Math.cos(angle);right+=level*Math.sin(angle);
          }
        }
        for(const edge of this.graph.filterIncoming[index]){
          const source=edge.delayed?layer.filterPrevious:filterCurrent;left+=source[edge.src*2]*edge.gain;right+=source[edge.src*2+1]*edge.gain;
        }
        const state=layer.filterState[index],coef=this.filterCoefficients[index],shaperTable=this.filterShaperTables[index];
        let level=this.filterLevels[index];
        if(f.levelEnvelopeBeforeFilter){left*=level;right*=level;level=1;}
        left=filterChannel(left,state,coef,f,0,shaperTable)*level;
        if(monoFilters){
          // This bus sends its unpanned signal to the next filter.
          filterCurrent[index*2]=left;
          const angle=(clamp(f.pan+layer.pan+patch.master.pan,-1,1)+1)*Math.PI/4;
          const output=left*f.output*layer.outputGain;
          result[0]+=output*Math.cos(angle);result[1]+=output*Math.sin(angle);
        }else{
          right=filterChannel(right,state,coef,f,1,shaperTable)*level;
          const angle=(f.pan+1)*Math.PI/4;
          left*=Math.cos(angle)*Math.SQRT2;right*=Math.sin(angle)*Math.SQRT2;
          filterCurrent[index*2]=left;filterCurrent[index*2+1]=right;
          const gain=f.output*layer.outputGain;
          result[0]+=left*gain;result[1]+=right*gain;
        }
      }
      layer.filterPrevious.set(filterCurrent);
      previous.set(current);
    }
    const fade=this.age>=this.fadeStart?Math.max(0,1-(this.age-this.fadeStart)/this.fadeDuration):1;
    const gain=this.outputGain*fade;
    result[0]=clamp(result[0]*gain,-32,32);result[1]=clamp(result[1]*gain,-32,32);
    if(++this.filterFrame===this.filterFrames)this.filterFrame=0;
    this.age+=1/this.sampleRate;this.frame++;return result;
  }
  /** Pitch/gain arrays can be scalar k-rate or per-sample a-rate AudioParams. */
  process(left,right,parameters={},offset=0,length=left.length-offset){
    const count=Math.min(length,left.length-offset,right.length-offset);
    const pitches=list(parameters.pitch),gains=list(parameters.gain);
    for(let i=0;i<count;i++){
      const sample=this.next(pitches.length>1?pitches[i]:(pitches[0]||0)),gain=finite(gains.length>1?gains[i]:gains[0],1,0,4);
      left[offset+i]=sample[0]*gain;right[offset+i]=sample[1]*gain;
    }
    return !this.finished;
  }
}

/** Bounded offline renderer for tests/reference measurements. Never plays audio. */
export function renderSytrus(patch,options={}){
  const kernel=new SytrusKernel(patch,options),seconds=finite(options.duration,(options.gateDuration??.25)+kernel.tailSeconds+.01,.001,60);
  const frames=Math.ceil(seconds*kernel.sampleRate),left=new Float32Array(frames),right=new Float32Array(frames);
  kernel.process(left,right,{pitch:[finite(options.detuneCents,0,-10800,10800)]});
  let peak=0,energy=0;for(let i=0;i<frames;i++){peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));energy+=left[i]**2+right[i]**2;}
  return {left,right,sampleRate:kernel.sampleRate,peak,rms:Math.sqrt(energy/(frames*2)),tailSeconds:kernel.tailSeconds};
}
