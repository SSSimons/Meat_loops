// Audio strings are immutable: keep references instead of copying Base64 on
// every note edit. JSON history contains only the editable project metadata.
export function captureHistory(project){
  const media=project.channels.map(c=>c.sampleData||null);
  const metadata={...project,channels:project.channels.map(c=>({...c,sampleData:null}))};
  return {json:JSON.stringify(metadata),media};
}
export function restoreHistory(entry){
  const project=JSON.parse(entry.json);
  project.channels.forEach((c,i)=>{c.sampleData=entry.media[i];});return project;
}
export function trimHistory(undo,redo){
  const size=()=>{
    let bytes=0;const media=new Set();
    for(const entry of [...undo,...redo]){bytes+=entry.json.length*2;for(const src of entry.media)if(src)media.add(src);}
    for(const src of media)bytes+=src.length*2;return bytes;
  };
  while(undo.length+redo.length>40||size()>128*1024*1024){
    if(undo.length)undo.shift();else if(redo.length)redo.shift();else break;
  }
}
