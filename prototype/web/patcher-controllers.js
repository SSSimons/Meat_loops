// Independent normalized target curves; no DOM, device, native module or timer.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const clamp=v=>Math.max(0,Math.min(1,v));
const roundEven=value=>{const floor=Math.floor(value),fraction=value-floor;return fraction===.5?floor+(floor%2):Math.round(value);};
export function normalizePatcherController(raw){
  if(!raw||raw.type!=='xyz'||raw.version!==3||!Array.isArray(raw.inputs)||raw.inputs.length!==3||raw.inputs.some(v=>!finite(v)||v<0||v>1)||!Array.isArray(raw.axes)||raw.axes.length!==3)return null;
  let count=0;
  const curve=points=>{
    if(!Array.isArray(points)||points.length<2||points.length>1024)return null;
    count+=points.length;if(count>4096)return null;
    let previous=-1;const out=[];
    for(const p of points){
      if(!p||!finite(p.x)||p.x<previous||p.x<0||p.x>1||!finite(p.y)||p.y<0||p.y>1||!finite(p.tension)||Math.abs(p.tension)>1)return null;
      if(p.sourceFlags!==undefined&&(!Number.isInteger(p.sourceFlags)||p.sourceFlags<0||p.sourceFlags>0xffffffff||(p.sourceFlags&0xffffff)!==0))return null;
      out.push({...p});previous=p.x;
    }
    return out[0].x===0&&out.at(-1).x===1?out:null;
  };
  const axes=[];
  for(const axis of raw.axes){
    if(!axis||axis.sourceRaw||axis.sourceFlags)return null;
    const inputCurve=curve(axis.inputCurve),outputCurve=curve(axis.outputCurve);
    if(!inputCurve||!outputCurve)return null;
    axes.push({...axis,inputCurve,outputCurve});
  }
  return {...raw,inputs:[...raw.inputs],axes,targetCurveLaw:'observed-exponential-1000001',
    transientFidelity:'host-smoothing-not-native-slew',nativeTableInterpolation:false};
}

// The destination point owns its segment tension. Native preparation maps
// tension to sign(t)*(1000001**abs(t)-1); evaluate that bounded exponential law.
export function patcherCurveAt(points,input){
  const x=clamp(input);let previous=points[0];
  if(x<previous.x)return previous.y;
  for(let i=1;i<points.length;i++){
    const next=points[i];
    if(x<next.x){
      const width=next.x-previous.x;if(width<=0)return next.y;
      let u=(x-previous.x)/width;
      if(next.tension){const k=Math.log(1000001)*Math.abs(next.tension),denominator=Math.expm1(k);
        u=next.tension<0?Math.expm1(k*u)/denominator:1-Math.expm1(k*(1-u))/denominator;
      }
      return clamp(previous.y+(next.y-previous.y)*u);
    }
    previous=next;
  }
  return previous.y;
}

export function compilePatcherController(raw){
  const controller=normalizePatcherController(raw);
  if(!controller)return null;
  return (inputs=controller.inputs)=>{
    if(!Array.isArray(inputs)||inputs.length!==3||inputs.some(v=>!finite(v)))return null;
    return controller.axes.map((axis,index)=>{
      // Observed native parameter dispatcher quantizes XYZ input to uint16 range.
      const input=roundEven(clamp(inputs[index])*65536)/65536;
      const target=Math.fround(patcherCurveAt(axis.inputCurve,input));
      return Math.fround(patcherCurveAt(axis.outputCurve,target));
    });
  };
}

export function evaluatePatcherController(raw,inputs=raw?.inputs){
  return compilePatcherController(raw)?.(inputs)??null;
}
