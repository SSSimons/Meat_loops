// Numeric parameters from the installed free FLEX banks used in NIGHT TERROR.
// The oscillator and Maximus processor are the independent Meat Loops models.
import {compileWaveShaperTable,lookupWaveShaperTable} from './waveshaper-dsp.js';
import {delay3HoldPeriod} from './delay3-color.js';
const curve = [
  {x: 0, y: 0, tension: 0, mode: 'curve'},
  {x: .5, y: .5, tension: 0, mode: 'linear'},
  {x: 1, y: .5, tension: 0, mode: 'linear'},
];

const dynamicsBand = {
  mode: 'on', enabled: true, muted: false, compressionEnabled: true,
  preGainDb: 0, postGainDb: 0, stereoSeparation: 0,
  saturation: 0, saturationCeiling: 1, attackMs: 2.000017598882784,
  releaseMs: 0, release2Ms: 85.53211714239755, sustainMs: 9.998397016329632,
  attackDefault: false, releaseDefault: true, attackOrder: 2, releaseOrder: 3,
  detectorMode: 'peak', stereoLink: 1, detectorWindowMode: 'max-lookahead-sustain',
  curveSpace: 'fl-log3', curveScale: .975, curve,
};

function customLimiter(lookaheadMs, master) {
  return {
    profile: 'flex-custom-maximus-v1',
    state: {
      schema:'vital-maximus-state-v1',version:10,
      sourceCrossoverLowSlope:0,sourceCrossoverHighSlope:0,sourceFirFilter:false,
      crossoverLowHz: 199.99221126556318, crossoverHighHz: 3000.125840051831,
      crossoverLowSlopeDb: 12, crossoverHighSlopeDb: 12, oversampling: 1,
      lookaheadMs, masterLookaheadMs: master.attackMs,
      bandMix: 1, lowCutHz: 20, bands: [dynamicsBand, dynamicsBand, dynamicsBand],
      master,
    },
  };
}

export const CRUSHSPEAK_PROGRAM = {
  bank: 'Olbaid Compendium', preset: 'Crushspeak Now',
  macroNames: ['HighPass', 'Timbre', 'A. Mod.', 'Unison'],
  // v17: source 5 reaches zone control 3 and FX port 66 (slot 0, cutoff).
  macroRoutes: [{macro:1,zoneParameter:3,amount:.1},{macro:3,zoneParameter:673,amount:1}],
  fxMacroRoutes: [{macro:1,effect:9,parameter:1,amount:1,curve:.5,mode:1,base:0}],
  source: {
    // Waveform Simple, table 0. Unison spread (38) is independent of brightness.
    zoneControls: {2:3/127,3:.4,4:1,33:1,34:5/127,35:.37,36:0,38:.98,
      40:0,41:1,46:0,665:.7395,669:.5,673:0},
    // Layer port 87 -> Delay 3 parameter 22. OFF disables the echo only.
    layerReducer:{macro:2,base:.23,amount:.1,tone:.61},
    // One active layer, unity drive/mix/post, unipolar, no oversampling.
    layerShape: [{x:0,y:0,tension:0},{x:.6875,y:.6875,tension:0},
      {x:1,y:.875,tension:.0941176563501358}],
    filterEnvelopeControls: {attack:.44,hold:0,decay:.73,sustain:.94,release:.58},
    envelopeControls: {attack: .06, hold: 0, decay: .49, sustain: .83, release: .3},
  },
  limiter: customLimiter(dynamicsBand.attackMs, dynamicsBand),
};

// FLEX FilterProcessor modes 1 and 0, before the time effects and limiter.
// One state per pole/channel. The host supplies normalized automation samples.
export function flexFilterHz(value,rate){
  return Math.min(rate*.499,20*2**(10*Math.max(0,Math.min(1,value))));
}

export class FlexFilterPair {
  constructor(rate,layerShape=null,reducer=null){
    this.rate=rate;
    this.table=layerShape?compileWaveShaperTable(layerShape,false):null;
    this.reducer=reducer;
    if(reducer){
      // Positive side of Delay 3 Tone is a one-pole highpass.
      const points=[20,90,400,1300,4200],p=(reducer.tone-.5)*7.9998,j=Math.floor(p);
      this.tone=1/(1+Math.tan(Math.PI*(points[j]+(points[j+1]-points[j])*(p-j))/rate));
    }
    this.reset();
  }
  reset(){
    this.hL=this.hR=this.lL=this.lR=0;
    this.hp=this.lp=NaN;
    this.heldL=this.heldR=this.toneL=this.toneR=this.age=0;
    this.rateControl=NaN;
  }
  process(left,right,outL,outR,highpass,lowpass,rateControl=this.reducer?.base){
    if(this.reducer&&this.rateControl!==rateControl){
      this.rateControl=rateControl;
      this.period=delay3HoldPeriod(rateControl,this.rate);
    }
    for(let i=0;i<outL.length;i++){
      const hp=highpass.length===1?highpass[0]:highpass[i];
      const lp=lowpass.length===1?lowpass[0]:lowpass[i];
      if(hp!==this.hp){
        this.hp=hp;
        this.h=1/(1+Math.tan(Math.PI*flexFilterHz(hp,this.rate)/this.rate));
      }
      if(lp!==this.lp){
        this.lp=lp;
        if(lp<0){this.lL=this.lR=0;}
        else{
          const k=Math.tan(Math.PI*flexFilterHz(lp,this.rate)/this.rate);
          this.l=k/(1+k);
        }
      }
      let x=left?.[i]??0,y=right?.[i]??x;
      if(this.reducer){
        // Shared stereo sample clock. The fractional remainder is scaled by
        // the elapsed count in the embedded processor, not by the period.
        if(rateControl>=1){this.heldL=x;this.heldR=y;}
        else if(++this.age>=this.period){
          this.age*=this.age/this.period%1;
          this.heldL=x;this.heldR=y;
        }
        x=this.tone*(this.heldL-this.toneL);y=this.tone*(this.heldR-this.toneR);
        this.toneL+=2*(this.heldL-x-this.toneL);this.toneR+=2*(this.heldR-y-this.toneR);
      }
      if(this.table){
        x=lookupWaveShaperTable(this.table,x,false,false)/32768;
        y=lookupWaveShaperTable(this.table,y,false,false)/32768;
      }
      let a=this.h*(x-this.hL),b=this.h*(y-this.hR);
      this.hL+=2*(x-a-this.hL);this.hR+=2*(y-b-this.hR);
      if(lp>=0){
        const dl=this.l*(a-this.lL),dr=this.l*(b-this.lR);
        a=this.lL+dl;b=this.lR+dr;
        this.lL+=2*dl;this.lR+=2*dr;
      }
      outL[i]=a;outR[i]=b;
    }
  }
}

// The first block in the Maximus module is the saved processor state. A
// second, optional Custom memory snapshot is read separately by FLEX.
export const FLATTENED_LIMITER = customLimiter(0, {
  ...dynamicsBand, attackMs: 1.2138648822865608, releaseMs: 38.25114249127863,
  release2Ms: 0, sustainMs: 0, releaseDefault: false,
});
