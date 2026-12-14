/* Numeric FLEX envelope controls, independently expressed from static evidence.
 * Legacy engine 180416f10: relative changes occur in normalized program space.
 * 180390750 / 180390c00 / 180390ba0 / 180390b50: physical units below.
 * These laws do not reproduce envelope curvature, filters or oscillator DSP. */
const phases=Object.freeze(['attack','hold','decay','sustain','release']);
const unit=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.min(1,value)):fallback;

export function flexRelativeEnvelopePosition(base,control=.5){
  const b=unit(base,0),delta=2*unit(control,.5)-1;
  return delta>=0?b+(1-b)*delta:b*(1+delta);
}

export function flexEnvelopeTimeSeconds(position){
  const n=unit(position,0);
  return n===0?0:.001*2**(15*n);
}

/** Complete decoded raw bases are required. Unknown programs retain their
 * independent source recipe; physical seconds cannot establish missing bases. */
export function flexDecodedEnvelopeSettings(bases,controls={},prefix='amp'){
  if(!bases||!phases.every(key=>typeof bases[key]==='number'&&Number.isFinite(bases[key])&&bases[key]>=0&&bases[key]<=1))return null;
  const result={};
  for(const key of phases){
    const control=controls[`${prefix}${key[0].toUpperCase()+key.slice(1)}`];
    const n=flexRelativeEnvelopePosition(bases[key],control);
    result[key]=key==='sustain'?n:key==='hold'?10*n:flexEnvelopeTimeSeconds(n);
  }
  return result;
}
