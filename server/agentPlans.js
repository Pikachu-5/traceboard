import {validateActionPlan} from '../src/canvasActions.js'
import {sensitive} from '../src/investigation.js'
import {ApiError} from './errors.js'

const rejected=()=>new ApiError('The model requested an unsupported action or citation. No actions were applied.',502,'INVALID_MODEL_OUTPUT',true)
function check(ok) { if (!ok) throw rejected() }
function allowed(obj,fields) {
  return obj && typeof obj==='object' && !Array.isArray(obj) && Object.keys(obj).every(k=>fields.includes(k))
}
function envelope(repo,actions) {
  return validateActionPlan(repo,{revision:repo.revision,digest:repo.digest,commit:repo.commit||null,actions})
}
function viewFor(question) {
  if (/\b(?:compare|alternative|instead|replace|versus)\b/i.test(question)) return 'compare'
  if (/\b(?:affected|break|impact|change|modify|remove|what if)\b/i.test(question)) return 'impact'
  if (/\b(?:sequence|in order|step[- ]by[- ]step)\b/i.test(question)) return 'sequence'
  if (/\b(?:imports?|dependenc\w*|callers?|references?)\b/i.test(question)) return 'dependencies'
  if (/\b(?:trace|request|flow|pipeline|path|through|propagate|travels?|training)\b/i.test(question)) return 'flow'
  if (/\b(?:overview|architecture|structure|entire|high[- ]level)\b/i.test(question)) return 'architecture'
}

// Free navigation and an older, citation-only model response share this path.
// Show the exact indexed links, never an assembled runtime call sequence.
export function indexedPlan(repo,steps,question,edges=[]) {
  const first=steps[0]
  const actions=[]
  if (/^(?:please )?(?:go back|restore|undo)(?: the)?(?: previous)?(?: view)?[.?!\s]*$/i.test(question.trim())) {
    return envelope(repo,[{type:'restore',text:'Return to the previous view'}])
  }
  if (/^(?:collapse|zoom out|overview|show (?:the )?overview)\b/i.test(question.trim())) {
    return envelope(repo,[{type:'switchView',view:'architecture'},{type:'collapse',text:'Repository overview'}])
  }
  const view=viewFor(question)
  if (view) actions.push({type:'switchView',view})
  const files=[...new Set([first.id,...edges.flatMap(e=>[e.source,e.target]),...steps.map(s=>s.id)])].slice(0,12)
  actions.push({type:'highlight',ids:files,text:'Indexed source locations, not a runtime trace'})
  actions.push({type:'focus',id:first.id})
  if (/\b(?:expand|inside|zoom in|details?)\b/i.test(question)) actions.push({type:'expand',id:first.id})
  if (/\b(?:circle|mark|point out)\b/i.test(question)) actions.push({type:'circle',id:first.id})
  const seen=new Set()
  for (const e of edges) {
    const identity=e.source+'\0'+e.target
    if (seen.has(identity)||e.source===e.target) continue
    seen.add(identity)
    actions.push({type:'trace',ids:[e.source,e.target],text:(e.kind==='inferred'?'Possible reference':'Static reference')+' at line '+e.line})
    if (seen.size===4) break
  }
  const targets=new Set()
  for (const s of steps) {
    if (targets.has(s.id)) continue
    targets.add(s.id)
    const caption=s.caption.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ')
    if (!sensitive(caption)) actions.push({type:'annotate',id:s.id,text:((s.label==='hypothesis'?'Possible':'Static')+' · L'+s.line+': '+caption).slice(0,240).toWellFormed()})
    if (targets.size===3) break
  }
  if (view==='compare') actions.push({type:'compare'})
  if (!view || view==='flow'||view==='sequence'||/\b(?:source|line|code)\b/i.test(question)) {
    actions.push({type:'openSource',id:first.id,line:first.line,text:'Inspect the cited source'})
  }
  return envelope(repo,actions)
}

