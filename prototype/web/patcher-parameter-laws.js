// Saved plugin control carriers -> independent physical DSP controls.
// No host, DOM, devices, native plugin code or preset-name special cases.
import {DELAY2_FIELDS,DELAY2_RAW_RANGES,delay2ControlValue} from './classic-fx-controls.js';
const volume=raw=>raw===256?1:Math.expm1(Math.log(11)*raw/256)/10;
const postGain=raw=>raw===128?1:Math.expm1(Math.log(11)*raw/128)/10;
const signedGain=raw=>Math.sign(raw)*Math.expm1(Math.log(3)*Math.abs(raw/12800))/2;
const db=value=>Math.max(-120,20*Math.log10(Math.max(1e-6,value)));
const warp=(x,k)=>(k+1)*x/(k*x+1);
// Delphi Round uses nearest-even for the default floating point environment.
function rounded(value){const floor=Math.floor(value),fraction=value-floor;return fraction===.5?(floor%2===0?floor:floor+1):Math.round(value);}
const rawValue=(value,low,high)=>low+rounded((high-low)*value);
const validArray=(raw,length)=>Array.isArray(raw)&&raw.length===length&&raw.every(Number.isSafeInteger);
const flangusRanges=[[1,9],[0,1024],[0,1024],[0,128],[0,128],[-128,128],[-128,128],[-128,128]];
const flangusFields=['order','depth','speed','delay','spread','cross','dryGain','wetGain'];
const flangusGain=raw=>Math.abs(raw)===128?raw/128:Math.sign(raw)*Math.expm1(Math.log(11)*Math.abs(raw)/128)/10;
const validFlangus=raw=>validArray(raw,8)&&raw.every((v,i)=>v>=flangusRanges[i][0]&&v<=flangusRanges[i][1]);
const nameOf=effect=>effect?.sourcePlugin||effect?.name;

export function patcherParameterFields(effect,index){
  if(!supportsPatcherParameter(effect,index))return [];
  switch(nameOf(effect)){
    case 'Fruity PanOMatic':return ['gain'];
    case 'Fruity Balance':return ['gain'];
    case 'Fruity Delay 2':return [DELAY2_FIELDS[index]];
    case 'Fruity Stereo Enhancer':return ['matrix0','matrix1','matrix2','matrix3'];
    case 'Fruity Stereo Shaper':return [index===1?'matrix0':'matrix3','gain'];
    case 'Fruity Soft Clipper':return [index===0?'knee':'postGain'];
    case 'Fruity Parametric EQ 2':return [`band${index-7}.frequency`];
    case 'Fruity Limiter':return [index===0?'makeup':'ceiling'];
    case 'Fruity Flanger':return [{0:'delaySeconds',1:'depthSeconds',2:'rate0',4:'damping',6:'feedback'}[index]];
    case 'Fruity Chorus':return [{0:'delaySeconds',1:'depthSeconds',3:'rate0',4:'rate1',5:'rate2'}[index]];
    case 'Fruity Flangus':return [flangusFields[index]];
    default:return [];
  }
}

export function supportsPatcherParameter(effect,index){
  if(!effect||!Number.isInteger(index))return false;
  switch(nameOf(effect)){
    case 'Fruity PanOMatic':return effect.type==='patcherGain'&&index===1&&validArray(effect.raw,6)&&effect.raw[0]===128&&effect.raw[3]===0;
    case 'Fruity Balance':return effect.type==='patcherGain'&&index===1&&validArray(effect.raw,2)&&effect.raw[0]===0;
    case 'Fruity Delay 2':return effect.type==='delay2'&&index>=0&&index<8&&validArray(effect.raw,8)&&effect.raw.every((v,i)=>v>=DELAY2_RAW_RANGES[i][0]&&v<=DELAY2_RAW_RANGES[i][1]);
    case 'Fruity Stereo Enhancer':return effect.type==='stereoMatrix'&&index===2&&validArray(effect.raw,6)&&effect.raw[0]===0&&effect.raw[3]===0&&effect.raw[5]===0;
    case 'Fruity Stereo Shaper':return ['patcherGain','stereoMatrix'].includes(effect.type)&&[1,2].includes(index)&&validArray(effect.raw,8)&&effect.raw[0]===0&&effect.raw[3]===0&&effect.raw.slice(4).every((v,i)=>v===[0,0,0,1][i]);
    case 'Fruity Soft Clipper':return effect.type==='softClipper'&&[0,1].includes(index);
    case 'Fruity Parametric EQ 2':return effect.type==='parametricEQ'&&Number.isInteger(index)&&index>=7&&index<=13&&validArray(effect.raw?.activeParams,36)&&Array.isArray(effect.bands)&&effect.bands.length===7;
    case 'Fruity Limiter':return effect.type==='sidechainCompressor'&&[0,2].includes(index)&&validArray(effect.rawDynamics,19)&&effect.rawDynamics[0]===7;
    case 'Fruity Flanger':return effect.type==='patcherModulation'&&effect.algorithm==='flanger'&&[0,1,2,4,6].includes(index)&&validArray(effect.raw,12)&&effect.raw[5]===0;
    case 'Fruity Chorus':return effect.type==='patcherModulation'&&effect.algorithm==='chorus'&&[0,1,3,4,5].includes(index)&&validArray(effect.raw,12)&&effect.raw.slice(6,10).every(v=>v===0)&&effect.raw[11]>256;
    case 'Fruity Flangus':return effect.type==='flangus'&&index>=0&&index<8&&validFlangus(effect.raw);
    default:return false;
  }
}

