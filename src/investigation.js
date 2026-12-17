const ignore=new Set(['with','what','from','where','when','this','that','into','which','does','have','should','will','would','could','about','between','their','there','after','before','using','change','file','show','your','the','and','for','why','how','are','can'])
export function rank(repo,question){
  const terms=[...new Set(question.toLowerCase().match(/[\w]{3,}/g)||[])].filter(t=>!ignore.has(t)).slice(0,10)
  // Voice excerpt reviews start with an empty question. There is nothing
  // to rank, so don't lowercase the full repository before opening them.
  if(!terms.length)return []
  const scores=repo.nodes.map(n=>{
    const path=n.id.toLowerCase(),text=repo.files[n.id].toLowerCase()
    let score=0,line=1,best=0
    const hits=[]
    for(const term of terms){
      const symbol=n.symbols.find(s=>s.name.toLowerCase().includes(term))
      const index=text.indexOf(term)
      const points=(path.includes(term)?8:0)+(symbol?6:0)+(index>=0?1:0)
      if(!points)continue
      hits.push(term)
      score+=points
      if(points>best){
        line=symbol?.line||(index<0?1:text.slice(0,index).split('\n').length)
        best=points
      }
    }
    return {id:n.id,score,line,hits}
  })
  return scores.filter(s=>s.score).sort((a,b)=>b.score-a.score).slice(0,8)
}
export function sensitive(text) {
  return /-----BEGIN [A-Z ]*PRIVATE KEY|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:api[_-]?key|password|secret(?:_access_key)?|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["'][^"'\n]{2,}["']|(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_-]{18,}|Bearer\s+[\w./+=-]{10,}/i.test(text)
}
export function evidence(repo,id,line,question,selected=[]){
  const candidates=[{id,line},...selected.map(id=>({id,line:1}))]
  for(const e of repo.edges){
    if(e.source===id)candidates.push({id:e.target,line:1})
    if(e.target===id)candidates.push({id:e.source,line:e.line})
  }
  const ranked=rank(repo,question)
  const packs=[],seen=new Set()
  for(const target of [...candidates.slice(0,selected.length+1),...ranked.slice(0,3),...candidates.slice(selected.length+1)]){
    if(!Object.hasOwn(repo.files,target.id)||seen.has(target.id)||packs.length>=6)continue
    seen.add(target.id)
    const start=Math.max(0,target.line-6)
    const lines=repo.files[target.id].split('\n').slice(start,start+18)
    const text=lines.map((s,i)=>(i+start+1)+' '+s.slice(0,100)).join('\n')
    if(sensitive(target.id+'\n'+lines.join('\n')))continue
    const pack={key:'E'+(packs.length+1),id:target.id,line:target.line,text}
    if(new TextEncoder().encode(JSON.stringify([...packs,pack])).length<=15500)packs.push(pack)
  }
  return packs
}
export function validateAnswer(answer,packs){
  const result=JSON.parse(answer)
  if(!Array.isArray(result.steps)||!result.steps.length||result.steps.length>6)throw Error('Expected a cited walkthrough.')
  return result.steps.map(step=>{
    const pack=packs.find(p=>p.key===step.evidence)
    if(!pack||typeof step.caption!=='string'||!step.caption.trim()||step.caption.length>1200||!['static','hypothesis'].includes(step.label)) throw Error('Unverified evidence reference.')
    return {id:pack.id,line:pack.line,caption:step.caption,label:step.label}
  })
}
