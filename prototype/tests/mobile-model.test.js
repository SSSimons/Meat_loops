import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInstrument} from '../web/synth.js';
import {gmsLevelAt,mobileVoice,mobileTranspose} from '../web/mobile-model.js';
import {sampleSettings} from '../web/sampler.js';

function synth(type,count,extra={}){
  const values=Array(count).fill(.5);
  Object.assign(values,extra);
  return normalizeInstrument({engine:'mobile',mobilePatch:{type,values,waves:[18,26]}});
}
test('FLM synth patch and manual edits survive native project serialization',()=>{
  const mini=synth(0,44,{6:5/9,7:.75});
  assert.equal(mobileVoice(mini.mobilePatch,60,100).voices.length,8);
  mini.params.cutoff=1840;
  assert.deepEqual(normalizeInstrument(JSON.parse(JSON.stringify(mini))),mini);
  assert.throws(()=>synth(0,43));
  assert.throws(()=>synth(2,75,{9:NaN}));
  assert.throws(()=>synth(23,60,{9:1.5}));
  assert.throws(()=>synth(7,44));
});
test('FLM SuperSaw unison is bounded and symmetric at linear spread',()=>{
  const saw=synth(23,60,{4:1,5:1,6:1,7:.5,3:0});
  const u=mobileVoice(saw.mobilePatch,60,100).voices;
  assert.equal(u.length,12);
  assert.equal(u[0].pan,-1);assert.equal(u.at(-1).pan,1);
  assert.ok(Math.abs(u[0].ratio*u.at(-1).ratio-1)<1e-10);
  assert.equal(mobileTranspose(23,0),-12);
  assert.equal(mobileTranspose(23,1),12);
});
test('FLM GMSynth oscillator pair preserves signed mix and tuning',()=>{
  const gms=synth(2,75,{13:.25,42:0,11:.75,20:0});
  const [a,b]=mobileVoice(gms.mobilePatch,60,100).voices;
  assert.equal(a.wave,'sine');assert.equal(b.wave,'triangle');
  assert.equal(a.level,.25);assert.equal(b.level,-.25);
  assert.equal(b.ratio/a.ratio,2);
});
test('sample frame loops retain integer boundaries only',()=>{
  for(const end of [5,4,6.1,Infinity])assert.equal(sampleSettings({sampleSettings:{loopFrames:{start:5,end}}}).loopFrames,undefined);
  assert.deepEqual(sampleSettings({sampleSettings:{loopFrames:{start:5,end:50}}}).loopFrames,{start:5,end:50});
});

test('GMSynth pure noise removes pitched carriers and uses the squared sustain',()=>{
  const gms=synth(2,75,{20:1,5:.75,11:.49});
  const m=mobileVoice(gms.mobilePatch,60,100);
  assert.equal(m.noise,1);assert.ok(m.voices.every(x=>x.level===0));
  assert.equal(gms.params.sustain,.5625);
  assert.equal(mobileTranspose(2,.49),0);
});

test('GMSynth timing preserves the measured attack threshold and long decay',()=>{
  const {params:p}=synth(2,75,{3:.5,4:1,5:.5,6:.6});
  assert.equal(gmsLevelAt(0,p),0);
  assert.equal(gmsLevelAt(p.attack,p),1);
  assert.ok(Math.abs(gmsLevelAt(p.attack/2,p)-5*(1-Math.sqrt(.8)))<1e-10);
  assert.ok(Math.abs(gmsLevelAt(p.attack+200.001/8.82,p)-(.25+.75/Math.E))<1e-10);
  assert.ok(Math.abs(p.release/6-.601/8.82)<1e-10);
});