export function applyPatcherParameter(effect,index,value){
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1||!supportsPatcherParameter(effect,index))return null;
  const result={...effect,staticOnly:false,controlEvaluation:true};
  const name=nameOf(effect);
  if(name==='Fruity Balance'){result.raw=[...effect.raw];result.raw[1]=rawValue(value,0,320);result.gain=volume(result.raw[1]);return result;}
  if(name==='Fruity Delay 2'){const [lo,hi]=DELAY2_RAW_RANGES[index],raw=rawValue(value,lo,hi);result.raw=[...effect.raw];result.raw[index]=raw;result[DELAY2_FIELDS[index]]=delay2ControlValue(DELAY2_FIELDS[index],(raw-lo)/(hi-lo));return result;}
  if(name==='Fruity Soft Clipper'){
    const raw=rawValue(value,index===0?1:0,index===0?127:160);
    if(index===0){result.thresholdRaw=raw;result.knee=raw/128;}
    else{result.postRaw=raw;result.postGain=postGain(raw);}
    return result;
  }
  if(name==='Fruity Parametric EQ 2'){
    const raw=rawValue(value,0,65536),band=index-7;
    result.raw={...effect.raw,activeParams:[...effect.raw.activeParams]};result.raw.activeParams[index]=raw;
    result.bands=effect.bands.map((b,i)=>i!==band?{...b}:{...b,frequency:20*1000**(raw/65536),raw:{...b.raw,frequency:raw}});
    return result;
  }
  if(name==='Fruity Limiter'){
    const raw=rawValue(value,0,2000);result.rawDynamics=[...effect.rawDynamics];result.rawDynamics[index+1]=raw;
    // Older saved Meat Loops graphs retain their authored macro response.
    const amplitude=effect.parameterConfidence?.amplitudes==='exponential-v6-v7'&&raw!==1000
      ?Math.expm1(Math.log(7)*raw/1000)/6:raw/1000;
    if(index===0)result.makeup=db(amplitude);else result.ceiling=Math.max(.000001,amplitude);
    return result;
  }
  result.raw=[...effect.raw];
  if(name==='Fruity Flangus'){
    const [low,high]=flangusRanges[index],raw=rawValue(value,low,high);
    result.raw[index]=raw;
    result[flangusFields[index]]=index===0?raw:index>=6?flangusGain(raw):raw/(index<=2?1024:128);
    return result;
  }
  if(name==='Fruity PanOMatic'){
    result.raw[1]=rawValue(value,0,320);result.gain=volume(result.raw[1]);return result;
  }
  if(name==='Fruity Stereo Enhancer'){
    result.raw[2]=rawValue(value,-96,96);const s=result.raw[2]/128,main=volume(result.raw[1])*(1-.5*s),cross=main*s;
    result.matrix=[main,cross,cross,main];return result;
  }
  if(name==='Fruity Stereo Shaper'){
    result.raw[index]=rawValue(value,-25600,25600);const left=signedGain(result.raw[1]),right=signedGain(result.raw[2]);
    if(result.raw[1]===result.raw[2]){result.type='patcherGain';result.gain=left;delete result.matrix;}
    else{result.type='stereoMatrix';result.matrix=[left,0,0,right];delete result.gain;}
    return result;
  }
  const chorus=name==='Fruity Chorus';
  const maximum=index===0?1024:index===6?100:5000;
  result.raw[index]=rawValue(value,0,maximum);const r=result.raw;
  if(chorus){
    result.delaySeconds=(.05+29.95*r[0]/1024)/1000;result.depthSeconds=.005*r[1]/5000;
    result.ratesHz=r.slice(3,6).map(v=>5*(v/5000)**2);
  }else{
    result.delaySeconds=.02*warp(r[0]/1024,-.8);result.depthSeconds=.02*warp(r[1]/5000,-.8);
    result.ratesHz=[5*warp(r[2]/5000,-.9)];result.damping=1-r[4]/5000;
    result.feedback=.98*r[6]/100*(r[7]>512?-1:1);
  }
  return result;
}
