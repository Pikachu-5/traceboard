// Only reviewed anchors may leave the server. An edge is disclosed by key, not by
// path, and only if both endpoints and the source reference are in the preview.
export function reviewedLinks(repo,packs) {
  const byId=new Map(packs.map(p=>[p.id,p]))
  const edges=[],seen=new Set()
  for (const e of repo.edges) {
    const from=byId.get(e.source),to=byId.get(e.target)
    if (!from||!to||from===to) continue
    const start=Math.max(1,from.line-5)
    if (e.line<start||e.line>=start+18) continue
    const identity=from.key+':'+to.key
    if (seen.has(identity)) continue
    seen.add(identity)
    edges.push({from:from.key,to:to.key,line:e.line,kind:e.kind==='import'?'import':e.kind==='reference'?'reference':'inferred'})
  }
  return edges
}

// A decision is historical intent, not proof that code behaves as intended.
// Never revive stale, unconfirmed or unanchored cross-project memory here.
export function matchingDecisions(repo,memory,question,focus) {
  if (!memory || !Array.isArray(memory.decisions) || memory.name!==repo.name || !repo.digest ||
      memory.digest!==repo.digest || memory.revision!==repo.revision ||
      (memory.commit??null)!==(repo.commit??null)) return []
  const terms=new Set((question.toLowerCase().match(/[\p{L}\d_]{3,}/gu)||[])
    .filter(s=>!['why','our','the','how','are','was','did','not','what','using','and','can','chosen','decide','decision'].includes(s)).slice(0,12))
  const recall=/\b(?:why|decid\w*|chose|choos\w*|agreed|decision\w*|rationale|reject\w*|alternatives?|remember|yesterday|previously)\b/i.test(question)
  const nodes=new Map(repo.nodes.map(n=>[n.id,n]))
  return memory.decisions.flatMap(note=>{
    if (note?.confirmed!==true || !note.author?.trim() || !Array.isArray(note.references) ||
        !note.references.every(r=>{
          const n=nodes.get(r?.id)
          return n&&n.hash&&n.hash===r.hash&&Number.isSafeInteger(r.line)&&r.line>=1&&r.line<=n.lines
        })) return []
    const title=String(note.title||'').slice(0,240),why=String(note.why||'').slice(0,1000)
    const alternatives=String(note.alternatives||'').slice(0,500)
    if (!title.trim()||!why.trim()) return []
    const summary=[title,why,alternatives].join(' ').toLowerCase()
    const matches=[...terms].filter(t=>summary.includes(t))
    const selected=Boolean(focus&&note.references.some(r=>r.id===focus))
    if (!selected&&!matches.length&&!(recall&&!terms.size)) return []
    return [{title,why,alternatives,author:String(note.author||'').slice(0,120),references:note.references,
      reason:selected?'Cites the selected file':matches.length?'Matches: '+matches.join(', '):'Recent confirmed decision',
      score:matches.length+(selected?1:0)}]
  }).sort((a,b)=>b.score-a.score).slice(0,3)
}

export function disclosure({title,why,alternatives}) {
  // Never implicitly include author, paths, private references or other notes.
  return {title,why,alternatives}
}
