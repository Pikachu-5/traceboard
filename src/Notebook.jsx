import './notebook.css'
import Traces from './TraceEvidence.jsx'
import Session,{Citations} from './Session.jsx'
import BoardPreview from './BoardPreview.jsx'
import WalkthroughAccess,{grantRequest} from './WalkthroughAccess.jsx'
import {currentMemory,emptySession,freshness,hasSession,referencesFor,summarize,withSession,withoutSession} from './session.js'
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {
  ArrowDown,ArrowUp,BookOpen,ChevronDown,ChevronLeft,ChevronRight,Download,
  GitFork,Pause,Pencil,Play,Trash2,Upload,X
} from 'lucide-react'
import {
  boardOnly,briefFields,chapterStatus,cleanBrief,download,identity,
  parseHandoff,trace,validateAnchor,verifyHandoff
} from './evidence.js'

const kinds = {note:'Note',proposal:'Proposal',question:'Question'}
const blankChapter = {caption:'',kind:'note',seconds:5}
const manifest = repo => ({type:'handoff',version:2,...identity(repo),brief:cleanBrief(),steps:[]})
const hasBook = book => Boolean(book.steps.length || hasSession(book.session) || Object.keys(book.context || {}).length ||
  Object.keys(briefFields).some(key=>book.brief[key]?.trim()))
const sourceLabel = repo => (repo.commit ? 'Commit '+repo.commit.slice(0,10) : 'Snapshot '+repo.revision)
const noExtras = book => ({...book,context:boardOnly(book.context)})
const storagePrefix = repo => 'traceboard:notes:2:'+JSON.stringify([repo.name,repo.commit ? 'github' : repo.mode || 'local'])+':'
const storageKey = repo => storagePrefix(repo)+JSON.stringify([repo.revision,repo.digest ?? null,repo.commit ?? null])

// Hosted sessions don't touch browser storage, including local history.
function readShelf(repo) {
  const empty = {book:manifest(repo),archive:[],raw:null}
  try {
    if(repo.hosted) {
      if(!repo.notebook) return empty
      if(repo.notebook.version !== 2 || repo.notebook.context?.patch || repo.notebook.context?.investigation)
        throw Error('Unsupported private notebook.')
      return {...empty,book:parseHandoff(repo,repo.notebook)}
    }
    const raw = localStorage.getItem(storageKey(repo))
    if(raw) {
      const saved = JSON.parse(raw)
      const archive = saved.archive.map(entry=>({
        time:new Date(entry.time).toISOString(),book:parseHandoff(repo,noExtras(entry.book))
      }))
      return {raw,archive,book:saved.book ? parseHandoff(repo,noExtras(saved.book)) : manifest(repo)}
    }
    if(!repo.commit) {
      const old = localStorage.getItem('traceboard:'+JSON.stringify([repo.name,repo.revision]))
      if(old) return {...empty,book:parseHandoff(repo,JSON.parse(old))}
    }
    return empty
  } catch {
    return {...empty,locked:true,warning:repo.hosted ?
      'Invalid saved handoff. The source is open, but no notes were restored.' :
      'Saved notes are unavailable. Changes stay in this tab. Export before leaving.'}
  }
}