// The planner sees only opaque E keys and reviewed excerpts. The server alone
// supplies file identities, line positions, revision and authorization.
export function groundedPlan(repo,packs,steps,question,raw,links) {
  const lookup=new Map(packs.map(p=>[p.key,p]))
  const resolve=key=>{ check(lookup.has(key)); return lookup.get(key) }
  if (raw===undefined) {
    const cited=steps.map(s=>({...s,id:resolve(s.evidence).id,line:resolve(s.evidence).line}))
    const citedKeys=new Set(steps.map(s=>s.evidence))
    const edges=links.filter(e=>citedKeys.has(e.from)&&citedKeys.has(e.to)).map(e=>({
      source:resolve(e.from).id,target:resolve(e.to).id,kind:e.kind,line:e.line
    }))
    return indexedPlan(repo,cited,question,edges)
  }
  check(Array.isArray(raw)&&raw.length>0&&raw.length<=12)
  const actions=raw.map(a=>{
    check(allowed(a,['type','id','ids','source','target','text','view','line','shape'])&&typeof a.type==='string')
    // Ergo sometimes emits one highlight per file with a singular id.
    // Treat it as a one-element selection before resolving reviewed keys.
    // Never guess between conflicting targets or manufacture a trace.
    if ((a.type==='highlight'||a.type==='dim')&&Object.hasOwn(a,'id')) {
      check(!Object.hasOwn(a,'ids')&&typeof a.id==='string')
      const {id,...rest}=a
      a={...rest,ids:[id]}
    }
    if (a.type==='drawConcept'||a.type==='writeNote') check(steps.some(s=>s.evidence===a.id))
    const action={...a}
    for (const k of ['id','source','target']) if (Object.hasOwn(a,k)) action[k]=resolve(a[k]).id
    if (Object.hasOwn(a,'ids')) {
      check(Array.isArray(a.ids)&&a.ids.length<=6)
      action.ids=a.ids.map(k=>resolve(k).id)
    }
    if (a.type==='trace') {
      check(action.ids?.length>=2&&a.ids.every((k,i)=>!i||links.some(e=>
        (e.from===k&&e.to===a.ids[i-1])||(e.to===k&&e.from===a.ids[i-1]))))
    }
    if (a.type==='openSource') {
      const pack=resolve(a.id)
      const start=Math.max(1,pack.line-5)
      if (!Object.hasOwn(a,'line')) action.line=pack.line
      check(Number.isSafeInteger(action.line)&&action.line>=start&&action.line<start+18)
    }
    if (a.text!==undefined) {
      check(typeof a.text==='string'&&a.text.trim()&&a.text.length<=240&&!sensitive(a.text)&&a.text.isWellFormed())
      const prefix=a.type==='connect'?'Proposed · ':a.type==='annotate'?'AI interpretation · ':''
      action.text=(prefix+a.text.trim()).slice(0,240).toWellFormed()
    }
    return action
  })
  try { return envelope(repo,actions) } catch { throw rejected() }
}

export const TOOL_LIMIT=6
const reads=['search','inspect','symbols','references','dependencies','impact','tests','decisions','proposeChange','requestExperiment']

export function resolveRequests(raw,packs) {
  if (raw===undefined) return []
  check(Array.isArray(raw)&&raw.length<=TOOL_LIMIT)
  const seen=new Set()
  return raw.map(item=>{
    check(allowed(item,['tool','evidence'])&&reads.includes(item.tool))
    const p=packs.find(p=>p.key===item.evidence)
    const key=item.tool+':'+item.evidence
    check(!!p&&!seen.has(key))
    seen.add(key)
    return {tool:item.tool,id:p.id,line:p.line,evidence:p.key}
  })
}

// No tool accepts a shell command, a URL, a model-selected filesystem path,
// raw private memory or a grant. Further model or execution work needs a new
// explicit review. Tool results stay local to this response.
export function createReader(repo,report,decisions) {
  const nodes=new Map(repo.nodes.map(n=>[n.id,n]))
  return ({tool,id,line,evidence})=>{
    const here={id,line}, n=nodes.get(id)
    const links=repo.edges.filter(e=>e.source===id||e.target===id)
    let anchors=[],detail='',approval=false
    switch (tool) {
      case 'search':
        anchors=report.steps.map(({id,line})=>({id,line}));detail='Source anchors for this question';break
      case 'inspect':
        anchors=[here];detail='Reviewed '+n.language+' source';break
      case 'symbols':
        anchors=n.symbols.map(s=>({id,line:s.line}));detail='Indexed declarations';break
      case 'references':
        anchors=links.filter(e=>e.target===id).map(e=>({id:e.source,line:e.line}));detail='References to this file';break
      case 'dependencies':
        anchors=links.filter(e=>e.source===id).map(e=>({id:e.target,line:1}));detail='Files referenced here';break
      case 'impact':
        anchors=[...report.impact.upstream,...report.impact.downstream];detail='Possible impact across selected files';break
      case 'tests':
        anchors=report.checks;detail='Suggested checks, not run';break
      case 'decisions':
        detail=decisions.length+' reviewed decision(s), not source evidence';break
      case 'proposeChange':
        anchors=[here];detail='Review a proposal in Plan before requesting an edit.';approval=true;break
      case 'requestExperiment':
        anchors=[here];detail='Review an experiment and its isolation requirements. Nothing has run.';approval=true;break
      default: throw rejected()
    }
    const unique=new Map(anchors.map(a=>[a.id+'\0'+a.line,{id:a.id,line:a.line}]))
    return {tool,evidence,detail,approval,count:unique.size,anchors:[...unique.values()].slice(0,6)}
  }
}
