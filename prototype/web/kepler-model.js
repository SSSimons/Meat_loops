/* Independent reconstruction of the supported Kepler-1 patch. */
import {expressionAt} from './articulation.js';

const TAU=2*Math.PI,normalized=new WeakSet(),playback=new WeakMap();
const ranges={transpose:[-12,12],pulseWidth:[.02,.98],pwmDepth:[0,.432],lfoHz:[.12,22],lfoDelay:[0,6.8],
  sub:[0,1.12],subPhase:[0,.25],noise:[0,1],
  highpassHz:[20,2700],cutoffHz:[5,30000],resonance:[0,1],keyTrack:[0,1],
  filterOctaves:[-9,9],gain:[0,1.5],velocityAmount:[0,1],chorusMode:[0,3]};
const envelopeRanges={attack:[.003,3.05],decay:[.0015,10.125],sustain:[0,1],release:[.001,10.968]};

function controls(value,ranges){
  return Object.fromEntries(Object.entries(ranges).map(([key,[min,max]])=>{
    const x=value?.[key];
    if(!Number.isFinite(x)||x<min||x>max)throw new Error('Некорректный профиль Kepler.');
    return [key,x];
  }));
}

export function normalizeKeplerArpeggiator(value){
  if(value==null)return null;
  const {sync,interval,mode,octaves,quantize}=value;
  const [minimum,maximum]=sync?[1/16,1]:[.02,.82];
  if(typeof sync!=='boolean'||typeof quantize!=='boolean'||quantize&&!sync||
    !Number.isFinite(interval)||interval<minimum||interval>maximum||
    !['up','down','up-down'].includes(mode)||![1,2,4].includes(octaves))throw new Error('Некорректный арпеджиатор Kepler.');
  return {sync,interval,mode,octaves,quantize};
}

export function normalizeKeplerPatch(value){
  if(normalized.has(value))return value;
  const {sourceVersion,rawControls,saw,pulse,gateVca}=value??{};
  if(value?.schema!=='vital-kepler-patch-v1'||![2,3,4].includes(sourceVersion)
    ||!Array.isArray(rawControls)||![34,36].includes(rawControls.length)
    ||rawControls.some(x=>!Number.isFinite(x)||x<0||x>1)
    ||[saw,pulse,gateVca].some(x=>typeof x!=='boolean')||![0,1,2,3].includes(value.chorusMode)
    ||![-12,0,12].includes(value.transpose))throw new Error('Некорректный профиль Kepler.');
  const arpeggiator=normalizeKeplerArpeggiator(value.arpeggiator);
  const patch=Object.freeze({schema:value.schema,sourceVersion,rawControls:Object.freeze(rawControls.slice()),
    saw,pulse,gateVca,...controls(value,ranges),envelope:Object.freeze(controls(value.envelope,envelopeRanges)),
    ...(arpeggiator?{arpeggiator:Object.freeze(arpeggiator)}:{})});
  normalized.add(patch);
  return patch;
}

function arpOrder(held,{mode,octaves}){
  const notes=[...held.values()].map(events=>events.values().next().value).sort((a,b)=>a.key-b.key),order=[];
  for(let octave=0;octave<octaves;octave++)for(const event of notes)order.push({event,shift:octave*12});
  if(mode==='down')order.reverse();
  if(mode==='up-down')order.push(...order.slice(1,-1).reverse());
  return order;
}