function History({repo,open}) {
  const [list,setList] = useState(null)
  function search() {
    const found = []
    try {
      const prefix = storagePrefix(repo)
      for(let i=0;i<localStorage.length;i++) {
        const key = localStorage.key(i)
        if(!key?.startsWith(prefix) || key === storageKey(repo)) continue
        try {
          const old = JSON.parse(localStorage.getItem(key))?.book
          if(old?.name !== repo.name || old.version !== 2 || old.type !== 'handoff' ||
            typeof old.revision !== 'string' || !Array.isArray(old.steps) || old.steps.length > 100 ||
            key !== prefix+JSON.stringify([old.revision,old.digest,old.commit])) continue
          if(old.commit != null && typeof old.commit !== 'string') continue
          const steps = old.steps.filter(s=>typeof s?.id === 'string' && typeof s.caption === 'string')
          const prior=Array.isArray(old.session?.decisions)?old.session.decisions.slice(0,12).map(value=>cleanBrief(value)):[]
          found.push({...old,steps,brief:cleanBrief(old.brief),prior})
        } catch { /* An unreadable record must not displace current source. */ }
      }
      setList(found)
    } catch { setList(false) }
  }
  return <details onToggle={e=>{if(e.currentTarget.open) search()}}>
    <summary><ChevronDown/>Earlier revisions</summary>
    {list === false ? <p>Browser history unavailable.</p> : list && (!list.length ?
      <p>No other handoffs saved here for this project.</p> : <>
        <p>Historical intent only. {repo.commit ? 'Review against this commit.' : 'Local folders are grouped by name. Check the project first.'}</p>
        {list.map((old,i)=><details key={i}>
          <summary><ChevronDown/>{sourceLabel(old)} · {old.brief.title || old.steps.length+' chapters'}</summary>
          <p>{old.brief.author || 'No author'} · {old.brief.confirmed ? 'Previously confirmed' : 'Draft'}</p>
          <p>{old.brief.why}{old.brief.next && ' Next: '+old.brief.next}</p>
          {[old.brief,...old.prior].filter(b=>b.confirmed).map((brief,j)=><div className="nt-item" key={j}>
            <strong>{brief.title}</strong>
            <p>{freshness(repo,brief)}</p>
            {brief!==old.brief && <p>{brief.author}: {brief.why}</p>}
            {brief.alternatives && <p>Alternatives: {brief.alternatives}</p>}
            {brief.references?.map((ref,k)=>{
              const state=chapterStatus(repo,ref)
              return <div key={k}>
                <small>{ref.id}:{ref.line} · {state}</small>
                {state!=='Removed or moved' && <button className="nt-link"
                  onClick={()=>open(ref.id,state==='File unchanged'?ref.line:1)}>Review current file</button>}
              </div>
            })}
          </div>)}
          {old.steps.map((s,j)=>{
            const state = chapterStatus(repo,s)
            return <div className="nt-item" key={j}>
              <strong>{state} · {s.id}</strong><p>{s.caption}</p>
              {state !== 'Removed or moved' &&
                <button onClick={()=>open(s.id,state === 'File unchanged' ? s.line : 1)}>Inspect current file</button>}
            </div>
          })}
          <p>Reopen that snapshot for exact playback. A changed file alone does not prove a regression.</p>
        </details>)}
      </>)}
  </details>
}

function Decision({repo,focus,line,inspect,brief,edit,update,save,remove,locked,proposal,another}) {
  const shown = edit || brief
  const references=shown.references || []
  const cite=validateAnchor(repo,{id:focus,line}) && references.length<12 &&
    !references.some(ref=>ref.id===focus && ref.line===line)
  return <>
    <p>{locked ? 'Recorded by the sender. Identity and claims are not independently verified.' :
      'Record the reason behind the change. Editing a decision clears its confirmation.'}</p>
    {!locked && !edit && !brief.title && proposal && <button onClick={()=>update({...brief,
      title:proposal.title,alternatives:proposal.alternative,confirmed:false,
      checks:proposal.tests.length ? 'Suggested, not run: '+proposal.tests.join(', ') : '',
      next:proposal.scenario ? 'Verify: '+proposal.scenario : ''
    })}>Draft from proposal</button>}
    {Object.entries(briefFields).map(([key,label])=>{
      const props = {value:shown[key],readOnly:locked,
        onChange:e=>update({...shown,[key]:e.target.value,confirmed:false})}
      return <label key={key} className="nt-field">{label}
        {['author','title'].includes(key) ? <input {...props} maxLength={key === 'author' ? 120 : 300}/> :
          <textarea {...props} rows={2} maxLength={1500}/>}
      </label>
    })}
    <div className="nt-item">
      <strong>Decision evidence</strong>
      <p>{sourceLabel(repo)} · {references.length?'Linked to this file version.':'No file citations yet.'}</p>
      <Citations {...{references}} open={inspect} remove={!locked && (i=>update({...shown,confirmed:false,references:references.filter((_,j)=>i!==j)}))}/>
      {!locked && (cite ? <button onClick={()=>update({...shown,confirmed:false,
        references:referencesFor(repo,[...references,{id:focus,line}])})}>Cite {focus}:{line}</button> :
        <p>Choose a different source line to add a citation.</p>)}
    </div>
    <p>{shown.confirmed ? 'Confirmed by '+shown.author+' (self-reported)'+
      (shown.confirmedAt?' · '+new Date(shown.confirmedAt).toLocaleString():'') : 'Not confirmed'}</p>
    {!locked && <div className="nt-row">
      <button className="nt-main" disabled={!edit} onClick={()=>save(shown)}>Save decision</button>
      <button disabled={shown.confirmed || ![shown.author,shown.title,shown.why].every(v=>v.trim())}
        onClick={()=>save({...shown,confirmed:true})}>Confirm decision</button>
      {edit && <button onClick={()=>update(null)}>Cancel</button>}
      {!edit && shown.confirmed && <button onClick={another}>Keep & start another</button>}
      {!edit && Object.keys(briefFields).some(k=>brief[k]) && <button onClick={remove}>Remove decision</button>}
    </div>}
  </>
}

