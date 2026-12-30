import test from 'node:test';
import assert from 'node:assert/strict';
import {stemList,renderStemZip} from '../web/wav-export-ui.js';
import {streamWavArchive} from '../web/dawproject-zip.js';
import {collectArrangement,toStudioProject,arrangementClock} from '../web/project-exchange.js';
import {writeDocuments} from '../web/dawproject.js';
import {validateOwnProject} from '../web/project-schema.js';
import {exportFlpZip} from '../web/flp-export.js';

function example(){
  return {ppq:96,bpm:120,name:'Test',channels:[{id:2,name:'A',kind:'synth',mixerInsert:1},{id:7,name:'B',muted:true}],
    patterns:[{id:1,name:'P',length:384,notes:[2,7].map(channel=>({channel,start:0,length:96,key:60,velocity:100})),
      automation:[{target:{scope:'tempo',parameter:'bpm'},points:[{tick:0,value:120,curve:'hold'},{tick:96,value:60,curve:'hold'}]}]}],
    clips:[0,384].map(start=>({ref:1,kind:'pattern',track:0,start,length:384,offset:0})),
    mixer:{inserts:[{id:0},{id:1,routes:[{to:2},{to:3,kind:'sidechain'}]},{id:2},{id:3}]}};
}
test('DAWproject tempo repeats and crosses the correct beat at a source trim',()=>{
  const data=collectArrangement(example(),'song',1),clock=arrangementClock(data);
  assert.deepEqual(data.tempo,[{time:1,bpm:60},{time:4,bpm:120},{time:5,bpm:60}]);
  assert.equal(clock.secondsAt(2),1.5);
  assert.equal(clock.tickAt(3.75),4.5);
  assert.match(writeDocuments(data,'test').project,/<TempoAutomation.*interpolation="hold"/);
  const p=validateOwnProject(toStudioProject(data,'t'));
  assert.deepEqual(collectArrangement(p,'song',1).tempo,data.tempo);
});
test('stem selection follows mute, sends and sidechain-only routing',async()=>{
  const p=example();
  assert.deepEqual(stemList(p,'song',1,'channel').map(c=>c.id),[2]);
  assert.deepEqual(stemList(p,'song',1,'insert').map(c=>c.id),[1,2]);
  let cleaned=0;
  const sink=async()=>({storage:{create:async()=>({abort:async()=>{}})},abort:async()=>{cleaned++;}});
  await assert.rejects(renderStemZip(p,'song',1,'channel',{}, {},async()=>{throw new Error('test');},()=>{},sink),/test/);
  assert.equal(cleaned,2);
});
test('ZIP32 refuses overflow before reading a large WAV',async()=>{
  const archive=streamWavArchive({});
  await assert.rejects(archive.append('file',{size:0xffffffff}),/4 GiB/);
});
test('an audio-only package refuses an unresolved or external sample before fetching it',async t=>{
  // The exporter also wraps failed requests in a ZIP error.
  const fetch=t.mock.method(globalThis,'fetch',async()=>{throw new Error('unexpected network request');});
  const project=example();
  project.clips=[{kind:'audio',ref:2,start:0,length:24,track:0}];
  project.patterns[0].notes=[];
  const c=project.channels[0];c.kind='sample';
  await assert.rejects(exportFlpZip(project),/ZIP/);
  c.sample={url:'https://example.invalid/x.wav'};
  await assert.rejects(exportFlpZip(project),/ZIP/);
  assert.equal(fetch.mock.callCount(),0);
});

import {planRelink,recoverProjectSamples} from '../web/sample-recovery.js';
test('archive misses require explicit relink, duplicates never bind by guess',async()=>{
  const sample={name:'KICK.wav',manualOnly:true,resolved:false};
  const p={channels:[{id:1,kind:'sample',sample}]};
  let requests=0;
  await recoverProjectSamples(p,{fetcher:()=>{requests++;}});
  assert.equal(requests,0);
  const a={name:'kick.wav',size:10},b={name:'Kick.wav',size:20};
  assert.deepEqual(await planRelink(p,[a,b],()=>{}),[]);
  const pending=await planRelink(p,[a],()=>42);
  assert.equal(pending[0].src,42);
  assert.equal(sample.resolved,false);
  await assert.rejects(planRelink(p,[a],()=>{},9));
});

test('DAWproject restores a channel fader ramp, its endpoint and a reset at pattern repeat',()=>{
  const project=example();
  project.patterns[0].automation.push({target:{scope:'channel',id:2,parameter:'volume'},
    points:[{tick:0,value:0,curve:'linear'},{tick:384,value:1,curve:'hold'}]});
  const data=collectArrangement(project,'song',1);
  const controls=data.tracks[0].controls[0];
  assert.deepEqual(controls.points.slice(0,3).map(p=>[p.time,p.value]),[[0,0],[4,1],[4,0]]);
  assert.match(writeDocuments(data,'test').project,/<Target parameter="v0"/);
  const p=validateOwnProject(toStudioProject(data,'t'));
  assert.equal(p.patterns.at(-1).automation[0].target.parameter,'volume');
});
