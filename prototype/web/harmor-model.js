/* Independent additive spectrum preparation. No audio-device work happens here. */
const legacySchema='vital-harmor-patch-v1',schema='vital-harmor-patch-v2';
const partialCount=256,spectralBins=516,maxCurvePoints=2048;
const normalized=new WeakSet(),playback=new WeakMap();
const imagePlanes=new WeakMap();
const bounds={timbreMix:[0,1],phaseRandomness:[-1,1],partVolume:[0,2],
  cutoff:[0,1],keyTrack:[-2,2],resonance:[0,1]};
const blurBounds={mix:[0,1],amount:[0,1],lowerTension:[0,1],upperTension:[0,1]};
const harmonizerBounds={mix:[0,1],width:[0,1],strength:[0,1],
  shiftOffset:[-2,128],shiftStep:[-128,128],gapOffset:[-1,128],gapStep:[-128,128]};
const effectBounds={chorus:[[1,2],[0,1024],[0,1024],[0,128],[0,128],[0,128],[-1000,1000]],
  delay:[[2,2],[0,950],[1,768],[-512,512],[0,1000],[-128,128],[0,1000],[400,1050],[0,0]],
  reverb:[[0,1000],[400,1050],[-384,384],[1,100],[0,100],[0,764],[400,1050],[2,2],[0,1000]]};
const inRange=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
const invalid=()=>new Error('Некорректный профиль Harmor.');

function controls(input,ranges){
  return Object.fromEntries(Object.entries(ranges).map(([key,[min,max]])=>{
    if(!inRange(input?.[key],min,max))throw invalid();
    return [key,input[key]];
  }));
}

function normalizeCurve(input){
  if(!Array.isArray(input)||!input.length||input.length>maxCurvePoints)throw invalid();
  let last=0;
  return Object.freeze(Array.from(input,(point,index)=>{
    if(!inRange(point?.position,last,index===0?0:1)||!inRange(point?.amplitude,0,1)
      ||!inRange(point?.tension,-1,1))throw invalid();
    last=point.position;
    return Object.freeze({position:last,amplitude:point.amplitude,tension:point.tension});
  }));
}

