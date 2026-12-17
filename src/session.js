import {identity,cleanBrief,cleanSession,validateAnchor,chapterStatus} from './evidence.js'
import {validateActionPlan} from './canvasActions.js'

// Explicit snapshots, never a transcript recorder. Old handoffs do not need
// a migration; absence of session data is the original private default.
export const emptySession = () => ({version:1,entries:[],decisions:[]})
export const hasSession = session => Boolean(session?.entries?.length || session?.decisions?.length || session?.cursor)

export function referencesFor(repo,steps) {
  const refs=[],seen=new Set()
  for (const ref of steps || []) {
    if (refs.length===12) break
    if (!validateAnchor(repo,ref)) continue
    const key=JSON.stringify([ref.id,ref.line])
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({id:ref.id,line:ref.line,hash:repo.nodes.find(n=>n.id===ref.id).hash})
  }
  return refs
}

export function summarize(repo,result,actionPlan) {
  const references=referencesFor(repo,result?.steps)
  const question=String(result?.question || '').slice(0,1000)
  const origin=/model|agent|bedrock|ergo/i.test(result?.kind || '') ? 'model' :
    references.length ? 'static' : 'manual'
  const path=references.slice(0,5).map(r=>r.id+':'+r.line).join(' → ')
  const summary=path ? (origin==='model'?'Reviewed interpretation: ':'Investigated: ')+path+
    (references.length>5 ? ' (+'+(references.length-5)+' more)' : '') :
    actionPlan ? 'Canvas walkthrough · '+actionPlan.actions.length+' actions' : ''
  return {origin,question,summary:summary.slice(0,1200),references,...(actionPlan?{plan:validateActionPlan(repo,actionPlan)}:{})}
}

// Reconstruct a grounded fallback for a saved static investigation. There
// are no made-up dependency edges or model calls, even on a cold start.
export function replayPlan(repo,entry) {
  const {entries:[record]}=cleanSession(repo,{...emptySession(),entries:[entry]})
  if(record.plan) return record.plan
  if(!record.references.length)return null
  const actions=record.references.flatMap(({id,line})=>[
    {type:'focus',id},{type:'openSource',id,line}
  ])
  return validateActionPlan(repo,{revision:repo.revision,commit:repo.commit||null,actions})
}

export function currentMemory(repo,book) {
  // Never recall a stale book on the strength of a path or short revision.
  const key=identity(repo)
  if(!book || Object.entries(key).some(([k,v])=>book[k]!==v))return null
  const session=cleanSession(repo,book.session || emptySession())
  const brief=cleanBrief(book.brief,repo)
  const decisions=[...(brief.confirmed?[brief]:[]),...session.decisions].map(d=>({...d,references:d.references||[]}))
  const patterns=[
    ...session.entries.filter(entry=>entry.references.length).map(({time,origin,question,summary,references})=>
      ({time,origin,question,summary,references})),
    ...decisions.filter(note=>note.references.length).map(note=>({
      origin:'decision',time:note.confirmedAt,question:note.title,
      summary:[note.title,note.why].filter(Boolean).join(': ').slice(0,1200),references:note.references
    }))
  ]
  return {...key,decisions,patterns,summary:session.entries.slice(0,3).map(e=>e.summary).join('\n').slice(0,2400)}
}

export function freshness(repo,brief) {
  if(!brief.references?.length)return 'No file citations · review in context'
  const states=brief.references.map(ref=>chapterStatus(repo,ref))
  if(states.some(state=>state==='Removed or moved'))return 'Needs review · a cited file moved or was removed'
  if(states.some(state=>state!=='File unchanged'))return 'Needs review · cited source changed'
  return 'Cited files unchanged · earlier revision'
}

export function withSession(book,value) {
  const {session,...base}=book
  return hasSession(value)?{...base,session:value}:base
}

export function withoutSession(book) {
  return withSession(book,null)
}
