import {normalizeInstrument} from './synth.js';

// These are original Meat Loops family presets, not recovered native patches. Only
// the small, validated identity fields below are described as decoded data.
function bytes(state){
  if(state?.encoding!=='base64'||typeof state.data!=='string'||state.data.length>5600000)return null;
  try{return Uint8Array.from(atob(state.data),c=>c.charCodeAt(0));}catch{return null;}
}
function field(data,start,max){
  const stop=data.indexOf(0,start);
  if(stop<=start||stop>=start+max)return null;
  const value=new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(start,stop));
  return /[\x00-\x1f\x7f]/.test(value)?null:value;
}
export function legacyInstrumentMetadata(channel={}){
  const plugin=String(channel.plugin||channel.sourcePlugin||'').toLowerCase(),data=bytes(channel.sourcePluginState);
  if(!data)return null;
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  try{
    if(plugin==='flex'&&data.length===2707&&view.getUint32(0,true)===1&&view.getUint32(4,true)===1&&view.getUint32(8,true)===2066&&view.getUint32(12,true)===0){
      const bank=field(data,16,1025),preset=field(data,1041,1025);
      if(bank&&preset)return {profile:'flex-v1-identity',bank,preset,parametersDecoded:false,protectedBankRequired:true};
    }
    if(plugin==='boobass'&&data.length===16&&view.getUint32(0,true)===1){
      const controlsRaw=[4,8,12].map(i=>view.getUint32(i,true));
      if(controlsRaw.every(v=>v<=65535))return {profile:'boobass-v1-raw-controls',controlsRaw,parametersDecoded:false};
    }
    if(plugin==='fl keys'&&data.length>=5&&view.getUint32(0,true)===1){
      const length=data[4];
      if(length>0&&length<=64&&5+length<=data.length){
        const preset=new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(5,5+length));
        if(!/[\x00-\x1f\x7f]/.test(preset))return {profile:'fl-keys-v1-identity',preset,parametersDecoded:false};
      }
    }
  }catch{}
  return null;
}

export function legacyInstrumentAdapter(channel={}){
  const plugin=String(channel.plugin||channel.sourcePlugin||'').toLowerCase(),metadata=legacyInstrumentMetadata(channel);
  let family,spec;
  if(plugin==='boobass'){
    family='ML bass';spec={engine:'analog',params:{waveform:'triangle',cutoff:1300,resonance:.6,attack:.005,decay:.3,sustain:.75,release:.08,detune:0,drive:.07,octave:-2}};
  }else if(plugin==='fl keys'){
    family='ML FM keys';spec={engine:'fm',params:{cutoff:11000,resonance:.3,attack:.003,decay:1.1,sustain:.12,release:.35,detune:0,ratio:1,modIndex:1.3,brightness:.45,drive:0,octave:0}};
  }else if(plugin==='kepler'){
    family='ML analog';spec={engine:'analog',params:{waveform:'sawtooth',cutoff:5200,resonance:1.1,attack:.01,decay:.3,sustain:.5,release:.3,detune:5,drive:0,octave:0}};
  }else if(plugin==='flex'&&metadata?.bank==='Mobile Tuned 808 Bass'){
    family='ML tuned bass';spec={engine:'analog',params:{waveform:'sine',cutoff:650,resonance:.1,attack:.003,decay:.8,sustain:.55,release:.12,detune:0,drive:.08,octave:-2}};
  }else if(plugin==='flex'&&metadata?.bank==='Mobile Synth Pluck'){
    family='ML pluck';spec={preset:'harmonic-pluck'};
  }else return null;
  return {instrument:normalizeInstrument(spec),metadata,family,soundCompatibility:'substitute',
    fidelity:{nativeDSP:false,parametersDecoded:false,description:'Независимый тембр семейства Meat Loops; исходный пресет и DSP инструмента FL не восстановлены.'}};
}
