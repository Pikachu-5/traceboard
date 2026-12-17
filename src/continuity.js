// Continuity suggestions are derived locally. They never create a model or
// network request and cannot restore, change, or share another revision.
const terms = value => String(value||'').toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu)||[]
const common=new Set(['where','what','which','when','this','that','from','into','does','have','with','there','please','show','work','about','could','would','should','remember','explain','source','inspect','investigated','reviewed'])
const words = value => [...new Set(terms(value).filter(term=>!common.has(term)))].slice(0,16)

export const quietContinuity = () => ({notes:false,changes:false,dismissed:[]})
export function dismissContinuity(state,key) {
  return {...state,dismissed:[...state.dismissed.filter(x=>x!==key),key].slice(-120)}
}

export function revisionNotice(repo,focus) {
  const changes=Array.isArray(repo?.delta)?repo.delta.filter(item=>item&&typeof item.id==='string'):[]
  if(!repo?.revision||!changes.length)return null
  const active=focus&&changes.find(item=>item.id===focus||item.from===focus)
  const listed=changes.slice(0,4).map(item=>({kind:item.kind,id:item.id,from:item.from}))
  const identity=JSON.stringify([repo.name,repo.digest||repo.revision,repo.commit||null,
    changes.length,listed.map(x=>[x.kind,x.id,x.from||null])])
  return {key:'change:'+identity,total:changes.length,active,listed,
    why:'Traceboard compared the indexed files with the previous loaded revision. Earlier notes remain tied to their own snapshot.'}
}

export function recallPatterns(repo,memory,{focus,question}={}) {
  if(!repo?.digest||!memory||['name','revision','digest','commit'].some(k=>(repo[k]??null)!==(memory[k]??null)))return []
  const nodes=new Map(repo.nodes.map(n=>[n.id,n]))
  const keys=words(question)
  return (Array.isArray(memory.patterns)?memory.patterns:[]).flatMap(entry=>{
    if(!entry||!Array.isArray(entry.references)||!entry.references.length||
       typeof entry.summary!=='string'||!entry.summary.trim())return []
    if(!entry.references.every(ref=>{
      const node=nodes.get(ref?.id)
      return node?.hash&&ref.hash===node.hash&&Number.isSafeInteger(ref.line)&&ref.line>=1&&ref.line<=node.lines
    }))return []
    const content=new Set(words(entry.summary+' '+entry.question+' '+entry.references.map(x=>x.id).join(' ')))
    const matches=keys.filter(k=>content.has(k))
    const focused=Boolean(focus&&entry.references.some(ref=>ref.id===focus))
    if(!focused&&!matches.length)return []
    const key=JSON.stringify([repo.name,repo.digest,repo.commit||null,entry.origin,
      entry.references.map(x=>[x.id,x.line]),entry.time||null])
    return [{key:'recall:'+key,entry,score:matches.length+(focused?2:0),
      why:focused?'You selected a file cited in this saved note.':'Shares these terms with your question: '+matches.join(', ')+'.'}]
  }).sort((a,b)=>b.score-a.score).slice(0,3)
}