function Share({repo,book,context,post,pending,importFile,report,queued,setQueued,onSaved,inspect,locked}) {
  const [patch,setPatch] = useState(false), [trail,setTrail] = useState(false), [busy,setBusy] = useState(false)
  const [session,includeSession]=useState(false)
  const extras = { ...(patch && context?.patch ? {patch:context.patch} : {}),
    ...(trail && context?.investigation ? {investigation:context.investigation} : {}) }
  let preview, problem
  try {
    preview = parseHandoff(repo,{...(session?book:withoutSession(book)),context:{...boardOnly(book.context),...extras}})
  } catch(e) { problem = e.message }
  async function send(hosted) {
    if(hosted && !confirm('Store a private copy of this source snapshot and the handoff shown below in hosted history? This includes the indexed source files.')) return
    if(!hosted && (patch || trail || session) && !confirm('Include the selected evidence in this download? It may contain source code, private data or model-generated claims.')) return
    setBusy(true)
    try {
      const checked = await verifyHandoff(repo,preview)
      if(hosted) {
        const job = await post('save',{snapshotId:repo.snapshotId,revision:repo.revision,notebook:checked})
        if(!job?.id) throw Error('No save receipt. Check private history before retrying.')
        setQueued({id:job.id,book})
        report('Private save queued. Check history before closing.'+
          (job.expiresAt?' Expires '+new Date(job.expiresAt).toLocaleString()+'.':'')+
          (job.auditIncomplete?' Final audit entry not confirmed.':''))
      } else {
        if(!await download('traceboard-'+(repo.commit || repo.revision).slice(0,12)+'.json',JSON.stringify(checked),repo,'handoff'))return
        report('Handoff prepared. Open the exact source snapshot before importing it.')
      }
      setPatch(false);setTrail(false);includeSession(false)
    } catch(e) { report(e.message,true) }
    finally { setBusy(false) }
  }
  return <>
    {queued && <button disabled={busy} onClick={async()=>{
      setBusy(true)
      try {
        const {items} = await post('history')
        if(items?.some(row=>row.id === queued.id && row.revision === repo.revision &&
          (row.commit ?? null) === (repo.commit ?? null) && row.hasNotebook)) {
          onSaved(queued.book);setQueued(null);report('Saved privately. Reopen this handoff from repository history.')
        } else report('Not listed in recent history yet. Check again later or export a backup.')
      } catch(e) { report(e.message,true) } finally { setBusy(false) }
    }}>Check private save</button>}
    <p>Import a handoff or trace for this snapshot. A file opens read-only and never replaces your draft.</p>
    <button onClick={importFile} disabled={busy}><Upload/>Import JSON</button>
    <div className="nt-item">
      <strong>Review before sharing</strong>
      <p>Downloads include paths, notes and captured board fields. Patch or investigation text may reveal source. Remove sensitive text first.</p>
      {hasSession(book.session) && <label className="nt-check">
        <input type="checkbox" checked={session} onChange={e=>includeSession(e.target.checked)}/>
        Include saved session, earlier decisions and canvas actions
      </label>}
      {context?.patch && <label className="nt-check">
        <input type="checkbox" checked={patch} onChange={e=>setPatch(e.target.checked)}/>
        Include patch text (may reveal source)
      </label>}
      {context?.investigation && <label className="nt-check">
        <input type="checkbox" checked={trail} onChange={e=>setTrail(e.target.checked)}/>
        Include investigation question and captions
      </label>}
      {patch && context?.patch && <pre>{context.patch.diff}</pre>}
      {problem ? <p>{problem}</p> : <details><summary><ChevronDown/>Preview exported JSON</summary>
        <pre>{JSON.stringify(preview,null,2)}</pre></details>}
      {pending && <p>Save or cancel edits on Tour and Decision before exporting.</p>}
      <div className="nt-row">
        <button className="nt-main" disabled={!preview || pending || busy} onClick={()=>send(false)}><Download/>Export JSON</button>
        {repo.hosted && repo.connector!=='github-app' && post && repo.snapshotId &&
          <button disabled={!preview || pending || busy || patch || trail || queued?.book === book || hasSession(book.session)&&!session} onClick={()=>send(true)}>Save privately</button>}
      </div>
      {repo.hosted && repo.connector!=='github-app' && <p>Private save stores indexed source with the reviewed session. Include the session above if present. Deselect optional patch and investigation text for private saves.</p>}
    </div>
    {repo.hosted && repo.connector!=='github-app' && repo.snapshotId && post && !locked &&
      <WalkthroughAccess {...{repo,post,preview,pending,inspect,report}}/>}
  </>
}

