// Independent numerical laws for the verified FL single-curve carrier.
// No plugin code, device, clock, DOM or project-global state is used here.
const limit=(x,a,b)=>Math.max(a,Math.min(b,x));

// Serialized points retain mode in the low byte. The top byte is a cached
// evaluator classification (including 2 for a linear fast path), not a Hold
// command. Only mode 0's single-curve law is admitted by this helper.
export function flSingleCurveFlags(flags){
  return Number.isInteger(flags)&&flags>=0&&flags<=0xffffffff&&(flags&0xffff)===0&&((flags>>>16)&255)<=1&&[0,1,2,255].includes(flags>>>24);
}

// Tension belongs to the point at the END of the segment. The compiled native
// coefficients round through float32; these mathematical equations preserve
// the recovered law without claiming native floating-point bit equivalence.
export function flSingleCurveAt(position,tension=0){
  if(!Number.isFinite(position)||!Number.isFinite(tension)||Math.abs(tension)>1)throw new RangeError('Invalid FL single-curve coordinates');
  const u=limit(position,0,1);
  if(tension===0||u===0||u===1)return u;
  const k=Math.log(1000001)*Math.abs(tension),denominator=Math.expm1(k);
  return tension<0?Math.expm1(k*u)/denominator:1-Math.expm1(k*(1-u))/denominator;
}

// The master tempo control's normalized full range is 10..522 BPM. Apply a
// clip's Min/Max before this conversion. Recorded Events already contain BPM
// and must never be passed through this normalized-control conversion.
export function normalizedTempoBpm(normalized){
  if(!Number.isFinite(normalized)||normalized<0||normalized>1)throw new RangeError('Invalid normalized tempo');
  return 10+512*normalized;
}

export function tempoClipBpm(value,minRaw=0,maxRaw=12800){
  if(!Number.isFinite(value)||value<0||value>1||!Number.isFinite(minRaw)||!Number.isFinite(maxRaw)||minRaw<0||minRaw>12800||maxRaw<0||maxRaw>12800)throw new RangeError('Invalid tempo clip range');
  return normalizedTempoBpm((minRaw+(maxRaw-minRaw)*value)/12800);
}
