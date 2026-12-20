import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Download,Square,WandSparkles} from 'lucide-react'
import {download} from './evidence.js'
import RewriteDiff from './micro/RewriteDiff.jsx'
import Experiment from './Experiment.jsx'
import {applyPatch,createTwoFilesPatch} from 'diff'
import {sensitive} from './investigation.js'
import {bytes,digest,editPreview,reviewedModel,suggestedTests,supports} from './workspace.js'

function Diff({text}) {
  return <pre className="diff" aria-label="Unified diff">{text.split('\n').map((s,i)=>
    <span key={i} className={s.startsWith('@@')?'hunk':i<=2?'':s[0]==='+'?'add':s[0]==='-'?'remove':''}>{s+'\n'}</span>)}</pre>
}

function ModelPatch({repo,id,post,initial,onCandidate}) {
  const file=repo.nodes.find(n=>n.id===id),source=repo.files[id]
  const [question,setQuestion]=useState(initial.slice(0,1000)),[issue,setIssue]=useState('')
  const [busy,wait]=useState(false),request=useRef(null)
  const tooBig=bytes(source)>32000
  const privateData=sensitive(source)||sensitive(id)||sensitive(question)
  useEffect(()=>()=>request.current?.abort(),[])
  async function generate() {
    if (!confirm('Send all '+bytes(source)+' bytes of '+id+' and your request to '+reviewedModel(repo,'patch')+'? This is a paid request. No patch will be applied.')) return
    const c=request.current=new AbortController()
    wait(true);setIssue('')
    try {
      const next=await post('patch',{
        snapshotId:repo.snapshotId,revision:repo.revision,id,hash:file.hash,question,consent:true
      },c.signal)
      if(c.signal.aborted)return
      if(next.id!==id || next.hash!==file.hash || typeof next.after!=='string' || bytes(next.after)>200000 || next.verified!==false)
        throw Error('The response does not match this base. No edits were made.')
      const preview=editPreview(repo,id,next.after)
      if (!preview.diff) throw Error(preview.issue||'No changes proposed.')
      onCandidate(next)
    } catch(e) {
      setIssue(c.signal.aborted?'Stopped waiting. Previously sent requests may incur charges.':e.message)
    } finally {
      if(request.current===c) {wait(false);request.current=null}
    }
  }
  if (!supports(repo,'patch')) return <p>Bedrock patch generation is off. Edit this copy manually.</p>
  return <details>
    <summary>Generate a proposed edit</summary>
    <label>Request<textarea rows={3} disabled={busy} maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)}/></label>
    <p>The entire original file and your request go to {reviewedModel(repo,'patch')}. Review them first. Charges apply.</p>
    <details><summary>Review {id} · {bytes(source)} bytes</summary><pre>{source}</pre></details>
    {tooBig&&<p>Choose a file under 32,000 bytes.</p>}
    {privateData&&<p role="alert">Possible credentials found. This content cannot be sent.</p>}
    {busy?<button onClick={()=>request.current?.abort()}><Square/>Stop</button>:
      <button className="primary" disabled={!file.hash||!source.trim()||tooBig||privateData||!question.trim()} onClick={generate}><WandSparkles/>Review and send</button>}
    {issue&&<p role="alert">{issue}</p>}
  </details>
}