function decodeImagePlane(encoded,count,min,max){
  if(typeof encoded!=='string'||encoded.length!==4*Math.ceil(count*4/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw invalid();
  const bytes=atob(encoded);
  if(bytes.length!==count*4)throw invalid();
  const raw=new Uint8Array(bytes.length);
  for(let i=0;i<raw.length;i++)raw[i]=bytes.charCodeAt(i);
  const floats=new DataView(raw.buffer);
  return Float64Array.from({length:count},(_,i)=>{
    const value=floats.getFloat32(i*4,true);
    if(!inRange(value,min,max))throw invalid();
    return value;
  });
}

function normalizeImage(input){
  const {frames,partials,gainPlane,pitchPlane,secondsPerFrame,gainScale,pitchScale}=input??{};
  if(!Number.isInteger(frames)||!inRange(frames,1,128)||![255,516].includes(partials)
    ||!inRange(secondsPerFrame,.0005,1)||!inRange(gainScale,0,1)||!inRange(pitchScale,-2,2))throw invalid();
  const count=frames*partials,gain=decodeImagePlane(gainPlane,count,0,255.001);
  const pitch=pitchPlane==null?null:decodeImagePlane(pitchPlane,count,-1.001,1.001);
  const image={frames,partials,gainPlane,pitchPlane:pitchPlane??null,secondsPerFrame,gainScale,pitchScale};
  if(input.loop!=null){
    const {mode,start,end,initial}=input.loop;
    if(mode!=='pingpong'||!inRange(start,0,frames-1)||!inRange(end,start,frames-1)||end>=frames-1||
      end-start<.001||!inRange(initial,start,end))throw invalid();
    image.loop=Object.freeze({mode,start,end,initial});
  }
  if(input.frequencyRatio!==undefined){
    if(!inRange(input.frequencyRatio,.5,2))throw invalid();
    image.frequencyRatio=input.frequencyRatio;
  }
  if(input.sourceReference!==undefined){
    if(typeof input.sourceReference!=='string'||!input.sourceReference.length||
      input.sourceReference.length>255||!inRange(input.sourceOffsetRaw,0,1000000))throw invalid();
    image.sourceReference=input.sourceReference;
    image.sourceOffsetRaw=input.sourceOffsetRaw;
  }
  if(input.interpolatePixels!==undefined){
    if(typeof input.interpolatePixels!=='boolean')throw invalid();
    image.interpolatePixels=input.interpolatePixels;
  }
  if(input.phaseCurve!=null)image.phaseCurve=normalizeCurve(input.phaseCurve);
  if(input.volumeEnvelope!=null)image.volumeEnvelope=normalizeVolumeEnvelope(input.volumeEnvelope);
  if(input.autoGain!=null){
    const {amount,mode}=input.autoGain;
    if(!inRange(amount,0,1)||!['absolute','relative'].includes(mode))throw invalid();
    image.autoGain=Object.freeze({amount,mode});
  }
  Object.freeze(image);
  imagePlanes.set(image,{gain,pitch});
  return image;
}

function normalizeVolumeEnvelope({points,sustainIndex,velocityAttackIndex,releaseShape}){
  if(!Array.isArray(points)||!Number.isInteger(sustainIndex)||points.length<3||points.length>8
    ||sustainIndex<0||sustainIndex>=points.length-1)throw invalid();
  let time=0;
  const curve=Object.freeze(Array.from(points,(point,index)=>{
    if(!inRange(point?.time,time,index?120:0)||!inRange(point?.value,0,1)||!inRange(point?.tension,-1,1))throw invalid();
    time=point.time;
    return Object.freeze({time,value:point.value,tension:point.tension});
  }));
  if(curve.at(-1).time<=curve[sustainIndex].time)throw invalid();
  if(velocityAttackIndex!==undefined&&(!Number.isInteger(velocityAttackIndex)||
    !inRange(velocityAttackIndex,0,sustainIndex)))throw invalid();
  if(releaseShape!==undefined&&(!['harmorExponential','harmorSymmetric'].includes(releaseShape)||
    sustainIndex!==curve.length-2||curve.at(-1).value!==0))throw invalid();
  return Object.freeze({points:curve,sustainIndex,...(velocityAttackIndex===undefined?{}:{velocityAttackIndex}),
    ...(releaseShape?{releaseShape}:{})});
}

function normalizePart(input,legacy=false){
  const part=controls(input,bounds);
  if(!Array.isArray(input.timbres)||input.timbres.length!==2)throw invalid();
  part.timbres=Object.freeze(Array.from(input.timbres,normalizeCurve));
  if(legacy)return Object.freeze(part);
  if(!inRange(input.pitchRatio,1/64,64)||typeof input.blurFirst!=='boolean')throw invalid();
  part.pitchRatio=input.pitchRatio;
  part.blurFirst=input.blurFirst;
  const blur=controls(input.harmonicBlur,blurBounds),harmony=controls(input.harmonizer,harmonizerBounds);
  const {harmonicBlur,harmonizer}=input;
  for(const name of ['shiftOffset','shiftStep','gapOffset','gapStep'])
    if(!Number.isInteger(harmony[name]))throw invalid();
  if(typeof harmonizer.power!=='boolean')throw invalid();
  part.harmonicBlur=Object.freeze({...blur,mask:normalizeCurve(harmonicBlur.mask)});
  part.harmonizer=Object.freeze({...harmony,power:harmonizer.power,
    levels:normalizeCurve(harmonizer.levels),mask:normalizeCurve(harmonizer.mask)});
  if(input.spectralPhaser!=null){
    const {type,position}=input.spectralPhaser;
    if(!['classic','eggs'].includes(type)||![0,1,2].includes(position)||input.image!=null)throw invalid();
    part.spectralPhaser=Object.freeze({type,position,...controls(input.spectralPhaser,
      {mix:[0,1],width:[0,1],offset:[-1,1],keyTrack:[-1,1]})});
  }
  if(input.pluck!=null){
    const {decaySeconds,shape}=input.pluck;
    if(!inRange(decaySeconds,.4,20001)||input.image!=null)throw invalid();
    part.pluck=Object.freeze({decaySeconds,shape:normalizeCurve(shape)});
  }
  if(input.image!=null)part.image=normalizeImage(input.image);
  if(input.unison!=null){
    const {voices,distribution,panRaw,pitchRaw,phaseRaw}=input.unison;
    if(!part.image?.sourceReference||!Number.isInteger(voices)||!inRange(voices,2,9)||distribution!==1||
      ![panRaw,pitchRaw,phaseRaw].every(Number.isInteger)||!inRange(panRaw,0,256)||!inRange(pitchRaw,0,256)||!inRange(phaseRaw,0,1000))throw invalid();
    part.unison=Object.freeze({voices,distribution,panRaw,pitchRaw,phaseRaw});
  }
  if(input.volumeEnvelope!=null)part.volumeEnvelope=normalizeVolumeEnvelope(input.volumeEnvelope);
  return Object.freeze(part);
}

export function normalizeHarmorPatch(input){
  if(normalized.has(input))return input;
  let patch;
  if(input?.schema===legacySchema)patch={schema:legacySchema,...normalizePart(input,true)};
  else{
    if(input?.schema!==schema||!Array.isArray(input.parts)||!input.parts.length||input.parts.length>2)throw invalid();
    patch={schema,parts:Object.freeze(Array.from(input.parts,part=>normalizePart(part)))};
    if(input.partMix!==undefined){
      if(!inRange(input.partMix,0,1)||patch.parts.length!==2||!patch.parts.every(part=>part.unison))throw invalid();
      patch.partMix=input.partMix;
    }
    if(input.effects!==undefined){
      if(!Array.isArray(input.effects)||input.effects.length>3||!patch.parts.some(part=>part.image?.sourceReference))throw invalid();
      const seen=new Set();
      patch.effects=Object.freeze(Array.from(input.effects,effect=>{
        const {type,raw}=effect??{},ranges=Object.hasOwn(effectBounds,type)?effectBounds[type]:null;
        if(!ranges||seen.has(type)||!Array.isArray(raw)||raw.length!==ranges.length||
          !ranges.every(([min,max],i)=>Number.isInteger(raw[i])&&inRange(raw[i],min,max)))throw invalid();
        seen.add(type);return Object.freeze({type,raw:Object.freeze([...raw])});
      }));
    }
  }
  Object.freeze(patch);normalized.add(patch);
  return patch;
}

const c0=440*2**(-57/12);
const fxFrequency=raw=>c0*2**(raw/100);
export function harmorEffects(input,bpm=120){
  if(input?.effects===undefined)return [];
  const patch=normalizeHarmorPatch(input);
  return (patch.effects??[]).flatMap(({type,raw})=>{
    if(type==='chorus'){
      const [order,delay,rate,depth,phase,spread,mix]=raw;
      return mix?[{name:'Harmor Chorus',type:'harmorChorus',wet:1,enabled:true,
        chorusOrder:order,chorusDelay:delay/1024,chorusRate:rate/1024,chorusDepth:depth/128,
        chorusPhase:phase/128,chorusSpread:spread/128,chorusMix:mix/1000}]:[];
    }
    if(type==='delay'){
      const [delayMode,feedback,time,offset,inputGain,inputPan,low,high]=raw;
      return inputGain?[{name:'Harmor Delay',type:'delay2',wet:1,enabled:true,delayMode,feedback:feedback/1000,dryGain:1,
        bpm,delayBeats:time/192,stereoOffset:Math.sign(offset)*Math.expm1(Math.LN2*Math.abs(offset)/64)/510,
        inputGain:(inputGain/1000)**3,inputPan:inputPan/128,cutoff:1,
        inputLowCutHz:low?fxFrequency(low):0,inputHighCutHz:high<1050?fxFrequency(high):0}]:[];
    }
    const [low,high,pre,size,diffusion,decay,damping,,wet]=raw;
    return wet?[{name:'Harmor Reverb',type:'reeverb2',wet:1,enabled:true,
      lowCut:low?fxFrequency(low):0,highCut:high<1050?fxFrequency(high):0,damping:damping<1050?fxFrequency(damping):0,
      decay:.1*2**(decay/100),predelay:pre<0?Math.expm1(-pre*Math.LN2/64)/63:pre*.3125/bpm,
      predelayTempo:pre>0,predelayBeats:Math.max(0,pre)/192,size:size/100,diffusion:diffusion/100,
      dry:1,early:0,wetLevel:(wet/1000)**3*.5,stereo:0,bassMultiplier:1,bassCrossover:500,reverbTopology:'harmorRoom'}]:[];
  });
}

function curveAt(points,position){
  let left=0,right=points.length;
  while(left+1<right){
    const mid=(left+right)>>1;
    if(points[mid].position<=position)left=mid;
    else right=mid;
  }
  const a=points[left],b=points[right];
  if(!b)return a.amplitude;
  const x=(position-a.position)/(b.position-a.position),bend=b.tension*5;
  const t=Math.abs(bend)<1e-6?x:Math.expm1(bend*x)/Math.expm1(bend);
  return a.amplitude+(b.amplitude-a.amplitude)*t;
}

function spectralMask(points,harmonic){
  return curveAt(points,Math.min(1,Math.log2(harmonic+1)/9))**2;
}

function blurSpectrum(source,{mix,amount,lowerTension,upperTension,mask}){
  if(!mix||!amount)return source;
  const span=1+15.9375*(17**amount-1);
  const radius=Math.min(128,Math.ceil(span)>>1);
  if(!radius)return source;
  const taper=1/(span*.5+1),weights=new Float64Array(radius*2+1);
  let total=0;
  for(let d=-radius;d<=radius;d++){
    const tension=(d<0?lowerTension:upperTension)*Math.log(1000001);
    const triangle=1-Math.abs(d)*taper;
    const weight=tension===0?triangle:Math.expm1(tension*triangle)/Math.expm1(tension);
    weights[d+radius]=weight;total+=weight;
  }
  return source.map((dry,index)=>{
    let blurred=0;
    for(let d=-radius;d<=radius;d++)
      blurred+=(source[Math.max(0,index-d)]??0)*weights[d+radius];
    return dry+(blurred/total-dry)*mix**2*spectralMask(mask,index+1);
  });
}

function harmonizeSpectrum(source,{mix,width,strength,shiftOffset,shiftStep,gapOffset,gapStep,power,levels,mask}){
  if(!mix||!width)return source;
  const output=source.slice(),step=1/(1+8*width),emphasis=1.3310003559094952*2**(strength*4);
  const shiftMultiplier=shiftStep<0?1-shiftStep:1, gapMultiplier=gapStep<0?1-gapStep:1;
  let shift=2,gap=2,normalization=1;
  for(let i=0;i<8;i++){
    const falloff=1-(i+1)*step;
    if(falloff<=0)break;
    const shape=curveAt(levels,i/8);
    const gain=Math.min(1,falloff**(power?2:3)*emphasis)*mix**2*(3**(2*shape)-1)*.5;
    normalization+=gain;
    const destination=shift+shiftOffset,stride=gap+gapOffset;
    for(let src=0,dst=destination;dst<output.length;src++,dst+=stride)output[dst]+=source[src]*gain;
    shift=shift*shiftMultiplier+Math.max(0,shiftStep);
    gap=gap*gapMultiplier+Math.max(0,gapStep);
  }
  const divisor=power?Math.sqrt(normalization):normalization;
  return output.map((wet,index)=>source[index]+(wet/divisor-source[index])*spectralMask(mask,index+1));
}

function staticPhaser(source,{type,mix,width,offset,keyTrack},key){
  if(!mix)return source;
  const offsetCycles=offset+keyTrack*(Math.log2(440)+(key-69)/12);
  return source.map((amplitude,index)=>{
    const cycles=(index+1)*(2-width)-offsetCycles;
    const phase=Math.floor((cycles-Math.floor(cycles))*1024)/1024;
    const mask=type==='classic'?(1-Math.cos(2*Math.PI*phase))*Math.sqrt(2/3):Math.sin(Math.PI*phase)*Math.SQRT2;
    return amplitude*(1-mix+mix*mask);
  });
}

function applySpectralEffects(source,part,key=60){
  if(!part.harmonicBlur)return source;
  const {harmonicBlur,harmonizer,spectralPhaser}=part;
  if(!spectralPhaser)return part.blurFirst?harmonizeSpectrum(blurSpectrum(source,harmonicBlur),harmonizer):
    blurSpectrum(harmonizeSpectrum(source,harmonizer),harmonicBlur);
  const stages=part.blurFirst?[[blurSpectrum,harmonicBlur],[harmonizeSpectrum,harmonizer]]:
    [[harmonizeSpectrum,harmonizer],[blurSpectrum,harmonicBlur]];
  stages.splice(spectralPhaser.position,0,[staticPhaser,spectralPhaser]);
  return stages.reduce((spectrum,[apply,controls])=>apply(spectrum,controls,key),source);
}

const unisonDistribution=[.8904719501335708,1.0764262648008611,.9115770282588879,1.1025358324145536,
  1.0341261633919339,1.1668611435239207,.8539709649871904,1.2062726176115801,1];

function prepareUnison({voices,panRaw,pitchRaw,phaseRaw}){
  const panSpread=panRaw<=192?panRaw/192:1+(panRaw-192)*.046875;
  const depth=1.875*Math.expm1(Math.log(41)*pitchRaw/256);
  const gain=1-(3**(1-1/voices)-1)*.5;
  const detune=Array.from({length:voices},(_,i)=>{
    const flip=(i%2===1)!==(voices%2===1&&2*i>voices);
    return Math.abs(2*i/(voices-1)-1)*(flip?-1:1)*unisonDistribution[i];
  });
  const mean=detune.reduce((sum,value)=>sum+value,0)/voices;
  return detune.map((value,i)=>({ratio:2**((value-mean)*depth/1200),
    pan:Math.min(1,Math.max(-1,(2*i/(voices-1)-1)*panSpread)),phase:i/voices*phaseRaw/1000,gain}));
}

function prepareImage(part){
  const {image}=part,{frames,partials,secondsPerFrame,gainScale,pitchScale}=image;
  const {gain,pitch}=imagePlanes.get(image);
  // Harmor interpolates the saved pixels before applying the nonlinear gain
  // law. Subdivide ahead of time so the audio loop never computes exponentials.
  const gainSteps=image.interpolatePixels?Math.min(8,Math.floor(131072/(frames*partials))):1;
  const amplitudes=new Float32Array(frames*gainSteps*partials),ratios=new Float32Array(frames*partials);
  const autoGainMix=(image.autoGain?.amount??0)**2;
  const dryAmplitudes=autoGainMix&&image.autoGain.mode==='relative'?new Float32Array(amplitudes.length):null;
  const logScale=.016*1000*gainScale*Math.LN2/255;
  const scale=logScale>0?.192113518714905/Math.expm1(logScale*170):.192113518714905/170;
  const spectrum=new Float64Array(spectralBins);
  for(let frame=0;frame<frames;frame++)for(let i=0;i<partials;i++){
    const offset=frame*partials+i;
    ratios[offset]=Math.max(.001,i+1+(pitch?.[offset]??0)*pitchScale);
  }
  for(let step=0;step<frames*gainSteps;step++){
    const frame=Math.floor(step/gainSteps),fraction=(step%gainSteps)/gainSteps;
    const from=frame*partials,to=Math.min(frame+1,frames-1)*partials;
    for(let i=0;i<partials;i++){
      const pixel=gain[from+i]+(gain[to+i]-gain[from+i])*fraction;
      spectrum[i]=(logScale>0?Math.expm1(pixel*logScale):pixel)*scale;
    }
    if(dryAmplitudes)dryAmplitudes.set(spectrum.subarray(0,partials),step*partials);
    amplitudes.set(applySpectralEffects(spectrum,part).subarray(0,partials),step*partials);
  }
  const initialPhases=image.phaseCurve?
    Float32Array.from({length:partials},(_,i)=>curveAt(image.phaseCurve,i/(spectralBins-1))):null;
  const loopIntegral=image.loop?new Float64Array(ratios.length):null;
  let activePartials;
  if(loopIntegral){
    for(let offset=partials;offset<ratios.length;offset++){
      const prev=offset-partials;
      loopIntegral[offset]=loopIntegral[prev]+(ratios[prev]+ratios[offset])*.5;
    }
    const active=new Uint8Array(partials);
    for(let i=0;i<amplitudes.length;i++)if(amplitudes[i]||dryAmplitudes?.[i])active[i%partials]=1;
    activePartials=Uint16Array.from(Array.from(active.keys()).filter(index=>active[index]));
  }
  const envelope=image.volumeEnvelope;
  const velocityAttackSeconds=envelope?.points[envelope.velocityAttackIndex]?.time??0;
  return {frames,partials,secondsPerFrame,gainSteps,amplitudes,ratios,initialPhases,
    velocityAttackSeconds,autoGainMix,dryAmplitudes,...(image.loop?{loop:image.loop,loopIntegral,activePartials}:{}),
    ...(part.unison?{voices:prepareUnison(part.unison),unisonPhaseByPartial:part.unison.phaseRaw<1000}:{})};
}

function prepareVolumeEnvelope({points,sustainIndex,releaseShape}){
  const samplesPerSegment=16,curve=[{time:points[0].time,value:points[0].value**2}];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],bend=Math.abs(b.tension)*Math.log(1000001);
    for(let step=1;step<=samplesPerSegment;step++){
      const t=step/samplesPerSegment;
      const weight=!bend?t:b.tension>0?1-Math.expm1(bend*(1-t))/Math.expm1(bend):Math.expm1(bend*t)/Math.expm1(bend);
      const level=a.value+(b.value-a.value)*weight;
      curve.push({time:a.time+(b.time-a.time)*t,value:level*level});
    }
  }
  return {points:curve,sustainIndex:sustainIndex*samplesPerSegment,scaleRelease:true,
    ...(releaseShape?{harmorReleaseTension:points.at(-1).tension,
      ...(releaseShape==='harmorSymmetric'?{harmorReleaseSymmetric:true}:{})}:{})};
}

