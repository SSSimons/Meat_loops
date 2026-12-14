// Stateless protection on delayed feedback edges. Independent DSP.
export function feedbackSample(x){
  if(!Number.isFinite(x))return 0;
  const magnitude=Math.abs(x),knee=.75;
  return magnitude<=knee?x:Math.sign(x)*(knee+.25*(1-Math.exp(-(magnitude-knee)/.25)));
}
