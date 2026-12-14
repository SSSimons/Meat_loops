// Pure hot-loop DSP shared with AudioWorklet and its signal tests.
export function clipBlock(input,output,knee,post){
  const range=1-knee;
  for(let i=0;i<output.length;i++){
    const x=input?.[i]??0,m=Math.abs(x);
    output[i]=Number.isFinite(x)?Math.sign(x)*(m<=knee?m:knee-range*Math.expm1((knee-m)/range))*post:0;
  }
}