function prepareSpectrum(part,partIndex,key){
  const {timbres,timbreMix,phaseRandomness,harmonicBlur}=part;
  const harmonics=Float64Array.from({length:harmonicBlur?spectralBins:partialCount},(_,index)=>{
    const h=index+1,x=h/(spectralBins-1);
    const saw=(4*curveAt(timbres[0],x))**2,square=h%2?(4*curveAt(timbres[1],x))**2:0;
    return ((1-timbreMix)*saw+timbreMix*square)/h;
  });
  const spectrum=applySpectralEffects(harmonics,part,key);
  const harmonicPhases=Array.from({length:partialCount},(_,index)=>{
    const seed=Math.imul(index+1+partIndex*partialCount,0x9e3779b1);
    const phase=(Math.imul(seed^(seed>>>16),0x45d9f3b)>>>0)/0x100000000;
    return (phase-.5)*phaseRandomness;
  });
  const pluck=part.pluck;
  const harmonicDecay=pluck?Array.from({length:partialCount},(_,index)=>{
    const shape=curveAt(pluck.shape,Math.min(1,Math.log2(index+1)/9));
    return Math.LN10*2*2**(16*(1-shape))/pluck.decaySeconds;
  }):null;
  return {harmonics:Array.from(spectrum.subarray(0,partialCount)),harmonicPhases,
    ...(harmonicDecay?{harmonicDecay}:{})};
}

