const clamp01=value=>Math.max(0,Math.min(1,value));

export function createMangoCoefficients(model,stages,sampleRate,position){
  const oversample=sampleRate<88200||(model.forceOversampling&&sampleRate<176400);
  const drive=Math.expm1(Math.log(251)*model.drive)*.12;
  const nonlinear=drive>=.001;
  const normalization=nonlinear?Math.tanh(4/drive):1;
  const resonance=clamp01(model.resonance)*(1.9+.6*Math.min(1,drive));
  const feedback=stages>1?(1+resonance)**(1/(1+(stages-1)/4))-1:resonance;
  const result={oversample,drive:nonlinear?2*drive:0,normalization,
    feedback:feedback*(model.normalizeFeedback?normalization:1),
    rateFactor:44100/(sampleRate*(oversample?2:1)),spread:model.spread&&stages>1?(stages===2?.5:.75):1,
    stages:Array.from({length:stages},()=>({step:0,feedback:0,gain:0}))};
  updateMangoCoefficients(result,position);
  return result;
}

export function updateMangoCoefficients(controls,position){
  let cutoff=Math.min(3,Math.expm1(Math.log(201)*Math.max(0,Math.min(2,position)))*.01495);
  for(let i=controls.stages.length-1;i>=0;i--){
    const x=Math.min(.65,(cutoff+.01)*controls.rateFactor*.5),x2=x*x;
    const warped=x*(.9988+x*(-.649+x*(.4955+1.873*x)));
    const section=controls.stages[i];
    section.step=-Math.expm1(-Math.PI*warped);
    if(controls.drive)section.step/=controls.drive/2;
    section.feedback=-controls.feedback*(.9968+1.8409*x-3.9364*x2);
    section.gain=(1-section.feedback)/(2*controls.normalization);
    cutoff=cutoff**controls.spread;
  }
}

function saturate(value){
  const magnitude=Math.abs(value),shape=magnitude*(magnitude+3)+6;
  return value*shape/(magnitude*shape+12);
}

function mangoStep(input,state,controls,channel){
  for(let stage=0;stage<controls.stages.length;stage++){
    const offset=stage*10+channel*5,section=controls.stages[stage];
    let signal=input+state[offset+4]*section.feedback;
    const previousLast=state[offset+3];
    for(let pole=0;pole<4;pole++){
      const index=offset+pole,previous=state[index];
      const difference=controls.drive?saturate(signal*controls.drive)-saturate(previous*controls.drive):signal-previous;
      signal=previous+section.step*difference;
      state[index]=signal;
    }
    state[offset+4]=previousLast+signal;
    input=state[offset+4]*section.gain;
  }
  return input;
}

export function mangoSample(input,state,controls,channel){
  const first=mangoStep(input,state,controls,channel);
  return controls.oversample?(first+mangoStep(input,state,controls,channel))*.5:first;
}
