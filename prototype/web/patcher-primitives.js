// Independent static utility gains; no plugin code or host/device access.
// A native host can apply the same scalar to its PCM buffers.
export function normalizePatcherPrimitive(effect){
  if(effect?.type==='stereoMatrix'){
    if(!Array.isArray(effect.matrix)||effect.matrix.length!==4||effect.matrix.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>24))return null;
    return {...effect,matrix:[...effect.matrix],staticOnly:true,controlEvaluation:false};
  }
  if(effect?.type!=='patcherGain'||typeof effect.gain!=='number'||!Number.isFinite(effect.gain)||Math.abs(effect.gain)>12)return null;
  return {...effect,gain:effect.gain,staticOnly:true,controlEvaluation:false};
}

export function patcherGainSample(value,gain){
  return Number.isFinite(value)&&Number.isFinite(gain)?value*gain:0;
}

// Matrix order is [left<-left,left<-right,right<-left,right<-right].
export function patcherMatrixSample(left,right,matrix,out=new Float64Array(2)){
  left=Number.isFinite(left)?left:0;right=Number.isFinite(right)?right:0;
  out[0]=left*matrix[0]+right*matrix[1];out[1]=left*matrix[2]+right*matrix[3];return out;
}

// Stateless browser adapter: no AudioContext construction or device access.
export function createPatcherPrimitive(context,effect,{dynamic=false,dynamicParameters=null}={}){
  const normalized=normalizePatcherPrimitive(effect);
  if(!normalized)throw new Error('Unsupported Patcher utility state');
  if(normalized.type==='stereoMatrix'){
    const input=context.createGain();input.gain.value=1;
    input.channelCount=2;input.channelCountMode='explicit';input.channelInterpretation='speakers';
    const splitter=context.createChannelSplitter(2),merger=context.createChannelMerger(2),nodes=[input,splitter,merger],patcherParameters=[];
    splitter.channelInterpretation='discrete';merger.channelInterpretation='discrete';input.connect(splitter);
    for(let output=0;output<2;output++)for(let input=0;input<2;input++){
      const index=output*2+input,coefficient=normalized.matrix[index];
      // Keep zero routes that a macro can open; omit proven immutable zeros.
      if(coefficient===0&&(!dynamic||dynamicParameters&&!dynamicParameters.has(`matrix${index}`)))continue;
      const gain=context.createGain();gain.gain.value=coefficient;nodes.push(gain);
      patcherParameters.push({name:`matrix${index}`,param:gain.gain,read:e=>e.type==='patcherGain'?(index===0||index===3?e.gain:0):e.matrix[index]});
      splitter.connect(gain,input,0);gain.connect(merger,0,output);
    }
    return {input,output:merger,nodes,patcherParameters,latencySamples:0,resetState(){},disconnect(){for(const node of nodes)node.disconnect();}};
  }
  const node=context.createGain();node.gain.value=normalized.gain;
  return {input:node,output:node,nodes:[node],patcherParameters:[{name:'gain',param:node.gain,read:e=>e.gain}],latencySamples:0,
    resetState(){},disconnect(){node.disconnect();}};
}