export function harmorPlaybackPatch(input,key=60){
  const patch=normalizeHarmorPatch(input);
  const parts=patch.parts??[patch];
  if(!playback.has(patch))playback.set(patch,new Map());
  const cache=playback.get(patch),position=parts.some(part=>part.spectralPhaser?.keyTrack)?key:60;
  if(cache.has(position))return cache.get(position);
  // The supported two-part IMG presets store a constant-power A/B balance.
  const balance=patch.partMix;
  const partGains=balance===undefined?[1,1]:[Math.cos(balance*Math.PI/2),Math.sin(balance*Math.PI/2)].map(gain=>gain*.5625);
  // The recovered image Unison path includes the saved part fader's gain law.
  const operators=parts.map((part,index)=>({...(part.image?{waveform:'sine'}:{waveform:'harmonics',...prepareSpectrum(part,index,position)}),
    ratio:(part.pitchRatio??1)*(part.image?.frequencyRatio??1),
    level:(part.unison?(3**part.partVolume-1)/2:part.partVolume)*partGains[index],
    envelope:part.volumeEnvelope||part.image?.volumeEnvelope?
      prepareVolumeEnvelope(part.volumeEnvelope??part.image.volumeEnvelope):{attack:.003,decay:0,sustain:1,release:.024}}));
  // The recovered Harmor Unison panner uses unity on both sides at center.
  // The shared operator panner uses sqrt(1/2), so compensate on each part's output.
  const filters=parts.map(({cutoff,keyTrack,resonance,unison},index)=>({enabled:true,type:'lowpass',
    cutoff:20*1000**cutoff,keyTrack,resonance:.707+resonance*3,inputs:index?[0,1]:[1],output:unison?Math.SQRT2:1}));
  const output={operators,outputs:[0,0],filters,master:{gain:balance===undefined?.35:1}};
  if(parts.some(part=>part.image))output.imageSpectra=parts.map(part=>part.image?prepareImage(part):null);
  if(cache.size>=24)cache.delete(cache.keys().next().value);
  cache.set(position,output);
  return output;
}
