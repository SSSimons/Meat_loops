// Read XML and bounded WAV entries in memory only. Never resolve
// filenames on disk, or fetch external references from a supplied project.
const MAX_XML=16*1024*1024, MAX_META=256*1024, MAX_ARCHIVE=64*1024*1024;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const table=Uint32Array.from({length:256},(_,c)=>{
  for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  return c;
});
function updateCrc(c,bytes){
  for(const b of bytes)c=(c>>>8)^table[(c^b)&255];
  return c;
}
function crc32(bytes){
  return (updateCrc(0xffffffff,bytes)^0xffffffff)>>>0;
}
function check(valid){if(!valid)throw new Error('DAWproject · ZIP');}
function header(size,signature){
  const v=new DataView(new ArrayBuffer(size));
  v.setUint32(0,signature,true);
  return v;
}

export function packDocuments(project,metadata,media=new Map()){
  const entries=[['project.xml',project,MAX_XML],['metadata.xml',metadata,MAX_META]];
  for(const [path,data] of media){
    check(/^audio\/[0-9]+\.wav$/.test(path)&&data instanceof Uint8Array);
    entries.push([path,data,40*1024*1024]);
  }
  return packEntries(entries);
}

export function packEntries(entries){
  const local=[],central=[],seen=new Set();
  let offset=0,indexSize=0;
  check(entries.length>0&&entries.length<=8192);
  for(const [name,xml,limit] of entries){
    check(name.length<=512&&!/[\\:\x00-\x1f]/.test(name)&&!name.split('/').some(s=>!s||s==='.'||s==='..'));
    check(!seen.has(name.toLowerCase()));seen.add(name.toLowerCase());
    const filename=encoder.encode(name),data=typeof xml==='string'?encoder.encode(xml):xml,crc=crc32(data);
    check(data.length<=limit);
    const file=header(30,0x04034b50),index=header(46,0x02014b50);
    file.setUint16(4,20,true);
    file.setUint16(6,0x800,true);
    file.setUint16(12,33,true); // 1980-01-01
    file.setUint32(14,crc,true);
    file.setUint32(18,data.length,true);
    file.setUint32(22,data.length,true);
    file.setUint16(26,filename.length,true);
    index.setUint16(4,20,true);
    new Uint8Array(index.buffer,6,26).set(new Uint8Array(file.buffer,4));
    index.setUint32(42,offset,true);
    local.push(file,filename,data);
    central.push(index,filename);
    offset+=file.byteLength+filename.length+data.length;
    indexSize+=index.byteLength+filename.length;
  }
  const end=header(22,0x06054b50);
  check(offset+indexSize+22<=MAX_ARCHIVE);
  end.setUint16(8,entries.length,true);
  end.setUint16(10,entries.length,true);
  end.setUint32(12,indexSize,true);
  end.setUint32(16,offset,true);
  return new Blob([...local,...central,end],{type:'application/zip'});
}

async function unpack(input,size,method){
  if(method===0){check(input.length===size);return input;}
  check(method===8);
  const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out=new Uint8Array(size);
  let pos=0;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      check(pos+value.length<=size);
      out.set(value,pos);pos+=value.length;
    }
  }finally{await reader.cancel();}
  check(pos===size);
  return out;
}

