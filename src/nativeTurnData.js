import {evidence,sensitive} from './investigation.js'
import {reviewedLinks} from './agentContext.js'
import {validateActionPlan,actionTargets} from './canvasActions.js'

export function pinOf(repo) {
  return {snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null}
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
  return {...pinOf(repo),turnMode:'canvas',consent:true,requestId:crypto.randomUUID(),question,context:JSON.stringify(packs),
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
