import test from 'node:test';
import assert from 'node:assert/strict';
import {collectArrangement,toStudioProject,tooLarge,noNotes} from '../web/project-exchange.js';
import {exportDawproject,writeDocuments} from '../web/dawproject.js';
import {packDocuments,readDocuments} from '../web/dawproject-zip.js';
import {validateOwnProject} from '../web/project-schema.js';
import {planProject} from '../web/music.js';

function example(){
  return {
    name:'試験 & "дубль" <1> 🎹',ppq:72,bpm:121.5,
    channels:[{id:7,name:'A & B',volume:0,pan:-1,muted:true},{id:2,name:'<keys>',volume:1.2,pan:.3}],
    patterns:[
      {id:5,name:'Chords',length:288,notes:[
        {channel:2,start:1,length:17,key:61,velocity:128},
        {channel:7,start:0,length:40,key:44,velocity:63},
        {channel:7,start:1,length:30,key:55,velocity:90,slide:true},
        {channel:2,start:2,length:16,key:131,velocity:100}
      ]},
      {id:6,name:'Other',length:144,notes:[{channel:2,start:10,length:24,key:67,velocity:80}]}
    ],
    clips:[
      {kind:'pattern',ref:5,start:1,length:450,offset:12,track:3},
      {kind:'pattern',ref:5,start:490,length:288,offset:0,muted:true,track:3},
      {kind:'audio',ref:7,start:32,length:80,track:4}
    ]
  };
}

test('DAWproject splits multichannel clips and preserves the 72 PPQ grid, trim, repeat and mute',()=>{
  const data=collectArrangement(example(),'song',6);
  assert.deepEqual(data.stats,{clips:4,notes:4,audio:1,skipped:4});
  assert.equal(data.tracks[0].muted,true);
  assert.equal(data.tracks[0].volume,0);
  assert.equal(data.tracks[1].clips[0].notes[0].velocity,1);
  const loaded=validateOwnProject(toStudioProject(data,'example.dawproject'));
  assert.equal(loaded.ppq%72,0);
  assert.equal(loaded.clips[1].muted,true);
  assert.equal(loaded.channels[1].pan,.3);
  assert.equal(loaded.patterns[0].notes[0].velocity,63);
  const timing=planProject(loaded,'song').events.map(e=>[e.tick*72/loaded.ppq,e.duration*72/loaded.ppq,e.key]);
  // Both sustained notes cross the left trim point at tick 12.
  assert.deepEqual(timing,[[1,28,44],[1,6,61],[277,40,44],[278,17,61]]);
});

test('PAT exports the selected pattern alone, with an independent channel ID',()=>{
  const data=collectArrangement(example(),'pattern',6);
  assert.deepEqual(data.stats,{notes:1,clips:1,audio:0,skipped:0});
  assert.equal(data.tracks[0].name,'<keys>');
  const loaded=toStudioProject(data,'x');
  assert.equal(loaded.patterns[0].notes[0].channel,0);
  assert.equal(loaded.clips[0].start,0);
  assert.equal(loaded.patterns[0].notes[0].start*72/loaded.ppq,10);
});

test('archive contains UTF-8 documents with escaped data, no assets or plugin state',async()=>{
  const data=collectArrangement(example(),'song',5);
  const xml=writeDocuments(data,'1.0');
  assert.match(xml.project,/name="&lt;keys&gt;"/);
  assert.match(xml.project,/<Mute id="m0" value="true"/);
  assert.match(xml.project,/enable="false"/);
  assert.match(xml.metadata,/試験 &amp; &quot;дубль&quot; &lt;1&gt; 🎹/);
  const buf=await exportDawproject(data,'1.0').arrayBuffer();
  assert.equal(new DataView(buf).getUint16(buf.byteLength-12,true),2);
  assert.deepEqual(await readDocuments(buf),xml);
});

test('empty or too large conversions never silently truncate the source',()=>{
  const project=example();
  project.clips=project.clips.slice(2);
  assert.throws(()=>collectArrangement(project,'song',5),{message:noNotes});
  assert.throws(()=>toStudioProject({tracks:[]},'example'),{message:noNotes});
  project.clips=Array(1025).fill(example().clips[0]);
  const before=JSON.stringify(project);
  assert.throws(()=>collectArrangement(project,'song',5),{message:tooLarge});
  assert.equal(JSON.stringify(project),before);
});

test('reject bad CRC, truncated records, inconsistent names and mismatched XML size before use',async()=>{
  const buf=await packDocuments('<Project/>','<MetaData/>').arrayBuffer();
  const central=new DataView(buf).getUint32(buf.byteLength-6,true);
  for(const idx of [30,41,central,central+24]){
    const bad=buf.slice(0);
    new Uint8Array(bad)[idx]^=1;
    await assert.rejects(readDocuments(bad),/ZIP/);
  }
  await assert.rejects(readDocuments(buf.slice(0,-1)),/ZIP/);
  await assert.rejects(readDocuments(new ArrayBuffer(0)),/ZIP/);
});
