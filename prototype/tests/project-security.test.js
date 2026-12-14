import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOwnProject,embeddedAudioBytes} from '../web/project-schema.js';
import {captureHistory,restoreHistory,trimHistory} from '../web/history.js';
import {planProject} from '../web/music.js';
import fs from 'node:fs';
import vm from 'node:vm';
import {standaloneProject} from '../web/instrument-model.js';
import {NoteMemory,PlaybackMarkers} from '../web/editor-state.js';
const source=fs.readFileSync(new URL('../web/app.js',import.meta.url),'utf8');

const project=()=>({schema:'vital-project-v1',name:'Test',bpm:150,ppq:96,
  channels:[{id:0,kind:'sample',name:'kick',volume:.8,pan:0}],
  patterns:[{id:1,length:384,notes:[{id:'n',channel:0,start:0,length:96,key:60,velocity:100}]}],
  clips:[{kind:'pattern',ref:1,start:0,length:384,track:0,offset:0}]});

test('reject dangerous clip offsets and malformed mixer/report before installing',()=>{
  for(const mutate of [p=>p.clips[0].offset=1e100,p=>p.report={warnings:{}},p=>p.mixer={inserts:'bad'},
    p=>p.mixer={inserts:[null]},p=>p.channels[0]=null,p=>p.report={dependencies:'bad'},
    p=>p.mixer={inserts:[{id:0,effects:[{type:'parametricEQ',bands:[null]}]}]}]){
    const p=project();mutate(p);assert.throws(()=>validateOwnProject(p));
  }
});
test('legacy projects keep opaque state and sanitize nonfinite pitch',()=>{
  const p=project();p.schema='pulse-project-v1';p.patterns[0].notes[0].finePitch='bad';
  p.channels[0].sourcePluginState={data:'aGVsbG8=',decoded:false};
  const safe=validateOwnProject(p);assert.equal(safe.schema,'vital-project-v1');
  assert.equal(safe.patterns[0].notes[0].finePitch,120);assert.equal(safe.channels[0].sourcePluginState.data,'aGVsbG8=');
});

