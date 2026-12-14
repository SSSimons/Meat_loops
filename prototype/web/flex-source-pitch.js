// Independent analytic source calibration, not recovered native FLEX controls.
// Wet solo 808 measurement: research/stroll_808_stem_20261022/solo-audit/.
// Source-sample inspection separately confirms a falling attack pitch. Neither
// observation isolates every native layer/effect or proves a universal FL law.
export const FLEX_808_SOURCE_PITCH=Object.freeze({
  carrierRatio:.25,ratioAmount:.23812834,decaySeconds:.10748684,
  basis:'independent-fit-to-processed-solo-808',nativeLaw:false,
});
export function flexSourcePitchProfile(sourceId){
  return sourceId==='808-clean'?FLEX_808_SOURCE_PITCH:null;
}
export function flexSourcePitchMultiplier(profile,age){
  if(!profile)return 1;
  const elapsed=Number.isFinite(age)?Math.max(0,age):0;
  return 1+profile.ratioAmount*Math.exp(-elapsed/profile.decaySeconds);
}
