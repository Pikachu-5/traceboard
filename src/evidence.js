export function changes(previous,next){
  if(!previous||previous.name!==next.name) return []
  const paths=new Set([...Object.keys(previous.files),...Object.keys(next.files)])
  return [...paths].filter(id=>previous.files[id]!==next.files[id]).map(id=>({
    id,kind:!Object.hasOwn(next.files,id)?'Deleted':!Object.hasOwn(previous.files,id)?'Added':'Changed'
  }))
}
export function validateAnchor(repo,a){
  const n=repo.nodes.find(n=>n.id===a?.id)
  return Boolean(n&&Number.isInteger(a.line)&&a.line>=1&&a.line<=repo.files[n.id].split('\n').length)
}
export function handoff(repo,data){
  if(data.version!==1||data.type!=='handoff'||data.revision!==repo.revision||data.name!==repo.name) throw Error('This handoff belongs to another snapshot. Reopen the original source.')
  if(!Array.isArray(data.steps)||!data.steps.length||data.steps.length>100) throw Error('Expected 1–100 steps.')
  return data.steps.map(s=>{
    if(!validateAnchor(repo,s)||typeof s.caption!=='string'||s.caption.length>1500) throw Error('Invalid chapter or missing source.')
    return {id:s.id,line:s.line,caption:s.caption}
  })
}
export function trace(repo,data){
  const keys=['origin','runId','scenario','patchHash','harnessHash','imageDigest','fixtureDigest','adapter','limits','seed']
  if(data.version!==1||data.type!=='trace'||data.revision!==repo.revision||!keys.every(k=>typeof data[k]==='string'&&data[k].length>0&&data[k].length<=200)) throw Error('Check the trace version, revision, provenance and run settings.')
  if(!Array.isArray(data.events)||!data.events.length||data.events.length>2000) throw Error('Expected 1–2,000 events.')
  const last=new Map(),seen=new Set()
  let gap=false
  const events=data.events.map(e=>{
    if(!['eventId','worker','kind','request','symbol'].every(k=>typeof e[k]==='string'&&e[k].length>0)||seen.has(e.eventId)||!Number.isSafeInteger(e.sequence)||e.sequence<1||typeof e.summary!=='string') throw Error('Invalid or duplicate event.')
    seen.add(e.eventId)
    const prev=last.get(e.worker)||0
    if(e.sequence<=prev) throw Error('Out-of-order worker sequence.')
    if(e.sequence!==prev+1) gap=true
    last.set(e.worker,e.sequence)
    return {...e,mapped:validateAnchor(repo,e)}
  })
  return {...data,events,gap}
}
export function compare(a,b){
  if(a.runId===b.runId) throw Error('Choose two distinct runs.')
  for(const key of ['revision','scenario','harnessHash','imageDigest','fixtureDigest','adapter','limits','seed']){
    if(a[key]!==b[key]) throw Error('Incompatible runs — different '+key)
  }
  function index(run){
    const counts=new Map()
    return new Map(run.events.map(e=>{
      const key=JSON.stringify([e.request,e.symbol,e.kind])
      counts.set(key,(counts.get(key)||0)+1)
      return [key+counts.get(key),e]
    }))
  }
  const left=index(a),right=index(b)
  return [...new Set([...left.keys(),...right.keys()])].map(key=>[left.get(key),right.get(key)]).filter(([x,y])=>!x||!y||x.summary!==y.summary)
}
export function download(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain'}))
  const a=document.createElement('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
