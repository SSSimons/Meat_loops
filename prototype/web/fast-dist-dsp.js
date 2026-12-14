// Independent stateless distortion; no native code, host or device dependencies.
export const FAST_DIST_RANGES=Object.freeze({preRaw:[64,192,128],thresholdRaw:[1,10,10],mode:[0,1,0],mixRaw:[0,128,128],postRaw:[0,128,128]});
export const FAST_DIST_FIELDS=Object.freeze(Object.keys(FAST_DIST_RANGES));
export function normalizeFastDist(effect={}){
  const p={...effect,type:'fastDist',approximate:true,implementationStatus:'partial'};
  for(const [name,[lo,hi,fallback]] of Object.entries(FAST_DIST_RANGES)){
    const x=effect[name];p[name]=typeof x==='number'&&Number.isFinite(x)?Math.max(lo,Math.min(hi,x)):fallback;
  }
  p.mode=Math.round(p.mode);return p;
}
export function fastDistGain(raw){return raw===128?1:Math.expm1(Math.log(11)*raw/128)/10;}
export class FastDistKernel{
  constructor(effect={}){this.output=new Float64Array(2);this.setParams(effect);}
  setParams(effect){
    this.p=normalizeFastDist(effect);this.configure();
  }
  configure(){
    const p=this.p;this.post=fastDistGain(p.postRaw);this.mix=fastDistGain(p.mixRaw);this.pre=fastDistGain(p.preRaw);
    this.updateRouting();
    // Threshold controls the clipping strength. These A/B laws are independent
    // approximations; importing raw controls does not establish native DSP parity.
    this.threshold=1/p.thresholdRaw;
  }
  updateRouting(){this.wet=this.mix*this.post;this.dry=(this.post-this.wet)*this.pre*this.post;}
  setControl(name,value){
    if(!Object.hasOwn(FAST_DIST_RANGES,name)||!Number.isFinite(value))return false;
    const [lo,hi]=FAST_DIST_RANGES[name];let v=Math.max(lo,Math.min(hi,value));if(name==='mode')v=Math.round(v);
    if(this.p[name]!==v){
      this.p[name]=v;
      if(name==='thresholdRaw')this.threshold=1/v;
      else if(name!=='mode'){
        if(name==='preRaw')this.pre=fastDistGain(v);
        else if(name==='mixRaw')this.mix=fastDistGain(v);
        else this.post=fastDistGain(v);
        this.updateRouting();
      }
    }return true;
  }
  process(left,right=left){
    const t=this.threshold,out=this.output;
    for(let ch=0;ch<2;ch++){
      const raw=ch?right:left,x=Number.isFinite(raw)?Math.max(-64,Math.min(64,raw)):0,v=x*this.pre;
      const shaped=this.p.mode===0?Math.max(-t,Math.min(t,v)):v/(1+Math.abs(v)/t);
      out[ch]=x*this.dry+shaped*this.wet;
    }
    return out;
  }
  reset(){this.output.fill(0);}
}
