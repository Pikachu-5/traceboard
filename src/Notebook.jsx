import './notebook.css'
import Traces from './TraceEvidence.jsx'
import React,{useEffect,useRef,useState} from 'react'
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
const hasBook = book => Boolean(book.steps.length || Object.keys(book.context || {}).length ||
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
          found.push({...old,steps,brief:cleanBrief(old.brief)})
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

function Decision({brief,edit,update,save,remove,locked,proposal}) {
  const shown = edit || brief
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
    <p>{shown.confirmed ? 'Confirmed by '+shown.author+' (self-reported)' : 'Not confirmed'}</p>
    {!locked && <div className="nt-row">
      <button className="nt-main" disabled={!edit} onClick={()=>save(shown)}>Save decision</button>
      <button disabled={shown.confirmed || ![shown.author,shown.title,shown.why].every(v=>v.trim())}
        onClick={()=>save({...shown,confirmed:true})}>Confirm decision</button>
      {edit && <button onClick={()=>update(null)}>Cancel</button>}
      {!edit && Object.keys(briefFields).some(k=>brief[k]) && <button onClick={remove}>Remove decision</button>}
    </div>}
  </>
}

function Share({repo,book,context,post,pending,importFile,report,queued,setQueued,onSaved}) {
  const [patch,setPatch] = useState(false), [trail,setTrail] = useState(false), [busy,setBusy] = useState(false)
  const extras = { ...(patch && context?.patch ? {patch:context.patch} : {}),
    ...(trail && context?.investigation ? {investigation:context.investigation} : {}) }
  let preview, problem
  try {
    preview = parseHandoff(repo,{...book,context:{...boardOnly(book.context),...extras}})
  } catch(e) { problem = e.message }
  async function send(hosted) {
    if(hosted && !confirm('Store a private copy of this source snapshot and the handoff shown below in hosted history? This includes the indexed source files.')) return
    if(!hosted && (patch || trail) && !confirm('Include the selected evidence in this download? It may contain source code, private data or model-generated claims.')) return
    setBusy(true)
    try {
      const checked = await verifyHandoff(repo,preview)
      if(hosted) {
        const job = await post('save',{snapshotId:repo.snapshotId,revision:repo.revision,notebook:checked})
        if(!job?.id) throw Error('No save receipt. Check private history before retrying.')
        setQueued({id:job.id,book})
        report('Private save queued. Check history before closing.')
      } else {
        download('traceboard-'+(repo.commit || repo.revision).slice(0,12)+'.json',JSON.stringify(checked))
        report('Handoff prepared. Open the exact source snapshot before importing it.')
      }
      setPatch(false);setTrail(false)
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
        {repo.hosted && post && repo.snapshotId &&
          <button disabled={!preview || pending || busy || patch || trail || queued?.book === book} onClick={()=>send(true)}>Save privately</button>}
      </div>
      {repo.hosted && <p>Private save stores indexed source with this handoff. Patches and investigation text are download-only.</p>}
    </div>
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
  repo,focus,line,open,delta=[],visible,onVisibilityChange,context,onRestore,onInspect,onDirty,post,draft
}) {
  const [shelf,setShelf] = useState(()=>readShelf(repo))
  const [memoryDirty,setMemoryDirty] = useState(false), [queued,setQueued] = useState(null)
  const [review,setReview] = useState(null), [shown,setShown] = useState(false), [tab,setTab] = useState('Tour')
  const [editing,setEditing] = useState(blankChapter), [decision,setDecision] = useState(null)
  const [runs,setRuns] = useState([]), [cursor,setCursor] = useState(-1), [playing,setPlaying] = useState(false)
  const [feedback,setFeedback] = useState(null), [reading,setReading] = useState(false)
  const file = useRef(null), root = useRef(null), lastDraft = useRef(null), openRef = useRef(open)
  const active = visible ?? shown
  const book = review?.book || shelf.book
  const pending = Boolean(decision || editing.index != null || editing.caption.trim())
  const report = (message,error=false)=>setFeedback({message,error})
  const show = onVisibilityChange || setShown
  const resetPlayback = ()=>{setCursor(-1);setPlaying(false)}
  const scrollTop = ()=>{if(root.current) root.current.scrollTop = 0}
  const select = name=>{setPlaying(false);setTab(name);setFeedback(null);scrollTop()}
  const inspect = item=>{resetPlayback();setReview(item);select('Tour')}
  const jump = target=>{setPlaying(false);open(target.id,target.line)}
  const go = i=>{setCursor(i);jump(book.steps[i])}
  useEffect(()=>{openRef.current=open},[open])
  useEffect(()=>{onDirty?.(pending || memoryDirty)},[pending,memoryDirty,onDirty])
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
    const supersedes = book.brief.confirmed
    if(supersedes && shelf.archive.length >= 8) { report('Archive full. Remove an old copy before revising.',true);return }
    const archive = supersedes ? [{time:new Date().toISOString(),book},...shelf.archive] : shelf.archive
    if(persist({...book,brief},archive)) {
      setDecision(null)
      report((brief.confirmed ? 'Decision confirmed.' : 'Decision saved.')+(supersedes ? ' The prior decision was archived.' : ''))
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
  function fork() {
    if(!hasBook(noExtras(book))) { report('Restore this attachment, then start a new draft with a chapter or checkpoint.',true);return }
    const time = new Date().toISOString()
    const archive = [...shelf.archive]
    if(hasBook(shelf.book)) archive.unshift({time:review ? new Date(Date.parse(time)-1).toISOString() : time,book:shelf.book})
    if(review && !review.time) archive.unshift({time,book:parseHandoff(repo,noExtras(book))})
    if(archive.length > 8) { report('Archive full. Remove an older local copy before forking.',true);return }
    if(!confirm('Start an editable fork? The original notes and captured board stay in the archive. Optional patches and investigation text are not retained.')) return
    const copy = {...noExtras(book),parent:review?.time || time,brief:{...book.brief,confirmed:false}}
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
    if(persist({...book,context:boardOnly(context)})) report('Board checkpoint captured.')
  }
  function restore() {
    if(!confirm('Replace the matching fields on your board with this checkpoint? No code runs and no model is called.')) return
    try {
      resetPlayback()
      onRestore(book.context)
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
          {['Tour','Decision','Traces','Share'].map(name=>
            <button key={name} aria-pressed={name === tab} onClick={()=>select(name)}>{name}</button>)}
        </div>
        {review && <div className="nt-row">
          <small>{review.time ? 'Archived' : 'Imported'} · read only</small>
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
        <p>{repo.hosted ? 'Session only. Use Share to save privately or export.' : 'Saved to this browser when you add or confirm.'}</p>}
      {tab === 'Tour' && <>
        {!review && <ChapterEditor {...{focus,line,edit:editing,setEdit:setEditing,add}} cancel={()=>setEditing(blankChapter)}/>}
        <Tour steps={book.steps} {...{cursor,playing,go,change,repo,onInspect}} canEdit={!review && !editing.caption.trim() && editing.index == null}
          play={()=>{if(cursor < 0) setCursor(0);setPlaying(!playing)}}/>
        <Board saved={book.context} current={context} capture={!review && context && capture}
          restore={onRestore && restore} remove={!review && (()=>persist({...book,context:undefined}))}/>
        {book.brief.title && <button className="nt-link" onClick={()=>select('Decision')}>
          {book.brief.confirmed ? 'Recorded decision' : 'Draft'}: {book.brief.title}</button>}
        {hasBook(book) && <div className="nt-row">
          <button disabled={pending} onClick={fork}><GitFork/>Fork</button>
          <button onClick={()=>select('Share')}>Review & export</button>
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
          <p>Earlier chapters stay with their original revision.</p>
        </details>}
        {!repo.hosted && <History repo={repo} open={onInspect || open}/>}
      </>}
      {tab === 'Decision' && <Decision brief={book.brief} edit={review ? null : decision} locked={!!review}
        update={setDecision} save={saveDecision} remove={removeDecision} proposal={book.context?.proposal || context?.proposal}/>}
      {tab === 'Traces' && <Traces {...{runs,importFile,repo}} jump={e=>onInspect ? onInspect(e.id,e.line) : jump(e)} remove={i=>setRuns(runs.filter((_,j)=>j !== i))}/>}
      {tab === 'Share' && <Share {...{book,repo,post,pending,importFile,report,queued,setQueued}} context={review ? book.context : context}
        onSaved={saved=>{if(saved === shelf.book) setMemoryDirty(false)}}/>}
    </section>}
  </>
}