test('saved sampler controls round-trip and hostile controls are bounded',()=>{
  const p=project();p.channels[0].sampleSettings={reverse:true,cut:7,cutBy:7,trimStart:.12,envelope:{enabled:true,attack:.05,release:.3,sustain:.8}};
  const first=validateOwnProject(p),restored=validateOwnProject(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(restored.channels[0].sampleSettings,first.channels[0].sampleSettings);
  restored.channels[0].sampleSettings.envelope.release=1e99;restored.channels[0].pitchCents=1e99;
  const safe=validateOwnProject(restored);assert.equal(safe.channels[0].sampleSettings.envelope.release,30);assert.equal(safe.channels[0].pitchCents,9600);
});
test('PDC, Insert EQ and delayed feedback round-trip with bounded controls',()=>{
  const p=project();p.mixer={pdc:false,inserts:[{id:0},{id:1,eq:{bands:[{gainDb:1e99,q:Infinity}]},routes:[{to:1,amount:2,feedback:true,feedbackDelayMs:1e99}]}]};
  const first=validateOwnProject(p),again=validateOwnProject(JSON.parse(JSON.stringify(first)));
  assert.equal(again.mixer.pdc,false);assert.equal(again.mixer.inserts[1].eq.bands[0].gainDb,18);assert.equal(again.mixer.inserts[1].routes[0].feedbackDelayMs,2000);
  const malformed=project();malformed.mixer={inserts:[{id:0,eq:{bands:[null]}}]};assert.throws(()=>validateOwnProject(malformed));
});

test('automation is validated before execution and survives project save/reload',()=>{
  const p=project();p.automation=[{channel:0,name:'Volume',points:[{tick:0,value:0},{tick:96,value:1}],links:[{supported:true,target:{scope:'channel',id:0,parameter:'volume'}}]}];
  p.clips.push({kind:'automation',ref:0,start:0,length:96,offset:0,track:1});
  const valid=validateOwnProject(JSON.parse(JSON.stringify(p)));assert.equal(valid.automation[0].links[0].target.parameter,'volume');assert.equal(valid.clips[1].kind,'automation');
  for(const mutate of [p=>p.automation[0].points[0].value=Infinity,p=>p.automation[0].points[1].tick=-1,p=>p.automation[0].links[0].target.parameter='constructor']){
    const bad=JSON.parse(JSON.stringify(p));mutate(bad);assert.throws(()=>validateOwnProject(bad));}
});
test('planner rejects huge offsets even when schema is bypassed',()=>{
  const p=project();p.clips[0].offset=1e100;assert.throws(()=>planProject(p,'song'));
});
test('offset planning jumps repeats and still includes overlapping long tails',()=>{
  const p=project();p.patterns[0].length=96;p.patterns[0].notes[0].length=192;
  p.clips[0]={...p.clips[0],offset:9600000,length:96};
  const events=planProject(p,'song').events;assert.equal(events.length,2);
  assert.deepEqual(events.map(n=>n.offsetTicks).sort((a,b)=>a-b),[0,96]);
});
test('empty and silent patterns do not iterate through millions of repeats',()=>{
  const p=project();p.patterns[0].length=1;p.patterns[0].notes[0].velocity=0;
  p.clips[0].length=9600000;p.clips[0].offset=9600000;
  assert.equal(planProject(p,'song').events.length,0);
});
test('history deduplicates embedded audio and restores edits without media copies',()=>{
  const p=project(),src='data:audio/wav;base64,'+'AAAA'.repeat(10000);p.channels[0].sampleData=src;
  const a=captureHistory(p);p.patterns[0].notes[0].key=65;const b=captureHistory(p);
  assert.ok(a.json.length<1500);assert.equal(a.media[0],b.media[0]);
  assert.equal(restoreHistory(a).patterns[0].notes[0].key,60);assert.equal(restoreHistory(a).channels[0].sampleData,src);
  const undo=Array.from({length:45},()=>a);trimHistory(undo,[]);assert.equal(undo.length,40);
});
test('embedded audio validates complete base64 and counts pre-existing audio for export',()=>{
  assert.equal(embeddedAudioBytes('data:audio/wav;base64,aGVsbG8='),5);
  for(const s of ['data:text/html;base64,aGVsbG8=','data:audio/wav;base64,aGV=sbG8','data:audio/wav;base64,<script>'])assert.throws(()=>embeddedAudioBytes(s));
});

test('late sample assignment never changes a different project with reused channel id',async()=>{
  let resume,entered;const loading=new Promise(r=>resume=r),started=new Promise(r=>entered=r);
  const original=project(),next=project();let snapshots=0;
  const context={project:original,selectedChannel:0,Blob,browserAudio:buffer=>({buffer,type:'audio/wav'}),
    dataUrl:async()=>'data:audio/wav;base64,AAAA',snapshot(){snapshots++;},changed(){},refreshInstrumentWindows(){},toast(){},
    decodeSample:async(bytes,ctx)=>({buffer:await ctx.decodeAudioData(bytes),metadata:{}}),
    engine:{cache:new Map(),ready(){entered();return loading;}}};
  vm.createContext(context);vm.runInContext(source.slice(source.indexOf('async function assignSample('),source.indexOf('function requestSample(')),context);
  const pending=context.assignSample({name:'Late.wav',size:3,arrayBuffer:async()=>new ArrayBuffer(3)},0);
  await started;context.project=next;resume({decodeAudioData:async()=>({})});await pending;
  assert.equal(next.channels[0].name,'kick');assert.equal(snapshots,0);
});

test('project switch validates first and rolls back a render failure without losing history/windows',()=>{
  const original=project(),notes=new NoteMemory(),markers=new PlaybackMarkers();markers.select('pattern',1,96,384);
  const context={project:original,selectedChannel:0,patternId:1,mode:'pattern',selectedNote:null,selectedClip:null,rackBar:0,performanceView:null,seekTick:96,noteMemory:notes,playbackMarkers:markers,NoteMemory,PlaybackMarkers,
    validateOwnProject,standaloneProject,rackViews:new Map(),effectWindows:new Map(),instrumentWindows:new Map(),
    windows:{close(){},destroy(){}},engine:{pruneCache(){}},undoStack:['retained'],redoStack:[],playlistDropWidth:960,playlistDropTrack:8,stop(){},
    centerPiano(){},renderReport(){},toast(){},$:()=>({}),render(){if(context.project!==original)throw new Error('Simulated renderer failure');}};
  vm.createContext(context);vm.runInContext(source.slice(source.indexOf('function setProject('),source.indexOf('async function importFile(')),context);
  const bad=project();bad.report={warnings:{}};assert.throws(()=>context.setProject(bad));
  assert.equal(context.project,original);assert.equal(context.undoStack[0],'retained');
  assert.throws(()=>context.setProject(project()),/Simulated/);assert.equal(context.project,original);assert.equal(context.undoStack[0],'retained');
  assert.equal(context.seekTick,96);assert.equal(context.noteMemory,notes);assert.equal(context.playbackMarkers,markers);
  assert.equal(context.playlistDropWidth,960);assert.equal(context.playlistDropTrack,8);
});