export function keplerArpeggioEvents(events,arp,ppq,clock,maxEvents){
  const interval=arp.sync?arp.interval*ppq:arp.interval;
  const position=tick=>arp.sync?tick:clock.secondsAt(tick);
  const tickAt=time=>arp.sync?time:clock.tickAt(time);
  const edges=events.flatMap(event=>[{at:position(event.tick),event,on:true},
    {at:position(event.tick+event.duration),event,on:false}]);
  edges.sort((a,b)=>a.at-b.at||Number(a.on)-Number(b.on));
  const result=[],held=new Map(),epsilon=1e-8;
  let anchor=0,step=0,order=[];
  for(let i=0;i<edges.length;){
    const boundary=edges[i].at;
    while(order.length&&anchor+step*interval<boundary-epsilon){
      if(result.length>=maxEvents)throw new Error('Слишком много нот арпеджиатора Kepler.');
      const {event,shift}=order[step%order.length];
      const tick=tickAt(anchor+step*interval),end=tickAt(anchor+(step+1)*interval);
      const expressionTick=(event.expressionOrigin??event.tick)+tick-event.tick+(event.offsetTicks||0);
      const expression=event.expression?.length?expressionAt(event.expression,expressionTick):null;
      const finePitch=expression?120+Math.round((expression.pitch-event.key)*10):event.finePitch;
      result.push({...event,key:Math.min(127,event.key+shift),velocity:expression?.velocity??event.velocity,
        pan:expression?.pan??event.pan,finePitch,tick,duration:end-tick,offsetTicks:0,expressionOrigin:tick,expression:undefined});
      step++;
    }
    while(i<edges.length&&edges[i].at===boundary&&!edges[i].on){
      const {event}=edges[i++],key=held.get(event.key);
      key?.delete(event);
      if(key?.size===0)held.delete(event.key);
    }
    if(!held.size){
      // Releasing the last key closes the current gate and resets the sequence.
      const last=result.at(-1),boundaryTick=tickAt(boundary);
      if(last&&last.tick+last.duration>boundaryTick)last.duration=boundaryTick-last.tick;
      anchor=arp.quantize?Math.ceil((boundary-epsilon)/interval)*interval:boundary;
      step=0;
    }
    while(i<edges.length&&edges[i].at===boundary){
      const {event}=edges[i++];
      if(!held.has(event.key))held.set(event.key,new Set());
      held.get(event.key).add(event);
    }
    order=arpOrder(held,arp);
  }
  return result;
}

function pulseSpectrum(width){
  const harmonics=[],harmonicPhases=[];
  for(let n=1;n<=128;n++){
    const angle=TAU*n*width,sin=2*(1-Math.cos(angle))/(Math.PI*n),cos=2*Math.sin(angle)/(Math.PI*n);
    harmonics.push(Math.hypot(sin,cos));harmonicPhases.push(Math.atan2(cos,sin)/TAU);
  }
  return {waveform:'harmonics',harmonics,harmonicPhases};
}

function articulation({attack,decay,sustain,release}){
  const tension=Math.log(.1)/5;
  const points=[{time:0,value:0},{time:attack,value:1,tension:Math.log(1-1/1.7)/5}];
  for(const step of [1,2,3])points.push({time:attack+decay*step,
    value:step===3?sustain:sustain+(1-sustain)*.1**step,tension});
  for(const step of [1,2,3])points.push({time:attack+3*decay+Math.min(30,3*release)*step/3,
    value:step===3?0:sustain*.1**step,tension});
  return {points,sustainIndex:4,scaleRelease:true};
}

export function keplerPlaybackPatch(input){
  const patch=normalizeKeplerPatch(input);
  if(playback.has(patch))return playback.get(patch);
  const envelope=articulation(patch.envelope),gate={attack:.002,decay:0,sustain:1,release:.008};
  const operators=[],inputs=[],fm=[];
  const saw={waveform:'saw',oscillatorShape:'descendingSaw'};
  if(patch.pulse&&patch.pwmDepth>0){
    // The difference of two phase-shifted saws gives a band-limited pulse.
    operators.push({waveform:'triangle',ratio:0,offsetHz:patch.lfoHz,
      envelope:{attack:patch.lfoDelay,decay:0,sustain:1,release:Math.min(30,patch.envelope.release*3)}},
    {...saw,level:patch.saw?1:.5},{...saw,phase:-patch.pulseWidth,level:-.5});
    inputs.push(0,1,1);fm.push([0,0,TAU*patch.pwmDepth]);
  }else{
    if(patch.saw)operators.push({...saw,level:.5});
    if(patch.pulse)operators.push({...pulseSpectrum(patch.pulseWidth),level:.5});
  }
  if(patch.sub)operators.push({waveform:'square',ratio:.5,phase:patch.subPhase,level:patch.sub*.5});
  if(patch.noise)operators.push({waveform:'noise',level:patch.noise*.5});
  const cutoff=patch.cutoffHz*2**(patch.keyTrack*3);
  const output={operators:operators.map(op=>({envelope:patch.gateVca?gate:envelope,...op})),fm,outputs:[0,0,0,0,0,0],
    // Two independent RBJ sections approximate the original four-pole VCF.
    filters:[{type:'lowpass',stages:2,cutoff,keyTrack:patch.keyTrack,resonance:.707+patch.resonance**2*4,
      inputs:operators.map((_,i)=>inputs[i]??1),output:0,cutoffEnvelope:patch.filterOctaves?envelope:null,
      cutoffEnvelopeAmount:patch.filterOctaves},{type:'highpass',firstOrder:true,cutoff:patch.highpassHz,output:1}],
    filterRoutes:[[0,1,0]],routingMode:'sytrus',master:{gain:patch.gain,transpose:patch.transpose}};
  playback.set(patch,output);
  return output;
}
