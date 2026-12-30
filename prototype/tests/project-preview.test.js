import test from 'node:test';
import assert from 'node:assert/strict';
import {previewSections,previewSection,auditionSelection,projectClock,previewModel,transferTracks} from '../web/project-transfer.js';
import {audioMotion,planProject} from '../web/music.js';

function example(bpm=120,ppq=96){
  return {schema:'vital-project-v1',name:'test',ppq,bpm,
    channels:[{id:2,kind:'synth',name:'Keys',mixerInsert:1},{id:4,kind:'sample',name:'Kick',sample:{name:'kick.wav'}}],
    patterns:[{id:1,length:ppq*4,name:'A',notes:[2,4].map(channel=>({channel,start:ppq,length:ppq,key:59,velocity:96}))}],
    clips:[],mixer:{inserts:[{id:0,effects:[]},{id:1,name:'Bus',effects:[],routes:[{to:0,amount:1}]}]}};
}
function steps(p){
  p.patterns[0].automation=[{target:{scope:'tempo',parameter:'bpm'},points:[
    {tick:0,value:120,curve:'hold'},{tick:96,value:60,curve:'hold'}]}];
  p.clips=[{kind:'pattern',ref:1,track:0,start:0,length:384,offset:0}];
  return p;
}
test('PAT overview, routing isolation and selected track placement are non destructive',()=>{
  const src=example(),dst=example(90,480),before=structuredClone([src,dst]);
  const m=previewModel(src);
  assert.equal(m.seconds,2);
  assert.equal(m.tracks[1].missing,1);
  assert.deepEqual(m.missingNames,['kick.wav']);
  const onlyKeys=auditionSelection(m,new Set([2]));
  assert.deepEqual(onlyKeys.channels.map(c=>c.id),[2]);
  assert.deepEqual(planProject(onlyKeys,'song',1).events.map(e=>e.channel),[2]);
  const a=transferTracks(dst,src,new Set([2]),{at:240});
  assert.equal(a.project.channels.length,3);
  assert.equal(a.project.channels.at(-1).mixerInsert,0);
  assert.equal(a.project.patterns.at(-1).notes[0].start,480);
  assert.equal(a.project.clips.at(-1).start,240);
  assert.equal(a.firstRow,1);
  assert.deepEqual([src,dst],before);
  assert.throws(()=>transferTracks(dst,src,new Set()));
});
test('elapsed time survives changes on both clocks and a cursor offset',()=>{
  const src=steps(example()),dst=steps(example());
  const a=transferTracks(dst,src,new Set([2]),{at:96,timing:'seconds'});
  const n=a.project.patterns.at(-1).notes[0];
  assert.deepEqual([n.start,n.length],[48,96]);
  assert.equal(a.project.clips.at(-1).length,336);
});
test('shortened one beat loops retain repetitions in seconds mode',()=>{
  const p=example();p.patterns[0].length=96;p.patterns[0].notes[0].start=0;
  p.clips=[{kind:'pattern',ref:1,track:0,start:0,length:384,offset:0}];
  const a=transferTracks(example(60),p,new Set([2]),{timing:'seconds'});
  const hits=planProject(a.project,'song',1).events.filter(e=>e.channel===a.channel);
  assert.deepEqual(hits.map(e=>e.tick),[0,48,96,144]);
});
test('Re-Pitch seek and transfer keep source time at tempo boundaries',()=>{
  const p=steps(example());
  p.clips.push({kind:'audio',ref:4,start:0,length:384,track:1,sourceSecondsPerBeat:.5});
  const m=audioMotion({tick:0,sourceSecondsPerBeat:.5},1.5,2,p,projectClock(p));
  assert.deepEqual([m.rate,m.consumed,m.remainingSeconds],[.5,1,2]);
  const a=transferTracks(example(),p,new Set([4]),{timing:'seconds'});
  const audio=a.project.clips.filter(c=>c.kind==='audio');
  assert.deepEqual(audio.map(c=>[c.start,c.length,c.sourceOffsetSeconds,c.sourceSecondsPerBeat]),
    [[0,96,0,.5],[96,576,.5,.25]]);
});

test('scene and individual pattern previews rebase time without other scenes',()=>{
  const p=example();
  p.clips=[{kind:'pattern',ref:1,start:192,length:384,sceneIndex:3,sceneName:'A',track:0},
    {kind:'audio',ref:4,start:960,length:192,sceneIndex:4,sceneName:'B',track:1}];
  const options=previewSections(p);
  assert.equal(options.length,3);
  const scene=previewSection(p,options[1]);
  assert.equal(scene.clips[0].start,0);
  const model=previewModel(scene);
  assert.equal(model.tracks.length,1);
  assert.equal(model.seconds,1);
  const notes=previewSection(p,options[2]);
  assert.equal(notes.clips.length,0);
  assert.equal(previewModel(notes).seconds,2);
  assert.equal(p.clips[1].start,960);
});

test('standalone automation follows selected channels and splits at tempo changes',()=>{
  const src=steps(example()),dst=example();
  const lane={target:{scope:'channel',id:2,parameter:'volume'},
    points:[{tick:0,value:0,curve:'linear'},{tick:192,value:1,curve:'hold'}]};
  src.patterns.push({id:2,length:384,name:'levels',notes:[],automation:[lane]});
  src.clips.push({kind:'pattern',ref:2,start:0,track:1,length:384,offset:0});
  const result=transferTracks(dst,src,new Set([2]),{timing:'seconds'});
  const copy=result.project.patterns.at(-1).automation[0];
  assert.equal(copy.target.id,result.channel);
  assert.deepEqual(copy.points.slice(0,3).map(p=>[p.tick,p.value]),[[0,0],[96,.5],[288,1]]);
  assert.equal(result.project.patterns.at(-1).length,672);
  const beats=transferTracks(dst,src,new Set([2]));
  assert.equal(beats.project.patterns.at(-1).automation[0].points[1].tick,192);
});
