import {sensitive} from './investigation.js'

const LIMIT=16, storageKey='traceboard.learning.v1'
// Never persist a hosted identity in a shared browser: an authenticated subject
// is not available to this component. A hosted workspace lives only in its tab.
export function learningScope(repo){
  return JSON.stringify([repo.connector||null,repo.access||null,repo.name,repo.scope||'',repo.mode||'',repo.revision,repo.digest,repo.commit||null,repo.hosted?repo.snapshotId:null])
}
export const canPersist=repo=>repo.hosted===false&&!!repo.digest
export const cleanText=text=>typeof text==='string'&&text.trim().length>0&&text.length<=240&&!sensitive(text)&&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)&&
  !/(?:https?:\/\/|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\s)(?:[a-z]:\\|\/home\/|\/Users\/)|`{1,3}|\b(?:AKIA|ASIA|eyJ)[\w-]{12,}|\b[A-Za-z0-9+/_=-]{45,}\b|\b(?:secret|password|token|api[_-]?key)\s*[:=])/i.test(text)
export function validFact(repo,row){
  return !!row&&cleanText(row.text)&&typeof row.id==='string'&&!sensitive(row.id)&&Object.hasOwn(repo.files,row.id)&&Number.isSafeInteger(row.line)&&row.line>0&&row.line<=repo.files[row.id].split('\n').length
}
const minimal=({text,id,line})=>({text:text.trim(),id,line})
export function checkedFacts(repo,wire,packs,steps){
  if(wire?.provenance?.provider!=='bedrock'||wire.digest!==repo.digest||wire.revision!==repo.revision||(wire.commit??null)!==(repo.commit??null)||!Array.isArray(wire.learningFacts))return []
  return wire.learningFacts.slice(0,3).filter(f=>validFact(repo,f)&&steps.some(s=>s.label==='static'&&s.id===f.id&&s.line===f.line)&&
    packs.some(p=>p.id===f.id&&p.text.split('\n').some(l=>l.startsWith(f.line+' ')))).map(minimal)
}
export function mergeFacts(old,added){
  const map=new Map()
  for(const f of [...old,...added]){const k=JSON.stringify([f.id,f.line,f.text.toLowerCase()]);map.delete(k);map.set(k,minimal(f))}
  return [...map.values()].slice(-LIMIT)
}
function rows(storage){try{const raw=storage?.getItem(storageKey);if(!raw||raw.length>200000)return [];const data=JSON.parse(raw);return Array.isArray(data)?data.slice(-8):[]}catch{return []}}
export function loadLearning(repo,storage){
  const key=learningScope(repo),r=canPersist(repo)?rows(storage).find(row=>row?.key===key):null
  return {enabled:r?.enabled!==false,facts:r?.enabled!==false&&Array.isArray(r?.facts)?r.facts.filter(f=>validFact(repo,f)).slice(-LIMIT).map(minimal):[]}
}
export function saveLearning(repo,data,storage){
  if(!canPersist(repo)||!storage)return false
  const key=learningScope(repo),v=rows(storage).filter(r=>r?.key!==key)
  try{storage.setItem(storageKey,JSON.stringify([...v,{key,enabled:data.enabled===true,facts:data.enabled?data.facts.filter(f=>validFact(repo,f)).slice(-LIMIT).map(minimal):[]}].slice(-8)));return true}catch{return false}
}
export function compatibleFacts(facts,packs){
  const newest=new Map()
  for(const f of facts)if(packs.some(p=>p.id===f.id&&p.text.split('\n').some(s=>s.startsWith(f.line+' ')))){
    const key=JSON.stringify([f.id,f.line]);newest.delete(key);newest.set(key,f)
  }
  return [...newest.values()].slice(-4).map(minimal)
}
export function entryAnchor(repo){
  const nodes=repo.nodes.filter(n=>Object.hasOwn(repo.files,n.id))
  const priority=n=> /(^|\/)(main|app|server|index|__main__|program|application)\.(?:[mc]?[jt]sx?|py|rs|go|java|kt|cs|cpp|cc|c)$/i.test(n.id)?0:/^readme(?:\.md)?$/i.test(n.id)?1:n.role==='entry'?2:3
  const ranked=nodes.filter(n=>!/(^|\/)(tests?|examples?|docs|fixtures?)\//i.test(n.id)).sort((a,b)=>priority(a)-priority(b)||a.id.split('/').length-b.id.split('/').length||a.id.localeCompare(b.id))
  const id=(ranked[0]&&priority(ranked[0])<3?ranked[0].id:null)||repo.suggestions?.find(s=>Object.hasOwn(repo.files,s.id))?.id||ranked[0]?.id||nodes[0]?.id
  if(!id)return null
  const edge=repo.edges.find(e=>e.source===id&&Object.hasOwn(repo.files,e.target))||repo.edges.find(e=>e.target===id&&Object.hasOwn(repo.files,e.source))
  return {id,line:edge?.source===id&&edge.line>0?edge.line:1,neighbors:edge?[edge.source===id?edge.target:edge.source]:[]}
}
