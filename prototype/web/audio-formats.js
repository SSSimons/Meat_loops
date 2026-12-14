// Preserve the audio pages while dropping a multiplexed ancillary stream.
export function vorbisAudioStream(buffer){
  const bytes=new Uint8Array(buffer),view=new DataView(buffer),pages=[],serials=new Set(),vorbis=new Set();let at=0;
  while(at<bytes.length){
    if(pages.length>=100000||at+27>bytes.length||bytes[at]!==79||bytes[at+1]!==103||bytes[at+2]!==103||bytes[at+3]!==83||bytes[at+4]!==0)return buffer;
    const body=at+27+bytes[at+26];if(body>bytes.length)return buffer;let end=body;
    for(let i=at+27;i<body;i++)end+=bytes[i];if(end>bytes.length)return buffer;
    const serial=view.getUint32(at+14,true);serials.add(serial);
    if((bytes[at+5]&2)&&[1,118,111,114,98,105,115].every((n,i)=>bytes[body+i]===n))vorbis.add(serial);
    pages.push({serial,start:at,end});at=end;
  }
  if(vorbis.size!==1||serials.size<2)return buffer;
  const chosen=vorbis.values().next().value,selected=pages.filter(p=>p.serial===chosen),result=new Uint8Array(selected.reduce((n,p)=>n+p.end-p.start,0));let offset=0;
  for(const p of selected){result.set(bytes.subarray(p.start,p.end),offset);offset+=p.end-p.start;}
  return result.buffer;
}
// FL stores some .wav files as RIFF-wrapped Ogg Vorbis (e.g. Jung Ride).
// Extract the exact Ogg data chunk before Web Audio inspects the codec.
export function browserAudio(buffer) {
  const bytes=new Uint8Array(buffer),view=new DataView(buffer);
  const text=(at,n)=>String.fromCharCode(...bytes.subarray(at,at+n));
  if(bytes.length<12||text(0,4)!=='RIFF'||text(8,4)!=='WAVE')return {buffer:text(0,4)==='OggS'?vorbisAudioStream(buffer):buffer,type:text(0,4)==='OggS'?'audio/ogg':null,unwrapped:false};
  const end=view.getUint32(4,true)+8;
  if(end>bytes.length)throw new Error('Обрезанный WAV: RIFF выходит за конец файла.');
  let at=12,tag=null,payload=null;
  while(at+8<=end) {
    const kind=text(at,4),size=view.getUint32(at+4,true),start=at+8,stop=start+size;
    if(stop>end)throw new Error('Обрезанный WAV chunk.');
    if(kind==='fmt '&&size>=2)tag=view.getUint16(start,true);
    if(kind==='data')payload=buffer.slice(start,stop);
    at=stop+(size&1);
  }
  if([0x674f,0x6750,0x6751,0x676f,0x6770,0x6771].includes(tag)&&payload) {
    const p=new Uint8Array(payload);
    if(p.length>=4&&String.fromCharCode(...p.subarray(0,4))==='OggS')return {buffer:vorbisAudioStream(payload),type:'audio/ogg',unwrapped:true};
  }
  return {buffer,type:'audio/wav',unwrapped:false};
}
