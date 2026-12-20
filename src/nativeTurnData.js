import {compatibleFacts} from './repoLearning.js'
import {evidence,sensitive} from './investigation.js'
import {reviewedLinks} from './agentContext.js'
import {validateActionPlan,actionTargets} from './canvasActions.js'

export function pinOf(repo) {
  return {snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null}
}
// Local orientation uses the direct link cited in the starter reply. A wider
// index search may have found additional matches outside this reading path.
export function starterPlan(repo,first,neighbor){
  const actions=[neighbor?
    {type:'highlight',ids:[first.id,neighbor],text:'Start with the two files cited below.'}:
    {type:'focus',id:first.id,text:'Begin at the first cited source line.'}]
  if(neighbor)actions.push(
    {type:'trace',ids:[first.id,neighbor],text:'Follow the indexed connection between these files.'},
    {type:'highlight',ids:[first.id,neighbor],text:'Open either citation to read the code.'}
  )
  return validateActionPlan(repo,{revision:repo.revision,...(repo.digest?{digest:repo.digest}:{}),commit:repo.commit||null,actions})
}

export function prepareExcerpts(repo,focus,selected,question) {
  if(sensitive(question))throw Error('Remove possible credentials before sending this question to the model.')
  const first=focus?.id&&Object.hasOwn(repo.files,focus.id)?focus:null
  let packs=evidence(repo,first?.id,first?.line||1,question,selected)
  if(first&&packs[0]?.id!==first.id)throw Error('This selection cannot be shared safely. Use the source index or change your selection.')
  if(!packs.length&&!first)packs=evidence(repo,repo.suggestions?.[0]?.id||repo.nodes[0]?.id,1,question,selected)
  if(!packs.length)throw Error('No shareable source lines. Choose another file or use the source index.')
  return packs
}
export function boardKeys(packs,focus,selection){
  const keys=new Map(packs.map(p=>[p.id,p.key]))
  return {focus:keys.get(focus?.id)||null,selected:[...new Set(selection.map(id=>keys.get(id)).filter(Boolean))].slice(0,6)}
}
export function previousMessages(turns) {
  return turns.filter(t=>t.status==='done').slice(-2).flatMap(t=>[
    {role:'user',text:t.ask.slice(0,1200)},
    {role:'assistant',text:((t.model?'':'[Source index, not AI] ')+t.text).slice(0,1200)}
  ]).filter(m=>m.text.trim())
}
export function approvedBody(repo,review){
  const {question,packs,history,includeHistory,focus,selection}=review
  if(sensitive(question)||packs.some(p=>sensitive(p.id+'\n'+p.text)))throw Error('Review the question and source lines again.')
  const board=boardKeys(packs,focus,selection)
  const hasBoard=board.focus||board.selected.length
  const sentHistory=includeHistory?history:[]
  if(sentHistory.some(m=>sensitive(m.text)))throw Error('The selected conversation contains possible credentials.')
  const facts=review.includeLearning?compatibleFacts(review.facts||[],packs):[]
  return {...pinOf(repo),turnMode:review.handoff?'handoff':'canvas',...(review.orientation?{orientation:true}:{}),
    ...(!review.handoff&&review.styles?.length?{styleConsent:true,stylePreferences:review.styles}:{}),
    ...(facts.length?{learningContext:facts,learningConsent:true}:{}),consent:true,requestId:crypto.randomUUID(),question,context:JSON.stringify(packs),
    linksConsent:!!review.includeLinks&&reviewedLinks(repo,packs).length>0,...(hasBoard?{board,boardConsent:true}:{}),
    ...(sentHistory.length?{history:sentHistory,historyConsent:true}:{})}
}
export function readReply(repo,wire,model,packs=[]){
  if(!wire||wire.revision!=null&&wire.revision!==repo.revision||wire.digest!=null&&wire.digest!==repo.digest||
      wire.commit!=null&&wire.commit!==(repo.commit??null))throw Error('This reply does not belong to the open revision.')
  if(!Array.isArray(wire.steps)||wire.steps.length>40)throw Error('Unexpected source evidence.')
  const cited=new Map(packs.map(p=>[p.id,new Set(p.text.split('\n').map(l=>Number(l.split(' ',1)[0])))]))
  const steps=wire.steps.map(s=>{
    if(!s||!Object.hasOwn(repo.files,s.id)||!Number.isSafeInteger(s.line)||s.line<1||
      s.line>repo.files[s.id].split('\n').length||typeof s.caption!=='string'||!s.caption.trim()||
      !['static','hypothesis'].includes(s.label)||model&&!cited.get(s.id)?.has(s.line))throw Error('The response cited a line outside the available evidence.')
    return {id:s.id,line:s.line,label:s.label,caption:s.caption.slice(0,1200)}
  })
  const replyKind=model?wire.replyKind:'index'
  if(model&&(!['answer','clarify','suggestChange'].includes(replyKind)||typeof wire.text!=='string'||!wire.text.trim())||
     (!model||replyKind!=='clarify')&&!steps.length)throw Error('The response did not include a usable answer or source evidence.')
  const plan=wire.plan?validateActionPlan(repo,wire.plan):null
  if(model&&plan?.actions.some(a=>actionTargets(a).some(id=>!cited.has(id))))throw Error('An action targeted source outside the review.')
  const noMatch=wire.gaps?.some(g=>g.startsWith('No lexical match'))
  const text=model?wire.text.slice(0,5000):noMatch?'No direct match in the index. These lines are starting points, not an answer.':
    (steps.find(s=>s.label==='static'&&/ (imports|references) /.test(s.caption))?.caption||steps[0].caption)
  return {model,replyKind,text,steps,plan,kind:model?'Model interpretation':'Static investigation'}
}

