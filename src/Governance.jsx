import React,{useEffect,useRef,useState} from 'react'
import {ChevronDown,Download,RefreshCw,ShieldCheck,Trash2} from 'lucide-react'
import {download} from './evidence.js'
import './governance.css'

const labels={models:'Model requests and voice',sharing:'Walkthroughs and live collaboration',
  sync:'Repository sync',runs:'Approved experiments',exports:'Source and artifact exports (not the audit log)'}
const captions={policy:'Permission or retention change','export-save':'Private archive export',
  'export-audit':'Audit page export',expire:'Automatic expiry',run:'Experiment',share:'Walkthrough grant',
  revoke:'Grant revocation',fork:'Walkthrough fork',live:'Live session',save:'Private save',restore:'Open private save'}
const when=value=>new Date(value).toLocaleString()
const short=id=>id.slice(0,8)
const panes={policy:'Access & retention',saves:'My saves',audit:'Activity'}
const receiptNote=r=>r.auditIncomplete?'The final audit entry was not confirmed. Check the save or policy status.':
  r.receipt?'Receipt '+short(r.receipt.id)+' · '+when(r.receipt.time):''

export default function Governance({post,load,changed}) {
  const [access,setAccess]=useState(null),[draft,setDraft]=useState(null),[tab,setTab]=useState('policy')
  const [page,setPage]=useState(null),[pages,setPages]=useState([null])
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [selected,setSelected]=useState(''),[confirmation,setConfirmation]=useState('')
  const request=useRef(null)
  useEffect(()=>()=>request.current?.abort(),[])
  async function run(work) {
    if(request.current)return
    const controller=request.current=new AbortController()
    setBusy(true);setError('');setNotice('')
    try{await work((op,params={})=>post('governance',{op,...params},controller.signal))}
    catch(e){if(!controller.signal.aborted)setError(e.message||'Refresh to check the current status.')}
    finally{request.current=null;setBusy(false)}
  }
  function refresh(next=tab,stack=[null]) {
    run(async call=>{
      const info=await call('status')
      const data=next==='policy'?null:await call(next,{cursor:stack.at(-1)})
      setTab(next);setPages(stack);setPage(data);setAccess(info);setDraft(info.policy)
      setSelected('');setConfirmation('')
    })
  }
  function apply() {
    if(!confirm('Apply these permissions now? Existing voice and live sessions will disconnect. Retention only affects future saves.'))return
    run(async call=>{
      const result=await call('policy',{approved:true,policy:draft})
      setAccess({...access,policy:result.policy});setDraft(result.policy)
      setNotice('Policy saved. '+receiptNote(result))
    })
  }
  function exportPage() {
    if(!confirm('Download up to 20 events from this activity page? This includes action times and private save identifiers.'))return
    run(async call=>{
      const result=await call('export-audit',{cursor:pages.at(-1),approved:true})
      download('traceboard-activity-'+short(result.receipt.id)+'.json',
        JSON.stringify({format:'traceboard-activity@1',events:result.items,receipt:result.receipt},null,2))
      setNotice('Activity download prepared. '+receiptNote(result))
    })
  }
  function archive({time,id}) {
    if(!confirm('Download this private save including all indexed source files and any saved notebook? Keep this copy private.'))return
    run(async call=>{
      const result=await call('export-save',{time,id,approved:true})
      download('traceboard-private-'+short(id)+'.json',JSON.stringify(result.archive))
      setNotice('Source archive prepared. '+receiptNote(result))
    })
  }
  function remove({time,id}) {
    if(confirmation!==short(id)||selected!==id)return
    run(async call=>{
      const result=await call('delete',{time,id,confirmId:id,approved:true})
      const state=result.status==='completed'?'Private object deletion confirmed.':
        result.status==='pending'?'Access blocked. Storage deletion is pending.':'Deletion queued. Refresh to check whether access is blocked.'
      setNotice(state+' '+receiptNote(result))
      setSelected('');setConfirmation('');changed()
      setPage(await call('saves',{cursor:pages.at(-1)}))
    })
  }
  const owner=access?.can.manage
  return <details className="governance" onToggle={e=>{
    if(e.currentTarget.open&&!access)refresh()
  }}>
    <summary><ShieldCheck/>Workspace controls<ChevronDown/></summary>
    <fieldset disabled={busy}>
      <div className="row">
        {Object.entries(panes).map(([key,title])=><button key={key} aria-pressed={tab===key}
          onClick={()=>refresh(key)}>{title}</button>)}
        <button title="Refresh workspace controls" aria-label="Refresh workspace controls"
          onClick={()=>refresh(tab,pages)}><RefreshCw/></button>
      </div>
      {busy&&<p role="status">Checking workspace…</p>}
      {error&&<p role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      {access&&<small>Private workspace · {access.role} · demo ends {when(access.expiresAt)}</small>}
      {access&&tab==='policy'&&<>
        <p>These permissions can only narrow your assigned role. They never grant another account access to your source.</p>
        <label>Keep new private saves for
          <select disabled={!owner} value={draft.hours} onChange={e=>setDraft({...draft,hours:Number(e.target.value)})}>
            {access.durations.map(hours=><option key={hours} value={hours}>{hours} hour{hours>1?'s':''}</option>)}
          </select>
        </label>
        <small>The demo deadline wins if earlier. Existing saves keep their original expiry. Expired saves cannot reopen while file deletion is pending.</small>
        {Object.entries(labels).map(([key,label])=><label className="gov-toggle" key={key}>
          <input type="checkbox" disabled={!owner||key==='runs'&&!access.runEnabled}
            checked={key==='runs'&&!access.runEnabled?false:owner?draft[key]:access.can[key]}
            onChange={e=>setDraft({...draft,[key]:e.target.checked})}/>{label}{key==='runs'&&!access.runEnabled?' (deployment disabled)':''}
        </label>)}
        <small>Sharing off pauses access. To revoke a specific grant permanently, use Handoff → Share. Run approval and source checks still apply.</small>
        {owner?<button className="primary" disabled={JSON.stringify(draft)===JSON.stringify(access.policy)} onClick={apply}>Apply policy</button>:
          <p>Your role is managed by the deployment owner.</p>}
      </>}
      {tab==='saves'&&page&&<>
        <p>Deleting a save removes its private source and saved handoff. It does not erase open browser copies, separate saves, exports or walkthrough grants.</p>
        {!page.items.length&&<p>No private saves on this page.</p>}
        {page.items.map(item=><article key={item.id}>
          <strong>{item.revision||short(item.id)}{item.hasNotebook?' · handoff':''} · {item.status}</strong>
          <small>Saved {when(item.time)}{item.expiresAt?' · expires '+when(item.expiresAt):''}
            {item.completedAt?' · removed '+when(item.completedAt):''}</small>
          <div className="row">
            {item.status==='available'&&<>
              <button onClick={()=>load('restore',{id:item.id,time:item.time})}>Open</button>
              {owner&&access.policy.exports&&<button onClick={()=>archive(item)}><Download/>Source archive</button>}
            </>}
            {owner&&item.status!=='completed'&&<button className="danger" onClick={()=>{setSelected(item.id);setConfirmation('')}}>
              <Trash2/>{item.status==='pending'?'Retry deletion':'Delete'}</button>}
          </div>
          {selected===item.id&&<div>
            <label>Type {short(item.id)} to permanently remove this private save
              <input autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)} maxLength={8}/>
            </label>
            <div className="row">
              <button className="danger" disabled={confirmation!==short(item.id)} onClick={()=>remove(item)}>Permanently delete</button>
              <button onClick={()=>setSelected('')}>Cancel</button>
            </div>
          </div>}
        </article>)}
      </>}
      {tab==='audit'&&page&&<>
        <p>Only your events. “Approved” records consent, not success. “Prepared” means an export was authorized, not that a file was saved.</p>
        {owner&&<button className="secondary" disabled={!page.items.length} onClick={exportPage}><Download/>Export this page</button>}
        {!page.items.length&&<p>No events on this page.</p>}
        {page.items.map(item=><article key={item.id}>
          <strong>{captions[item.action]||item.action.replaceAll('-',' ')} · {item.state}</strong>
          <small>{when(item.time)} · receipt {short(item.id)}{item.saveId?' · save '+short(item.saveId):''}</small>
        </article>)}
      </>}
      {page&&<div className="row">
        <button disabled={pages.length<2} onClick={()=>refresh(tab,pages.slice(0,-1))}>Newer</button>
        <small>Page {pages.length}</small>
        <button disabled={!page.cursor} onClick={()=>refresh(tab,[...pages,page.cursor])}>Older</button>
      </div>}
    </fieldset>
  </details>
}
