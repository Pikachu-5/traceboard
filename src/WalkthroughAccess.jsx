import React,{useRef,useState} from 'react'
import {ChevronDown,Copy,LockKeyhole} from 'lucide-react'
import {verifyHandoff} from './evidence.js'

export function grantRequest(post,repo,op,fields={},signal) {
  return post('walkthrough',{op,...fields,...(['issue','open','fork','check'].includes(op) ?
    {snapshotId:repo.snapshotId,revision:repo.revision} : {})},signal)
}

function CopyValue({value,label,report}) {
  return <div className="nt-row nt-copy">
    <input aria-label={label} value={value} readOnly onClick={e=>e.target.select()}/>
    <button aria-label={'Copy '+label} onClick={async()=>{
      try {await navigator.clipboard.writeText(value);report('Copied '+label+'.')}
      catch {report('Select the text and copy it manually.',true)}
    }}><Copy/></button>
  </div>
}

export default function WalkthroughAccess({repo,post,preview,pending,inspect,report,boardOnly=false}) {
  const [member,setMember]=useState(''),[recipient,setRecipient]=useState(''),[code,setCode]=useState('')
  const [fork,setFork]=useState(false),[issued,setIssued]=useState(null),[busy,setBusy]=useState(false)
  const [allowLive,setLive]=useState(boardOnly)
  const restricted=repo.access==='installation' || repo.connector==='github-app'
  function live(code) {
    // Prefill only. Each participant must opt into sending a cursor separately.
    window.dispatchEvent(new CustomEvent('traceboard-live',{detail:{code,snapshotId:repo.snapshotId}}))
  }
  const [page,setPage]=useState(null),attempt=useRef(null)
  const call=(op,body)=>grantRequest(post,repo,op,body)
  async function run(action) {
    if(busy)return
    setBusy(true)
    try {await action()} catch(e) {report(e.message,true)}
    finally {setBusy(false)}
  }
  async function issue() {
    const notebook=await verifyHandoff(repo,preview)
    const viewer=recipient.trim()
    const details={notebook,recipient:viewer,allowFork:fork,allowLive}
    if(!confirm('Share the preview above with member '+viewer+' for up to 24 hours? '+
      (fork?'They can keep an independent copy after you revoke access. ':'The walkthrough is read-only. ')+
      (allowLive?'Both members can join a separate shared ink layer until this grant ends. ':'')+
      'Only use an ID confirmed with your teammate.'))return
    const key=JSON.stringify(details)
    if(attempt.current?.key!==key)attempt.current={key,requestId:crypto.randomUUID()}
    const {grant}=await call('issue',{...details,approved:true,requestId:attempt.current.requestId})
    setIssued(grant);setPage(null);attempt.current=null
    report('Access granted. Give the walkthrough code below to that member privately.')
  }
  async function revoke(grant) {
    if(!confirm('Revoke future access for this member? Previously copied material cannot be recalled.'))return
    const {revoked}=await call('revoke',{id:grant.id,approved:true})
    if(!revoked)throw Error('Revocation not confirmed. Refresh access and try again.')
    if(issued?.id===grant.id)setIssued(null)
    if(page)setPage({...page,items:page.items.filter(item=>item.id!==grant.id)})
    report('Access revoked. Future reads of this walkthrough are blocked.')
  }
  async function accept() {
    const {notebook,grant}=await call('open',{id:code.trim()})
    const book=await verifyHandoff(repo,notebook)
    inspect({book,grant})
    report('Viewing a teammate’s handoff. Source matches; claims and authorship are not independently verified.')
  }
  const grantRow=grant=><div className="nt-access" key={grant.id}>
    <small>Member {grant.recipient} · {grant.revision} · {grant.allowFork?'Can fork':'Read only'}</small>
    <CopyValue value={grant.id} label="walkthrough code" report={report}/>
    {grant.allowLive && !restricted && <button onClick={()=>live(grant.id)}>Join live board</button>}
    <small>Expires {new Date(grant.expiresAt).toLocaleString()}</small>
    <button disabled={busy} onClick={()=>run(()=>revoke(grant))}>Revoke access</button>
  </div>
  return <div className="nt-item">
    <strong><LockKeyhole size={14}/> Team access</strong>
    <p>Only an invited account with the same project, files and commit can open a walkthrough. No source snapshot is transferred.</p>
    {restricted ? <p>GitHub App imports stay private. Existing grants can still be revoked below.</p> : <>
    {!boardOnly && <details>
      <summary><ChevronDown/>Open a teammate’s walkthrough</summary>
      <button disabled={busy} onClick={()=>run(async()=>setMember((await call('identity')).memberId))}>Show my member ID</button>
      {member && <CopyValue value={member} label="member ID" report={report}/>}
      <label className="nt-field">Walkthrough code
        <input value={code} autoComplete="off" onChange={e=>setCode(e.target.value)} maxLength={80}/>
      </label>
      <button disabled={busy || pending || !code.trim()} onClick={()=>run(accept)}>Open read-only</button>
      <button disabled={busy || pending || !code.trim()} onClick={()=>live(code.trim())}>Join live board if permitted</button>
    </details>}
    {boardOnly && <>
      <button disabled={busy} onClick={()=>run(async()=>setMember((await call('identity')).memberId))}>Show my member ID</button>
      {member && <CopyValue value={member} label="member ID" report={report}/>}
    </>}
    <details>
      <summary><ChevronDown/>Share with one member</summary>
      {boardOnly?<p>Shares only the repository identity and a blank live board for up to 24 hours. Your source, chat and private drawings stay separate.</p>:<p>The reviewed JSON above may contain private notes, paths and captions. Access lasts up to 24 hours or until the workspace closes. Revocation cannot erase existing copies.</p>}
      <label className="nt-field">Recipient’s member ID
        <input value={recipient} autoComplete="off" onChange={e=>setRecipient(e.target.value)} maxLength={40}/>
      </label>
      {!boardOnly && <><label className="nt-check"><input type="checkbox" checked={fork} onChange={e=>setFork(e.target.checked)}/>
        Allow an independent fork they can keep and export</label>
      <label className="nt-check"><input type="checkbox" checked={allowLive} onChange={e=>setLive(e.target.checked)}/>
        Allow a live board with named cursors and shared ink</label></>}
      {allowLive && <p>Each person joins explicitly. Only shared strokes are stored with the grant. Revoking ends the session and deletes the shared layer, not existing copies.</p>}
      <button disabled={busy || !preview || pending || !recipient.trim()} onClick={()=>run(issue)}>Grant access</button>
      {issued && grantRow(issued)}
    </details>
    </>}
    <details>
      <summary><ChevronDown/>Manage access across projects</summary>
      <button disabled={busy} onClick={()=>run(async()=>setPage(await call('list')))}>Refresh my grants</button>
      {page?.items.map(grantRow)}
      {page && !page.items.length && <p>No active grants on this page.</p>}
      {page?.cursor && <button disabled={busy} onClick={()=>run(async()=>setPage(await call('list',{cursor:page.cursor})))}>Next page</button>}
    </details>
  </div>
}
