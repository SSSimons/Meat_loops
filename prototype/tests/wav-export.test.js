import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeWavDetailed,encodeWav} from '../web/wav-export.js';
const buffer=(planes,rate=48000)=>({numberOfChannels:planes.length,length:planes[0].length,sampleRate:rate,getChannelData:i=>planes[i]});
test('PCM24 interleaves signed full-scale values and pads odd-sized mono data',()=>{
 const v=new DataView(encodeWav(buffer([[1,-1,.5],[-.5,0,.25]]),{format:'pcm24'}));
 assert.equal(v.getUint16(34,true),24);assert.equal(v.getUint32(40,true),18);
 const read=at=>(v.getUint8(at)|v.getUint8(at+1)<<8|v.getUint8(at+2)<<16)<<8>>8;
 assert.equal(read(44),8388607);assert.equal(read(47),-4194304);assert.equal(read(50),-8388608);
 const mono=new DataView(encodeWav(buffer([[.5]]),{format:'pcm24'}));assert.equal(mono.byteLength,48);assert.equal(mono.getUint32(40,true),3);assert.equal(mono.getUint8(47),0);
});
test('float WAV preserves over-full-scale PCM, stereo and fact frame count',()=>{
 const v=new DataView(encodeWav(buffer([[2,-3],[.5,-.25]]),{format:'float32'}));assert.equal(v.getUint16(20,true),3);assert.equal(v.getUint32(44,true),2);
 assert.equal(v.getFloat32(56,true),2);assert.equal(v.getFloat32(60,true),.5);assert.equal(v.getFloat32(64,true),-3);
});
test('mono merges channels, normalization is optional and input PCM is immutable',()=>{
 const input=buffer([[2,-2],[0,0]]),copy=structuredClone(input.getChannelData(0));
 const e=encodeWavDetailed(input,{channels:'mono',format:'float32',normalize:true}),v=new DataView(e.data);
 assert.equal(e.channels,1);assert.equal(e.peak,1);assert.ok(Math.abs(v.getFloat32(56,true)-10**(-1/20))<1e-7);assert.deepEqual(input.getChannelData(0),copy);
 assert.equal(encodeWavDetailed(input).clippedSamples,2);
});
test('TPDF dither is bounded, zero-mean and absent unless requested',()=>{
 const b=buffer([new Float32Array(10000)]);
 const dry=new Uint8Array(encodeWav(b),44),wet=new DataView(encodeWav(b,{dither:true}),44);
 assert.equal(dry.length,b.length*2);
 assert.equal(wet.byteLength,dry.length);
 assert.ok(dry.every(byte=>byte===0),'silence changed without dither');
 let sum=0,count=0,peak=0;
 for(let i=0;i<wet.byteLength;i+=2){
  const x=wet.getInt16(i,true);
  peak=Math.max(peak,Math.abs(x));sum+=x;if(x)count++;
 }
 assert.ok(peak<=1,'dither exceeds one LSB');
 assert.ok(count>1000);
 assert.ok(Math.abs(sum/b.length)<.03);
});
test('malformed formats and nonfinite PCM fail instead of generating corrupt files',()=>{
 assert.throws(()=>encodeWav(buffer([[NaN]])),/PCM/);assert.throws(()=>encodeWav(buffer([[0]]),{format:'mp3'}),RangeError);
 assert.throws(()=>encodeWav(buffer([[0]]),{channels:'quad'}),RangeError);assert.throws(()=>encodeWav(buffer([[]])),TypeError);
});
