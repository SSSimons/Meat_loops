import {sampleReferences} from './sampler.js';
// Only rebind to files already in this visitor's own/shared library.
export async function recoverProjectSamples(project,{fetcher=globalThis.fetch,isCurrent=()=>true,ids=null}={}){
  const sources=sampleReferences(project),used=new Set((project.channels||[]).map(c=>c.id));let spare=65535;
  const requests=sources.filter(({owner,sample:c})=>!c.sampleData&&
    (ids?ids.has(owner.id):!c.sample?.url)&&(c.samplePath||c.sample?.name)).map(row=>{
      if(row.sample===row.owner)return {...row,id:row.owner.id};
      while(used.has(spare))spare--;const id=spare--;used.add(id);return {...row,id};
    });
  if(!requests.length)return 0;
  try{
    let resolved=0;
    for(let at=0;at<requests.length;at+=1024){
    if(!isCurrent())return resolved;const batch=requests.slice(at,at+1024);
    const response=await fetcher('/api/samples/resolve',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({samples:batch.map(({id,sample:c})=>({id,reference:c.samplePath||c.sample.name}))})});
    if(!response.ok)return 0;
    const result=await response.json();if(!isCurrent()||!Array.isArray(result.samples))return 0;
    const byId=new Map(batch.map(c=>[c.id,c.sample]));
    for(const row of result.samples){const channel=byId.get(row.id),sample=row.sample;
      if(!channel||!sample?.resolved||typeof sample.url!=='string'||!/^\/api\/asset\/[a-f0-9]{24}$/.test(sample.url))continue;
      channel.sample=sample;resolved++;
    }
    }
    if(resolved&&project.report){
      const source=sources.filter(({sample:c})=>c.samplePath||c.sample?.name);
      const missing=source.filter(({sample:c})=>!c.sampleData&&!c.sample?.resolved);
      project.report.samples={resolved:source.length-missing.length,missing:missing.length,missingNames:missing.map(c=>c.name)};
      if(!missing.length&&Array.isArray(project.report.warnings))project.report.warnings=project.report.warnings.filter(w=>!w.startsWith('Не найдены сэмплы:'));
    }
    return resolved;
  }catch{return 0;}
}