function ChapterEditor({focus,line,edit,setEdit,add,cancel}) {
  const target = edit.id || focus
  const at = edit.line || line
  return <>
    <p>{target ? target+' · L'+at : 'Open a source line for a chapter, or capture a design below.'}</p>
    <textarea aria-label="Chapter note" rows={3} maxLength={1500}
      placeholder="What should the next engineer notice?" value={edit.caption}
      onChange={e=>setEdit({...edit,...(!edit.id && focus ? {id:focus,line} : {}),caption:e.target.value})}/>
    <div className="nt-row">
      <select aria-label="Chapter type" value={edit.kind} onChange={e=>setEdit({...edit,kind:e.target.value})}>
        {Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="Chapter duration" value={edit.seconds} onChange={e=>setEdit({...edit,seconds:Number(e.target.value)})}>
        {[...new Set([2,5,10,15,30,60,edit.seconds])].map(s=><option key={s} value={s}>{s}s</option>)}
      </select>
      <button className="nt-main" disabled={!target || !edit.caption.trim()} onClick={()=>add(target,at)}>
        {edit.index == null ? 'Add chapter' : 'Save chapter'}
      </button>
      {(edit.index != null || edit.caption) && <button onClick={cancel}>Cancel</button>}
    </div>
  </>
}

function SourceCue({repo,anchor,onInspect}) {
  if(!validateAnchor(repo,anchor)) return null
  const {id,line} = anchor
  const lines = repo.files[id].split('\n')
  const start = Math.max(0,line-2)
  return <div className="nt-cue">
    <small>{id} · L{line}</small>
    <pre>{lines.slice(start,line+1).map((text,i)=>{
      const n = start+i+1
      return <span key={n} data-line={n === line ? 'current' : undefined}>
        {n+'  '+text.slice(0,320)+(text.length > 320 ? '…' : '')+'\n'}
      </span>
    })}</pre>
    {onInspect && <button className="nt-link" onClick={()=>onInspect(id,line)}>Open full source</button>}
  </div>
}

function Tour({steps,cursor,playing,go,play,change,canEdit,repo,onInspect}) {
  if(!steps.length) return null
  return <div className="nt-item">
    <div className="nt-row">
      <button className="nt-main" onClick={play}>{playing ? <><Pause/>Pause</> : <><Play/>{cursor === -1 ? 'Play' : 'Resume'}</>}</button>
      <button aria-label="Previous chapter" disabled={cursor < 1} onClick={()=>go(cursor-1)}><ChevronLeft/></button>
      <button aria-label="Next chapter" disabled={cursor === steps.length-1} onClick={()=>go(cursor+1)}><ChevronRight/></button>
      <span aria-live="polite">{cursor < 0 ? steps.length+' chapters' : (cursor+1)+' / '+steps.length}</span>
    </div>
    {cursor >= 0 && <SourceCue repo={repo} anchor={steps[cursor]} onInspect={onInspect}/>}
    {steps.map((s,i)=><div key={i} className="nt-chapter" aria-current={cursor === i ? 'step' : undefined}>
      <button onClick={()=>go(i)}>
        <small>{i+1}. {s.id} · L{s.line} · {kinds[s.kind]} · {s.seconds}s</small>
        <span>{s.caption}</span>
      </button>
      {canEdit && <div className="nt-row">
        {[[Pencil,'Edit'],[ArrowUp,'Move up',i === 0],[ArrowDown,'Move down',i === steps.length-1],
          [Trash2,'Remove']].map(([Icon,label,disabled])=>
          <button key={label} title={label+' chapter '+(i+1)} aria-label={label+' chapter '+(i+1)}
            disabled={disabled} onClick={()=>change(i,label)}><Icon/></button>)}
      </div>}
    </div>)}
  </div>
}

function Board({saved,current,capture,restore,remove}) {
  return <div className="nt-item">
    <strong>Board checkpoint</strong>
    <p>{saved ? [saved.canvas && saved.canvas.marks.length+' marks · '+saved.canvas.pins.length+' pins',
      saved.proposal && 'proposal',saved.patch && 'read-only patch',saved.investigation && 'investigation']
      .filter(Boolean).join(' · ') : 'Capture a sketch or proposal without writing code. No patch or model answers are saved.'}</p>
    {saved?.proposal && <p>{saved.proposal.title} · {saved.proposal.id}:{saved.proposal.line}</p>}
    {saved?.patch && <details><summary><ChevronDown/>Review patch text</summary><pre>{saved.patch.diff}</pre></details>}
    <div className="nt-row">
      {capture && <button disabled={!current?.canvas && !current?.proposal} onClick={capture}>{saved ? 'Recapture board' : 'Capture board'}</button>}
      {saved && restore && <button onClick={restore}>Restore board</button>}
      {saved && remove && <button onClick={remove}>Detach</button>}
    </div>
  </div>
}

export default function Notebook({
  repo,focus,line,open,delta=[],visible,onVisibilityChange,context,onRestore,onInspect,onDirty,post,draft,
  actionPlan,onReplay,onMemory,result,onInsightRuns
}) {
  const [shelf,setShelf] = useState(()=>readShelf(repo))
  const latestBook=useRef(shelf.book)
  useLayoutEffect(()=>{latestBook.current=shelf.book},[shelf.book])
  const [memoryDirty,setMemoryDirty] = useState(false), [queued,setQueued] = useState(null)
  const [review,setReview] = useState(null), [shown,setShown] = useState(false), [tab,setTab] = useState('Tour')
  const [editing,setEditing] = useState(blankChapter), [decision,setDecision] = useState(null)
  const [runs,setRuns] = useState([]), [cursor,setCursor] = useState(-1), [playing,setPlaying] = useState(false)
  useEffect(()=>{onInsightRuns?.(runs)},[runs,onInsightRuns])
  const [feedback,setFeedback] = useState(null), [reading,setReading] = useState(false)
  const [recents,setRecents]=useState([]),[summary,setSummary]=useState(null)
  const reviewRef=useRef(null),replayRef=useRef(null)
  reviewRef.current=review
  replayRef.current=onReplay
  const file = useRef(null), root = useRef(null), lastDraft = useRef(null), openRef = useRef(open)
  const active = visible ?? shown
  const book = review?.book || shelf.book
  const pending = Boolean(summary || decision || editing.index != null || editing.caption.trim())
  const report = (message,error=false)=>setFeedback({message,error})
  const show = onVisibilityChange || setShown
  const resetPlayback = ()=>{setCursor(-1);setPlaying(false)}
  const scrollTop = ()=>{if(root.current) root.current.scrollTop = 0}
  const select = name=>{setPlaying(false);setTab(name);setFeedback(null);scrollTop()}
  const inspect = item=>{
    if(reviewRef.current?.grant) {
      replayRef.current?.(null)
      window.dispatchEvent(new Event('traceboard:clear-guide'))
    }
    reviewRef.current=item
    resetPlayback();setReview(item);select('Tour')
  }
  const authorize = async () => {
    const captured=review
    if(!captured?.grant)return true
    try {
      const access=await grantRequest(post,repo,'check',{id:captured.grant.id})
      if(access?.active!==true)throw Error()
      return reviewRef.current===captured
    } catch {
      if(reviewRef.current===captured) {
        inspect(null)
        report('Access could not be verified. Reopen the walkthrough if you still have permission.',true)
      }
      return false
    }
  }
  useEffect(()=>{
    if(!review?.grant)return
    let checking=false
    const verify=async()=>{
      if(checking || reviewRef.current!==review)return
      checking=true
      await authorize()
      checking=false
    }
    const close=()=>{
      if(reviewRef.current!==review)return
      inspect(null);report('This shared walkthrough expired.',true)
    }
    const timer=setInterval(verify,20_000)
    const until=setTimeout(close,Math.max(0,Date.parse(review.grant.expiresAt)-Date.now()))
    window.addEventListener('focus',verify)
    return ()=>{clearInterval(timer);clearTimeout(until);window.removeEventListener('focus',verify)}
  },[review,repo.snapshotId])
  useEffect(()=>{onMemory?.(currentMemory(repo,shelf.book))},[repo,shelf.book,onMemory])
  useEffect(()=>{
    // Ready for review in this tab only. Never capture borrowed or imported
    // material, and never silently add raw answers to persistent memory.
    if(reviewRef.current || (!result&&!actionPlan))return
    try {
      const item=summarize(repo,result,result?.plan || actionPlan)
      if(!item.summary && !item.question)return
      const signature=entry=>JSON.stringify([entry.question,entry.references,entry.origin])
      setRecents(list=>[item,...list.filter(entry=>signature(entry)!==signature(item))].slice(0,6))
    } catch {report('A stale walkthrough was excluded from the session.',true)}
  },[result,actionPlan])
  const jump = target=>{setPlaying(false);open(target.id,target.line)}
  const go = async i=>{if(await authorize()){setCursor(i);jump(book.steps[i])}}
  useEffect(()=>{openRef.current=open},[open])
  useLayoutEffect(()=>{onDirty?.(pending || memoryDirty)},[pending,memoryDirty,onDirty])
  useEffect(()=>{if(!active) setPlaying(false)},[active])
  useEffect(()=>{
    if(!draft || draft.token === lastDraft.current) return
    lastDraft.current = draft.token
    inspect(null)
    if(editing.caption.trim() && !confirm('Replace the unfinished chapter text with this draft?')) return
    const target = validateAnchor(repo,draft) ? {id:draft.id,line:draft.line} : {}
    const caption = (['static','hypothesis'].includes(draft.label) ? '['+draft.label+'] ' : '')+String(draft.caption || '')
    setEditing({...blankChapter,...target,caption:caption.slice(0,1500),kind:Object.hasOwn(kinds,draft.kind) ? draft.kind : 'note'})
    if(caption.length > 1500) report('Only the first 1,500 characters fit. Review before adding.',true)
  },[draft])
  useEffect(()=>{
    if(!playing || !active) return
    const step = book.steps[cursor]
    if(!step) { resetPlayback();return }
    openRef.current(step.id,step.line)
    const timer = setTimeout(()=>{
      if(cursor+1 < book.steps.length) setCursor(cursor+1)
      else resetPlayback()
    },step.seconds*1000)
    return ()=>clearTimeout(timer)
  },[playing,active,cursor,book.steps])

  useEffect(()=>{
    if(cursor < 0 || !active) return
    const cue = root.current?.querySelector('.nt-cue')
    if(cue) {
      const top = root.current.querySelector('.nt-top').getBoundingClientRect().bottom
      const box = cue.getBoundingClientRect()
      if(box.top < top+40 || box.bottom > root.current.getBoundingClientRect().bottom)
        root.current.scrollTop += box.top-top-48
    }
  },[active,cursor])
  function persist(value,archive=shelf.archive) {
    try {
      const book = hasBook(value) ? parseHandoff(repo,noExtras(value)) : manifest(repo)
      const next = {...shelf,book,archive}
      if(!repo.hosted && !shelf.locked) {
        try {
          const key = storageKey(repo)
          if(localStorage.getItem(key) !== shelf.raw) throw Error('conflict')
          next.raw = JSON.stringify({book:hasBook(book) ? book : null,archive})
          localStorage.setItem(key,next.raw)
        } catch(e) {
          next.locked = true
          next.warning = (e.message === 'conflict' ? 'Another tab saved this handoff.' : 'Browser storage unavailable.')+
            ' New edits stay in this tab. Export before leaving.'
        }
      }
      setMemoryDirty(Boolean(repo.hosted || next.locked))
      setShelf(next);resetPlayback();setFeedback(null)
      return true
    } catch(e) { report(e.message,true);return false }
  }
  function saveDecision(brief) {
    if(brief.confirmed)brief={...brief,confirmedAt:new Date().toISOString()}
    const supersedes = book.brief.confirmed
    if(supersedes && shelf.archive.length >= 8) { report('Archive full. Remove an old copy before revising.',true);return }
    const archive = supersedes ? [{time:new Date().toISOString(),book},...shelf.archive] : shelf.archive
    if(persist({...book,brief},archive)) {
      setDecision(null)
      report((brief.confirmed ? 'Decision confirmed.' : 'Decision saved.')+(supersedes ? ' The prior decision was archived.' : ''))
    }
  }
  function another() {
    const session=book.session||emptySession()
    if(!book.brief.confirmed)return
    if(persist(withSession({...book,brief:cleanBrief()},{...session,decisions:[book.brief,...session.decisions]}))) {
      report('Saved this decision in Session. Start a separate decision here.')
    }
  }
  function removeDecision() {
    if(confirm('Remove the decision from this draft? Previous exports, archived copies and hosted versions stay unchanged.'))
      persist({...book,brief:cleanBrief()})
  }
  function add(id,at) {
    const {caption,kind,seconds,index} = editing
    const steps = [...book.steps]
    steps[index ?? steps.length] = {id,line:at,caption:caption.trim(),kind,seconds}
    if(persist({...book,steps})) setEditing(blankChapter)
  }
  function change(i,action) {
    const steps = [...book.steps]
    if(action === 'Edit') {
      setEditing({...steps[i],index:i});go(i);scrollTop()
      root.current?.querySelector('textarea')?.focus()
      return
    }
    if(action === 'Remove') {
      if(!confirm('Remove chapter '+(i+1)+'?')) return
      steps.splice(i,1)
    } else {
      const to = i+(action === 'Move up' ? -1 : 1)
      ;[steps[i],steps[to]] = [steps[to],steps[i]]
    }
    persist({...book,steps})
  }
  async function fork() {
    if(!hasBook(noExtras(book))) { report('Restore this attachment, then start a new draft with a chapter or checkpoint.',true);return }
    const time = new Date().toISOString()
    const archive = [...shelf.archive]
    if(hasBook(shelf.book)) archive.unshift({time:review ? new Date(Date.parse(time)-1).toISOString() : time,book:shelf.book})
    if(review && !review.time) archive.unshift({time,book:parseHandoff(repo,noExtras(book))})
    if(archive.length > 8) { report('Archive full. Remove an older local copy before forking.',true);return }
    if(!confirm('Start an editable fork? The original notes and captured board stay in the archive. Optional patches and investigation text are not retained.')) return
    if(review?.grant) {
      if(!review.grant.allowFork)return
      try {
        const current=await grantRequest(post,repo,'fork',{id:review.grant.id,approved:true})
        const verified=await verifyHandoff(repo,current.notebook)
        if(reviewRef.current!==review || JSON.stringify(verified)!==JSON.stringify(book))return
      } catch {inspect(null);report('This walkthrough could not be forked. Recheck access.',true);return}
    }
    // Never promote someone else's confirmations into the local recall index.
    const base=noExtras(book)
    const copy = {...(review && !review.time && base.session ?
      withSession(base,{...base.session,decisions:[]}) : base),parent:review?.time || time,brief:{...book.brief,confirmed:false}}
    if(persist(copy,archive)) { inspect(null);report('Editable fork. Review the rationale before confirming it.') }
  }
  async function read(input) {
    if(!input) return
    setReading(true)
    try {
      if(input.size > 1000000) throw Error('Maximum import size is 1 MB.')
      const data = JSON.parse(await input.text())
      if(data?.type === 'trace') {
        const run = trace(repo,data)
        if(runs.some(r=>r.runId === run.runId)) throw Error('This run ID is already open. Choose a distinct run.')
        if(runs.length === 2 && !confirm('Replace run B with this trace?')) return
        setRuns([...runs.slice(0,1),run]);select('Traces')
      } else {
        const imported = await verifyHandoff(repo,data)
        inspect({book:imported})
        report('Read-only import. Source references match; authorship and claims are unverified.')
      }
    } catch(e) { report(e instanceof SyntaxError ? 'Invalid JSON. Check the file and try again.' : e.message,true) }
    finally { setReading(false) }
  }
  function capture() {
    if(book.context && !confirm('Replace the captured board with the current design?')) return
    const session={...(book.session||emptySession()),cursor:referencesFor(repo,[{id:focus,line}])[0]}
    if(persist(withSession({...book,context:boardOnly(context)},session))) report('Board checkpoint captured.')
  }
  function restore() {
    if(!confirm('Replace the matching fields on your board with this checkpoint? No code runs and no model is called.')) return
    try {
      resetPlayback()
      onRestore(book.context)
      if(book.session?.cursor)open(book.session.cursor.id,book.session.cursor.line)
      report('Restored the captured board fields.')
    } catch(e) { report(e.message,true) }
  }
  const importFile = ()=>{if(!reading) file.current?.click()}
  return <>
    {visible == null && <button className="notebook" onClick={()=>show(!active)} title="Handoff and traces"><BookOpen/>Handoff</button>}
    {active && <section aria-label="Handoff notebook" ref={root} className={'notes nt'+(visible == null ? '' : ' nt-embedded')}>
      <input ref={file} type="file" aria-label="Import handoff or trace" hidden accept=".json,application/json"
        onChange={e=>{read(e.target.files[0]);e.target.value=''}}/>
      <div className="nt-top">
        <div className="nt-row">
          <strong title={repo.commit || repo.digest || repo.revision}>{sourceLabel(repo)}</strong>
          {visible == null && <button title="Close handoff" onClick={()=>show(false)}><X/></button>}
        </div>
        <div className="nt-tabs" role="group" aria-label="Notebook sections">
          {['Tour','Decision','Session','Traces','Share'].map(name=>
            <button key={name} aria-pressed={name === tab} onClick={()=>select(name)}>{name}</button>)}
        </div>
        {review && <div className="nt-row">
          <small>{review.grant?'Team walkthrough':review.time ? 'Archived' : 'Imported'} · read only</small>
          <button onClick={()=>inspect(null)}>Back to draft</button>
        </div>}
        {shelf.warning && <p role="alert" className="nt-alert">{shelf.warning}</p>}
        {reading && <p role="status">Checking source references…</p>}
        {feedback && <div className="nt-feedback">
          <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'nt-alert' : ''}>{feedback.message}</p>
          <button aria-label="Dismiss message" onClick={()=>setFeedback(null)}><X/></button>
        </div>}
      </div>
      {!review && !shelf.warning && tab !== 'Traces' &&
        <p>{repo.connector==='github-app' ? 'Private import. Hosted saves and sharing are disabled.' : repo.hosted ? 'Session only. Use Share to save privately or export.' : 'Saved to this browser when you add or confirm.'}</p>}
      {tab === 'Tour' && <>
        {!review && <ChapterEditor {...{focus,line,edit:editing,setEdit:setEditing,add}} cancel={()=>setEditing(blankChapter)}/>}
        <Tour steps={book.steps} {...{cursor,playing,go,change,repo,onInspect}} canEdit={!review && !editing.caption.trim() && editing.index == null}
          play={async()=>{if(playing){setPlaying(false);return}if(!await authorize())return;if(cursor < 0) setCursor(0);setPlaying(true)}}/>
        <Board saved={book.context} current={context} capture={!review && context && capture}
          restore={!review?.grant && onRestore && restore} remove={!review && (()=>persist(withSession({...book,context:undefined},
            {...(book.session||emptySession()),cursor:undefined})))}/>
        {review && book.context?.canvas && <BoardPreview {...{repo,book}}/>}
        {review?.grant && book.context?.proposal && <div className="nt-item">
          <strong>Proposed change · not applied</strong>
          <p>{book.context.proposal.alternative}</p><p>{book.context.proposal.invariant}</p>
          <p>{book.context.proposal.scenario}</p><p>{book.context.proposal.rollback}</p>
        </div>}
        {review?.grant && book.context?.investigation && <details>
          <summary><ChevronDown/>Shared investigation</summary>
          <p>{book.context.investigation.question}</p>
          {book.context.investigation.steps.map((s,i)=><div className="nt-item" key={i}>
            <small>{s.label} · {s.id}:{s.line}</small><p>{s.caption}</p>
          </div>)}
        </details>}
        {((!review && recents.length>0) || book.session?.entries?.length>0 || book.session?.decisions?.length>0) && <button className="nt-link" onClick={()=>select('Session')}>
          {book.session?.entries?.length ? 'Replay saved investigations' : 'Review session & actions'}</button>}
        {book.brief.title && <button className="nt-link" onClick={()=>select('Decision')}>
          {book.brief.confirmed ? 'Recorded decision' : 'Draft'}: {book.brief.title}</button>}
        {hasBook(book) && <div className="nt-row">
          {(!review?.grant || review.grant.allowFork) && <button disabled={pending} onClick={fork}><GitFork/>Fork</button>}
          {!review?.grant && <button onClick={()=>select('Share')}>Review & export</button>}
        </div>}
        {book.parent && <p>Forked from {book.parent}</p>}
        {shelf.archive.length > 0 && <details>
          <summary><ChevronDown/>Original copies ({shelf.archive.length})</summary>
          {shelf.archive.map((item,i)=><div className="nt-row" key={i}>
            <button onClick={()=>inspect(item)}>{item.book.brief.title || item.book.steps[0]?.caption.slice(0,50) || 'Board'} · {new Date(item.time).toLocaleString()}</button>
            {!review && <button title="Remove archived copy" aria-label={'Remove archived copy '+(i+1)} onClick={()=>{
              if(confirm('Remove this archived copy from this device?')) persist(shelf.book,shelf.archive.filter((_,j)=>j !== i))
            }}><Trash2/></button>}
          </div>)}
        </details>}
        {delta.length > 0 && <details>
          <summary><ChevronDown/>{delta.length} changed files</summary>
          {delta.map(d=><p key={d.id}>{d.kind} · {d.id}</p>)}
          <p>Full rebuild: changed imports can affect other files. The index is rebuilt from the selected source so outdated links are not reused.</p>
          <p>Earlier chapters stay with their original revision.</p>
        </details>}
        {!repo.hosted && <History repo={repo} open={onInspect || open}/>}
      </>}
      {tab === 'Decision' && <Decision {...{repo,focus,line,another}} inspect={onInspect || open} brief={book.brief} edit={review ? null : decision} locked={!!review}
        update={setDecision} save={saveDecision} remove={removeDecision} proposal={book.context?.proposal || context?.proposal}/>}
      {tab === 'Session' && <Session {...{repo,book,persist,report,authorize}} recent={recents} locked={!!review}
        edit={summary} setEdit={setSummary} previous={pending} showDecision={()=>select('Decision')}
        inspect={onInspect || open} replay={onReplay && (plan=>{resetPlayback();onReplay(plan)})}/>}
      {tab === 'Traces' && <Traces {...{runs,importFile,repo}} jump={e=>onInspect ? onInspect(e.id,e.line) : jump(e)} remove={i=>setRuns(runs.filter((_,j)=>j !== i))}/>}
      {tab === 'Share' && review?.grant && <p>This walkthrough is read-only. {review.grant.allowFork?
        'Use Fork on Tour to start an independent copy.':'Export and forking are not permitted.'}</p>}
      {tab === 'Share' && !review?.grant && <Share {...{book,repo,post,pending,importFile,report,queued,setQueued,inspect}} locked={!!review} context={review ? book.context : context}
        onSaved={saved=>{
          // History can finish after a new edit or fork. Only its exact book
          // can be marked saved, not the draft visible when the call began.
          if(saved===latestBook.current)setMemoryDirty(false)
        }}/>}
    </section>}
  </>
}