export default function Patch({repo,post,edit,setEdit,patch,setPatch,proposal,current,begin,close,handoff,note,initialRequest}) {
  const id=edit?.id||patch?.id,source=repo.files[id]
  const liveCopy=useRef(null)
  liveCopy.current=edit
  const p=proposal?.id===id?proposal:null
  const preview=useMemo(()=>edit?editPreview(repo,id,edit.text):null,[repo,id,edit])
  const [review,setReview]=useState(null)
  const [hashError,setHashError]=useState('')
  const tests=useMemo(()=>p?.tests||suggestedTests(repo,id).slice(0,4),[repo,id,p])
  useEffect(()=>{
    let alive=true
    setHashError('')
    if(!edit)return
    if(!preview.diff) {setPatch(null);return}
    digest(preview.diff).then(hash=>{if(alive)setPatch({id,diff:preview.diff,hash})}).catch(()=>{
      if(alive)setHashError('SHA-256 unavailable. Open Traceboard on localhost or HTTPS to capture this diff.')
    })
    return ()=>{alive=false}
  },[id,preview,edit])
  const diff=edit?preview.diff:patch?.diff
  const dirty=edit?source!==edit.text:true
  const prompt=p?[p.title,p.operation==='remove'?'Remove dependency '+p.targetId:p.operation==='insert'?'Insert before '+p.targetId:'',
    p.alternative,p.invariant&&'Preserve: '+p.invariant,p.scenario].filter(Boolean).join('\n'):''
  const matching=patch?.diff===diff&&patch?.id===id
  const candidate=edit?.candidate
  function change(text,generated=null){setPatch(null);setEdit({id,text,candidate:generated})}
  function rollbackDiff() {
    try {
      const undo=createTwoFilesPatch('a/'+id,'b/'+id,preview.after,source,'proposal',repo.revision,{context:3,timeout:350})
      if(!undo || applyPatch(preview.after,undo)!==source) throw Error()
      download('traceboard-'+repo.revision+'-reverse.patch',undo,repo,'reverse')
    } catch {
      setHashError('Could not build a clean reverse diff. Keep the pinned original instead.')
    }
  }
  function discard() {
    if(dirty&&!confirm('Discard this proposed diff? The indexed snapshot is unchanged.')) return
    setEdit(null);setPatch(null);close()
  }
  return <div className="panel-body patch">
    <header><h3>{edit?'Edit a copy':'Restored diff'}</h3><small className="warning">Proposal only</small></header>
    <strong>{id}</strong>
    <p>Base <code>{repo.commit?.slice(0,12)||repo.revision}</code>. {edit?'Only the preview changes.':'Review only. Nothing has been applied.'}</p>
    {current&&current!==id&&<button className="secondary" onClick={()=>begin(current)}>Edit {current} instead</button>}
    {edit&&<>
      <ModelPatch key={id} {...{repo,id,post}} initial={initialRequest||prompt} onCandidate={next=>{
        if(liveCopy.current?.id!==next.id)return
        if(liveCopy.current.text===source||confirm('Replace your current working copy with the proposed edit?'))change(next.after,next)
      }}/>
      <label>Working copy
        <textarea aria-label="Proposed source" spellCheck={false} value={edit.text} maxLength={200000}
          onChange={e=>change(e.target.value)} wrap="off"/>
      </label>
      {candidate&&<>
        <p>{candidate.summary}</p>
        {candidate.tests?.length>0&&<details open><summary>Suggested checks</summary>{candidate.tests.map((s,i)=><p key={i}>{s}</p>)}</details>}
      </>}
      {preview.issue&&<p role="alert">{preview.issue}</p>}
      {hashError&&<p role="alert">{hashError}</p>}
      {diff&&<p>+{preview.added} / −{preview.removed} · Diff applies to the indexed text in memory. This does not verify behavior.</p>}
    </>}
    {diff&&<>
      {edit&&<button className="secondary" onClick={()=>setReview(edit)}>Review individual edits</button>}
      {review&&edit===review&&<RewriteDiff id={id} original={source} suggestion={preview.after}
        close={()=>setReview(null)} update={text=>{if(text!==preview.after)change(text)}}/>}
      <Diff text={diff}/>
      {matching&&<details><summary>SHA-256 of this diff</summary><code>{patch.hash}</code></details>}
      {diff.length>125000&&<p>Export this large patch separately.</p>}
    </>}
    <h3>Verification</h3>
    <p>{tests.length?'Suggested tests: '+tests.join(', '):'No tests selected.'}</p>
    {p?.scenario&&<p>{p.scenario}</p>}
    {p?.invariant&&<p>Expected: {p.invariant}</p>}
    {!repo.capabilities?.judgeGuest&&edit&&diff&&matching&&<Experiment key={JSON.stringify([repo.snapshotId,patch.hash,p?.scenario,p?.invariant,p?.tests])}
      {...{repo,id,patch,post,note}} after={preview.after} proposal={p}/>}
    {!edit&&<p>Imported patches are read-only. Review and edit the original source before testing.</p>}
    {edit&&diff&&<button className="secondary" onClick={rollbackDiff}><Download/>Export reverse diff</button>}
    <p>Rollback: {candidate?.rollback||p?.rollback||'Discard this copy, or restore the pinned base before retesting elsewhere.'}</p>
    <div className="row">
      <button className="danger" onClick={discard}>Discard</button>
      <button onClick={handoff}>Handoff</button>
      <button className="primary" disabled={!diff} onClick={()=>download('traceboard-'+repo.revision+'.patch',diff,repo,'patch')}><Download/>Export patch</button>
    </div>
  </div>
}
