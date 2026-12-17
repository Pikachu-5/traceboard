import {canvasViews,validateActionPlan} from './canvasActions.js'

// Schema boundary shared by local bookmarks, JSON downloads and hosted snapshots.
// Always rebuild from known fields: a notebook must never serialize repo.files,
// auth/snapshot handles, run payloads, or unreviewed model output.
export const MAX_HANDOFF = 512 * 1024
export const briefFields = {
  author: 'Author', title: 'Decision', why: 'Why this approach?', alternatives: 'Alternatives considered',
  consequences: 'Trade-offs', checks: 'Checks & results', blockers: 'Blockers',
  questions: 'Open questions', next: 'Next action'
}
const sha256 = /^[0-9a-f]{64}$/
const commitId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const dangerous = /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}|(?:authorization\s*:\s*bearer|(?:api[_-]?key|password|access[_-]?token|client[_-]?secret)\s*[:=])\s*["']?[\w./+=-]{8,}/i
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = (value,max) => typeof value === 'string' && value.length <= max && !value.includes('\0')
const hasText = (value,max) => isText(value,max) && value.trim().length > 0
const ownFile = (repo,id) => typeof id === 'string' && Object.hasOwn(repo.files,id) && typeof repo.files[id] === 'string'
const check = (ok,message) => { if(!ok) throw Error(message) }

export function changes(previous,next) {
  if(!previous || previous.name !== next.name) return []
  const paths = new Set([...Object.keys(previous.files),...Object.keys(next.files)])
  return [...paths].filter(id=>previous.files[id] !== next.files[id]).map(id=>({
    id, kind: !Object.hasOwn(next.files,id) ? 'Deleted' : !Object.hasOwn(previous.files,id) ? 'Added' : 'Changed'
  }))
}
export function validateAnchor(repo,a) {
  return Boolean(ownFile(repo,a?.id) && repo.nodes.some(n=>n.id === a.id) &&
    Number.isInteger(a.line) && a.line >= 1 && a.line <= repo.files[a.id].split('\n').length)
}
export function identity(repo) {
  return {name:repo.name,revision:repo.revision,digest:repo.digest ?? null,commit:repo.commit ?? null}
}

function verifySource(repo,data,legacyTrace = false) {
  const {name,revision,digest,commit} = identity(repo)
  check((legacyTrace && data.name === undefined || name === data.name) && revision === data.revision,
    'Different repository or revision. Reopen the original snapshot first.')
  // v1 local bookmarks did not include commit/digest fields. They are never
  // allowed to infer a GitHub commit from an equal selected-file revision.
  check((!commit || typeof commit === 'string' && commitId.test(commit)) &&
    (data.version === 1 ? data.commit ?? null : data.commit) === commit,
    'Commit mismatch. Reopen the exact pinned commit, not the latest branch.')
  check((!digest || typeof digest === 'string' && sha256.test(digest)) &&
    (data.version === 1 && data.digest === undefined || data.digest === digest),
    'Source digest mismatch. Reopen the original snapshot first.')
}

function reference(repo,ref) {
  check(validateAnchor(repo,ref),'A saved reference is not on this revision.')
  const hash=repo.nodes.find(node=>node.id===ref.id).hash
  check(typeof hash==='string' && sha256.test(hash) && (ref.hash===undefined || ref.hash===hash),
    'The referenced file changed. Reopen the original snapshot.')
  return {id:ref.id,line:ref.line,hash}
}
const timestamp = time => typeof time==='string' && Number.isFinite(Date.parse(time)) &&
  new Date(time).toISOString()===time

export function cleanBrief(value = {},repo) {
  check(object(value),'Invalid decision record.')
  const brief = {}
  for(const key of Object.keys(briefFields)) {
    const text = value[key] ?? ''
    check(isText(text,key === 'author' ? 120 : key === 'title' ? 300 : 1500),'Check the length of “'+briefFields[key]+'”.')
    brief[key] = text
  }
  check(value.confirmed === undefined || typeof value.confirmed === 'boolean','Invalid confirmation.')
  brief.confirmed = value.confirmed === true
  check(!brief.confirmed || brief.author.trim() && brief.title.trim() && brief.why.trim(),
    'Add the author, decision and rationale before confirming.')
  if(value.references!=null) {
    check(Array.isArray(value.references) && value.references.length<=12,'Choose up to 12 decision references.')
    brief.references=value.references.map(ref=>{
      // With no repo this is a historical record for display only. Do not rebind it.
      if(repo) return reference(repo,ref)
      check(hasText(ref?.id,1024) && Number.isSafeInteger(ref.line) && ref.line>0 &&
        typeof ref.hash==='string' && sha256.test(ref.hash),'Invalid historical reference.')
      return {id:ref.id,line:ref.line,hash:ref.hash}
    })
  }
  if(brief.confirmed && value.confirmedAt!=null) {
    check(timestamp(value.confirmedAt),'Invalid decision date.')
    brief.confirmedAt=value.confirmedAt
  }
  return brief
}

// Session records are opt-in. Keep reviewed summaries, anchors and replay
// commands separate from raw messages, audio, provider payloads and source.
export function cleanSession(repo,session) {
  check(object(session) && session.version===1 && Array.isArray(session.entries) && session.entries.length<=12 &&
    Array.isArray(session.decisions) && session.decisions.length<=12,'Expected up to 12 saved investigations and decisions.')
  const decisions=session.decisions.map(value=>{
    const brief=cleanBrief(value,repo)
    check(brief.confirmed,'Only confirmed decisions may enter project memory.')
    return brief
  })
  const entries=session.entries.map(entry=>{
    check(entry?.reviewed===true && timestamp(entry.time) && hasText(entry.summary,1200) &&
      isText(entry.question,1000) && ['static','model','manual'].includes(entry.origin) &&
      Array.isArray(entry.references) && entry.references.length<=12,'Review the saved investigation and summary.')
    const references=entry.references.map(ref=>reference(repo,ref))
    const out={time:entry.time,reviewed:true,origin:entry.origin,question:entry.question,summary:entry.summary,references}
    if(entry.plan!=null) out.plan=validateActionPlan(repo,entry.plan)
    return out
  })
  return {version:1,entries,decisions,...(session.cursor ? {cursor:reference(repo,session.cursor)} : {})}
}

function chapter(repo,s) {
  check(validateAnchor(repo,s) && hasText(s.caption,1500),'Invalid chapter or missing source line.')
  const hash = repo.nodes.find(n=>n.id === s.id)?.hash
  check(s.hash === undefined || sha256.test(s.hash) && s.hash === hash,'A chapter points to a different file version.')
  const kind = s.kind ?? 'note'
  const seconds = s.seconds ?? 5
  check(['note','proposal','question'].includes(kind),'Choose a valid chapter type.')
  check(Number.isInteger(seconds) && seconds >= 2 && seconds <= 60,'Chapter duration must be 2–60 seconds.')
  return {id:s.id,line:s.line,caption:s.caption,kind,seconds,...(hash ? {hash} : {})}
}

function cleanCanvas(repo,canvas) {
  const folders = new Set(repo.nodes.map(n=>n.id.includes('/') ? n.id.split('/')[0] : 'Repository root'))
  function layer(key) {
    let pair
    try { pair = JSON.parse(key) } catch { /* validation below */ }
    check(typeof key === 'string' && Array.isArray(pair) && pair.length === 2 &&
      (pair[0] === null || ownFile(repo,pair[0])) && (pair[1] === null || folders.has(pair[1])),
      'This drawing refers to an unknown layer.')
    return JSON.stringify(pair)
  }
  const coord = n => Number.isFinite(n) && Math.abs(n) <= 50000
  const view = value => {
    if(value===undefined) return {}
    check(canvasViews.includes(value),'Unknown saved board view.')
    return {view:value}
  }
  check(Array.isArray(canvas?.marks) && canvas.marks.length <= 100 &&
    Array.isArray(canvas.pins) && canvas.pins.length <= 64,'Expected up to 100 marks and 64 pins.')
  const marks = canvas.marks.map(m=>{
    check(['pen','box','arrow','label'].includes(m?.type) && Array.isArray(m.points) &&
      m.points.length >= (m.type === 'box' || m.type === 'arrow' ? 2 : 1) && m.points.length <= 512 &&
      m.points.every(p=>Array.isArray(p) && p.length === 2 && p.every(coord)) &&
      (m.type==='label' ? hasText(m.text,100) : m.text === undefined || isText(m.text,100)) && (m.anchor == null || ownFile(repo,m.anchor)),
      'Invalid drawing coordinates, label or anchor.')
    return {type:m.type,points:m.points.map(([x,y])=>[x,y]),layer:layer(m.layer),...view(m.view),
      ...(m.text !== undefined ? {text:m.text} : {}),...(m.anchor ? {anchor:m.anchor} : {})}
  })
  const pins = canvas.pins.map(p=>{
    check(ownFile(repo,p?.id) && coord(p.x) && coord(p.y),'Invalid file pin.')
    return {id:p.id,x:p.x,y:p.y,layer:layer(p.layer),...view(p.view)}
  })
  const out={layer:layer(canvas.layer),marks,pins}
  if(canvas.camera!=null) {
    const {view,x,y,k}=canvas.camera
    check(canvasViews.includes(view) && [x,y,k].every(Number.isFinite) && Math.abs(x)<=200000 &&
      Math.abs(y)<=200000 && k>=.001 && k<=16,'Invalid saved camera.')
    out.camera={view,x,y,k}
  }
  return out
}

function cleanProposal(repo,p) {
  check(validateAnchor(repo,p) && Array.isArray(p.tests) && p.tests.length <= 10 &&
    p.tests.every(id=>ownFile(repo,id)),'Proposal refers to missing source or tests.')
  const out = {id:p.id,line:p.line,tests:[...p.tests]}
  if(p.operation !== undefined || p.targetId != null) {
    check(['modify','remove','insert'].includes(p.operation),'Unknown proposal operation.')
    out.operation = p.operation
    if(p.operation === 'modify') check(p.targetId == null,'Unexpected proposal target.')
    else {
      check(ownFile(repo,p.targetId) && repo.edges?.some(e=>e.source === p.id && e.target === p.targetId &&
        e.line === p.line),'Proposal refers to an unknown dependency.')
      out.targetId = p.targetId
    }
  }
  for(const [key,max] of Object.entries({title:300,alternative:1500,invariant:500,scenario:500,rollback:500})) {
    check(isText(p[key],max),'Invalid proposal '+key+'.')
    out[key] = p[key]
  }
  return out
}

export function cleanContext(repo,value = {}) {
  check(object(value),'Invalid board snapshot.')
  const context = {}
  if(value.canvas != null) context.canvas = cleanCanvas(repo,value.canvas)
  if(value.proposal != null) context.proposal = cleanProposal(repo,value.proposal)
  if(value.investigation != null) {
    const {question,steps} = value.investigation
    check(isText(question,1000) && Array.isArray(steps) && steps.length > 0 && steps.length <= 12,'Invalid investigation. Include at least one cited step.')
    context.investigation = {question,steps:steps.map(s=>{
      check(validateAnchor(repo,s) && ['static','hypothesis'].includes(s.label) && isText(s.caption,1200),
        'Invalid investigation evidence.')
      return {id:s.id,line:s.line,label:s.label,caption:s.caption}
    })}
  }
  if(value.patch != null) {
    const {id,hash,diff} = value.patch
    check(ownFile(repo,id) && typeof hash === 'string' && sha256.test(hash) && hasText(diff,125000),
      'Invalid patch reference or oversized diff.')
    context.patch = {id,hash,diff}
  }
  return context
}

// Only this subset may be persisted in browser storage or hosted history.
// The sender must deliberately choose to include a diff or investigation per download.
export function boardOnly(context) {
  const out = {}
  if(context?.canvas) out.canvas = context.canvas
  if(context?.proposal) out.proposal = context.proposal
  return out
}

export function parseHandoff(repo,data) {
  check(data?.type === 'handoff' && [1,2].includes(data.version),'Unsupported handoff version.')
  verifySource(repo,data)
  check(Array.isArray(data.steps) && data.steps.length <= 100,'Expected up to 100 chapters.')
  const steps = data.steps.map(s=>chapter(repo,s))
  const legacy = data.version === 1
  const brief = cleanBrief(legacy ? {} : data.brief,repo)
  const context = cleanContext(repo,legacy ? {} : data.context)
  const session = !legacy && data.session!=null ? cleanSession(repo,data.session) : null
  check(steps.length || !legacy && (Object.keys(context).length || Object.keys(briefFields).some(k=>brief[k].trim()) ||
    session?.entries.length || session?.decisions.length || session?.cursor),
    'Add a chapter, a decision or a board snapshot first.')
  const out = {type:'handoff',version:2,...identity(repo),steps,brief}
  if(session) out.session=session
  if(Object.keys(context).length) out.context = context
  if(!legacy && data.parent != null) {
    check(hasText(data.parent,200),'Invalid fork reference.')
    out.parent = data.parent
  }
  const json = JSON.stringify(out)
  check(new TextEncoder().encode(json).length <= MAX_HANDOFF,'Handoff exceeds 512 KiB. Remove optional evidence or shorten the walkthrough.')
  check(!dangerous.test(json.replaceAll('\\"','"')),'Possible credential in the handoff. Redact secrets before saving or exporting.')
  return out
}

export function handoff(repo,data) {
  const {steps} = parseHandoff(repo,data)
  return data.version === 1 ? steps.map(({id,line,caption})=>({id,line,caption})) : steps
}

// A matching digest checks transfer integrity, not the authorship or safety of a patch.
export async function verifyHandoff(repo,data) {
  const clean = parseHandoff(repo,data)
  const patch = clean.context?.patch
  if(patch) {
    check(globalThis.crypto?.subtle,'Patch checks require HTTPS or localhost. Import a copy without the diff.')
    const bytes = await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(patch.diff))
    const hex = [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('')
    check(hex === patch.hash,'Patch checksum mismatch. Ask for the original handoff.')
  }
  return clean
}

// Report differences without rebasing an old note onto the current source.
// Historical text is never interpreted as a fresh assertion.
export function chapterStatus(repo,step) {
  if(!ownFile(repo,step?.id)) return 'Removed or moved'
  const hash = repo.nodes.find(n=>n.id === step.id)?.hash
  if(!hash || !step.hash) return 'Check source'
  return step.hash === hash && validateAnchor(repo,step) ? 'File unchanged' : 'Needs review'
}

const runFields = ['origin','runId','scenario','patchHash','harnessHash','imageDigest','fixtureDigest','adapter','limits','seed']
const eventFields = ['eventId','worker','kind','request','symbol']
export function trace(repo,data) {
  check(data?.version === 1 && data.type === 'trace' && runFields.every(k=>hasText(data[k],200)),
    'Check the trace version, provenance and run settings.')
  verifySource(repo,data,true)
  check(Array.isArray(data.events) && data.events.length && data.events.length <= 2000,'Expected 1–2,000 events.')
  const mode = data.mode ?? 'external'
  check(['external','simulated','predicted','instrumented'].includes(mode),'Invalid trace origin mode.')
  check(data.redacted == null || typeof data.redacted === 'boolean','Invalid trace redaction state.')
  const last = new Map(), offsets = new Map(), seen = new Set(), spans = new Set()
  // Repeated events can cite the same large source thousands of times. Count
  // real source lines once per referenced file, not once per trace event.
  const indexed=new Set(repo.nodes.map(n=>n.id)), lineCounts=new Map()
  function mapped({id,line}) {
    if (!indexed.has(id) || !ownFile(repo,id) || !Number.isSafeInteger(line) || line<1) return false
    if (!lineCounts.has(id)) lineCounts.set(id,repo.files[id].split('\n').length)
    return line<=lineCounts.get(id)
  }
  let gap = false
  const events = data.events.map(e=>{
    check(eventFields.every(k=>hasText(e?.[k],300)) && !seen.has(e.eventId) &&
      Number.isSafeInteger(e.sequence) && e.sequence >= 1 && isText(e.summary,2000),
      'Invalid or duplicate trace event.')
    check((e.runId === undefined || e.runId === data.runId) &&
      (e.span == null || hasText(e.span,200)) && (e.parent == null || hasText(e.parent,200)) &&
      (e.offsetMs == null || Number.isFinite(e.offsetMs) && e.offsetMs >= (offsets.get(e.worker) ?? 0)),
      'Invalid trace run, span or worker offset.')
    if(e.offsetMs != null) offsets.set(e.worker,e.offsetMs)
    if(e.span) spans.add(e.span)
    seen.add(e.eventId)
    const prev = last.get(e.worker) || 0
    check(e.sequence > prev,'Out-of-order worker sequence.')
    const missingBefore = e.sequence - prev - 1
    if(missingBefore) gap = true
    last.set(e.worker,e.sequence)
    const fields = Object.fromEntries(eventFields.map(k=>[k,e[k]]))
    return {...fields,span:e.span ?? null,parent:e.parent ?? null,offsetMs:e.offsetMs ?? null,
      sequence:e.sequence,summary:e.summary,id:hasText(e.id,1024) ? e.id : null,
      line:Number.isSafeInteger(e.line) && e.line >= 1 ? e.line : null,mapped:mapped(e),missingBefore}
  })
  for(const event of events) {
    event.missingParent = Boolean(event.parent && (event.parent === event.span || !spans.has(event.parent)))
  }
  // Missing optional provenance stays missing. Never infer a trace's source digest.
  return {type:'trace',version:1,mode,redacted:data.redacted ?? null,name:data.name ?? null,revision:data.revision,commit:data.commit ?? null,
    digest:data.digest ?? null,...Object.fromEntries(runFields.map(k=>[k,data[k]])),events,gap}
}

export function compare(a,b) {
  check(a.runId !== b.runId,'Choose two distinct runs.')
  for(const key of ['name','revision','commit','digest','origin','mode','redacted','scenario','harnessHash','imageDigest','fixtureDigest','adapter','limits','seed']) {
    check(a[key] === b[key],'Incompatible runs: different '+key+'.')
  }
  // Pair the Nth occurrence within a logical request, never a timestamp or
  // the workers' local sequence numbers. Keep unmatched events on their side.
  const group = e => JSON.stringify([e.request,e.symbol,e.kind])
  const ambiguous = new Set()
  for(const run of [a,b]) {
    const workers = new Map()
    for(const e of run.events) {
      const key = group(e)
      if(workers.has(key) && (workers.get(key) !== e.worker || run.gap)) ambiguous.add(key)
      workers.set(key,e.worker)
    }
  }
  function index(run,side) {
    const counts = new Map()
    return new Map(run.events.map(e=>{
      const key = group(e)
      // A repeated event across workers or a gap cannot be paired by file order.
      if(ambiguous.has(key)) return [side+e.eventId,{...e,ambiguous:true}]
      const nth = (counts.get(key) || 0) + 1
      counts.set(key,nth)
      return [key+nth,e]
    }))
  }
  const left = index(a,'A'), right = index(b,'B')
  return [...new Set([...left.keys(),...right.keys()])].map(key=>[left.get(key),right.get(key)])
    .filter(([x,y])=>!x || !y || x.summary !== y.summary || x.id !== y.id || x.line !== y.line ||
      x.mapped !== y.mapped || x.missingBefore !== y.missingBefore || x.missingParent !== y.missingParent)
}

// Never upload the artifact or filename to authorize a client-side export.
// Keep local downloads synchronous; hosted approval must precede Blob creation.
export function download(name,text,repo,kind) {
  if(repo?.hosted&&repo.capabilities?.governance) {
    return fetch('/api/governance',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'export-artifact',kind,approved:true})})
      .then(async response=>{
        const data=await response.json()
        if(!response.ok||data?.receipt?.state!=='prepared'||data.receipt.action!=='export-'+kind) {
          if(data?.login)window.dispatchEvent(new Event('login'))
          window.alert(data?.error||'Export was not authorized. Sign in or check your workspace policy.')
          return false
        }
        return download(name,text)
      }).catch(()=>{
        window.alert('Download not started. Could not confirm workspace access. Try again.')
        return false
      })
  }
  const url = URL.createObjectURL(new Blob([text],{type:name.endsWith('.json') ? 'application/json' : 'text/plain'}))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
  return true
}