export async function readDocuments(buffer){
  check(buffer.byteLength<=MAX_ARCHIVE);
  const bytes=new Uint8Array(buffer),v=new DataView(bytes.buffer);
  const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
  const min=Math.max(0,bytes.length-65557);
  let end=bytes.length-22;
  while(end>=min&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length))end--;
  check(end>=min&&u32(end+4)===0&&u16(end+8)===u16(end+10));
  const count=u16(end+10),directory=u32(end+16),docs=new Map();
  check(count<=8192&&directory+u32(end+12)===end);
  const media=new Map();let total=0;
  let pos=directory;
  for(let i=0;i<count;i++){
    check(pos+46<=end&&u32(pos)===0x02014b50);
    const len=u16(pos+28),next=pos+46+len+u16(pos+30)+u16(pos+32);
    check(next<=end);
    const raw=bytes.subarray(pos+46,pos+46+len);
    const name=len<=512?new TextDecoder().decode(raw):'';
    const audio=/\.wav$/i.test(name)&&!name.startsWith('/')&&!/[\\:\x00]/.test(name)&&!name.split('/').includes('..');
    if(audio||name==='project.xml'||name==='metadata.xml'){
      const offset=u32(pos+42),method=u16(pos+10),packed=u32(pos+20),size=u32(pos+24);
      check(!docs.has(name)&&!media.has(name)&&!(u16(pos+8)&1));
      if(audio){total+=size;check(total<=40*1024*1024&&media.size<512);}
      else check(size<=(name==='project.xml'?MAX_XML:MAX_META));
      check(offset+30<=directory&&u32(offset)===0x04034b50&&u16(offset+8)===method&&u16(offset+6)===u16(pos+8));
      check(u16(offset+26)===len&&raw.every((value,j)=>bytes[offset+30+j]===value));
      const start=offset+30+len+u16(offset+28);
      check(start+packed<=directory);
      const data=await unpack(bytes.subarray(start,start+packed),size,method);
      check(crc32(data)===u32(pos+16));
      if(audio)media.set(name,data);else docs.set(name,decoder.decode(data));
    }
    pos=next;
  }
  check(pos===end&&docs.has('project.xml'));
  return {project:docs.get('project.xml'),metadata:docs.get('metadata.xml'),...(media.size?{media}:{})};
}

// Write large stored WAVs directly into the temporary ZIP. Keep only the
// central directory in memory. A data descriptor follows each streamed file.
export function streamWavArchive(writer){
  const central=[];
  let offset=0,indexSize=0,count=0;
  const guard=n=>{if(n>=0xffffffff)throw new Error('ZIP · < 4 GiB');};
  async function write(data){
    await writer.write(data);
    offset+=data.byteLength;
  }
  async function append(label,file){
    const stem=String(label||'Audio').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,120);
    const name=encoder.encode(String(++count).padStart(3,'0')+' - '+stem+'.wav');
    if(count>512||!Number.isSafeInteger(file.size)||file.size<44)throw new Error('WAV · ZIP');
    const local=header(30,0x04034b50),index=header(46,0x02014b50);
    indexSize+=46+name.length;
    guard(offset+30+name.length+file.size+16+indexSize+22);
    local.setUint16(4,20,true);local.setUint16(6,0x808,true);
    local.setUint16(12,33,true);local.setUint16(26,name.length,true);
    index.setUint16(4,20,true);
    new Uint8Array(index.buffer,6,26).set(new Uint8Array(local.buffer,4));
    index.setUint32(42,offset,true);
    await write(local);await write(name);
    let crc=0xffffffff;
    for(let i=0;i<file.size;i+=1048576){
      const bytes=new Uint8Array(await file.slice(i,i+1048576).arrayBuffer());
      if(bytes.length!==Math.min(1048576,file.size-i))throw new Error('WAV · EOF');
      crc=updateCrc(crc,bytes);await write(bytes);
    }
    const desc=header(16,0x08074b50);
    desc.setUint32(4,(crc^0xffffffff)>>>0,true);
    desc.setUint32(8,file.size,true);desc.setUint32(12,file.size,true);
    new Uint8Array(index.buffer,16,12).set(new Uint8Array(desc.buffer,4));
    await write(desc);central.push(index,name);
  }
  async function finish(){
    if(!count)throw new Error('ZIP · 0 WAV');
    const end=header(22,0x06054b50);
    end.setUint16(8,count,true);end.setUint16(10,count,true);
    end.setUint32(12,indexSize,true);end.setUint32(16,offset,true);
    for(const block of central)await write(block);
    await write(end);await writer.close();
    return offset;
  }
  return {append,finish};
}