// Handoff limits apply to the serialized excerpts, including paths and keys.
export const handoffByteLimit=15500
export const handoffBytes=packs=>new TextEncoder().encode(JSON.stringify(packs)).length

// Recreate only the bounded source windows this session explored. Never send
// the whole index, raw ink, decision author, or transcript as report context.
export function reportPacks(repo,turns,facts,focus){
  const candidates=[...turns.filter(t=>t.status==='done').reverse().flatMap(t=>t.steps||[]),...(focus?[focus]:[]),...facts.slice().reverse()]
  const seen=new Set(),packs=[]
  for(const s of candidates){
    if(!s||!Object.hasOwn(repo.files,s.id)||seen.has(s.id)||!Number.isSafeInteger(s.line)||s.line<1)continue
    const lines=repo.files[s.id].split('\n');if(s.line>lines.length)continue
    const start=Math.max(0,s.line-6),window=lines.slice(start,start+18)
    if(sensitive(s.id+'\n'+window.join('\n')))continue
    const p={key:'E'+(packs.length+1),id:s.id,line:s.line,text:window.map((line,i)=>(i+start+1)+' '+line.slice(0,100)).join('\n')}
    if(handoffBytes([...packs,p])>handoffByteLimit)continue
    seen.add(s.id);packs.push(p);if(packs.length===6)break
  }
  return packs
}
const sections=['Start here','How it fits','Next steps','Open questions']
const safeOutput=(s,max)=>typeof s==='string'&&s.trim()&&s.length<=max&&!sensitive(s)&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)
export function readHandoff(repo,wire,packs){
  const data=wire?.handoff
  if(!data||wire.provenance?.provider!=='bedrock'||wire.revision!==repo.revision||wire.digest!==repo.digest||(wire.commit??null)!==(repo.commit??null))throw Error('Bedrock did not return a report for this revision.')
  if(!safeOutput(data.title,100)||!Array.isArray(data.sections)||data.sections.length<1||data.sections.length>4||data.sections[0]?.heading!=='Start here'||
     new Set(data.sections.map(s=>s?.heading)).size!==data.sections.length)throw Error('The report was incomplete. No report was saved.')
  for(const s of data.sections){
    if(!sections.includes(s.heading)||!Array.isArray(s.items)||s.items.length<1||s.items.length>3)throw Error('The report had an unsupported section.')
    for(const i of s.items){
      if(!safeOutput(i?.text,420)||!Array.isArray(i.citations)||!i.citations.length||i.citations.length>3||
        i.citations.some(c=>!Number.isSafeInteger(c?.line)||!packs.some(p=>p.id===c.id&&p.text.split('\n').some(t=>t.startsWith(c.line+' ')))))throw Error('The report cited unreviewed source. Nothing was displayed.')
    }
  }
  return data
}
