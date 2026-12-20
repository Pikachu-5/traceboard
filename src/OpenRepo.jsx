import {RemotePicker,ZipPicker,SyncWatch} from './SourcePickers.jsx'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ImportCard,SpringCheck} from './micro/ImportCards.jsx'
import StatusMark from './micro/StatusMark.jsx'
import {Check,FolderOpen,X} from 'lucide-react'
import {folderOf} from './workspace.js'
import {inventoryFolder,reviewPage} from './inventory.js'
import {Glyph,TraceMark} from './art/Icons.jsx'
import Governance from './Governance.jsx'
import './repo-entry.css'

function Selection({preview,busy,hosted,hostingRegion,load,clear}) {
  const [path,setPath]=useState(''), [excluded,setExcluded]=useState(new Set())
  const [filter,search]=useState(''),[page,setPage]=useState(0)
  const needle=filter.toLowerCase()
  const groups=useMemo(()=>[...new Set(preview.items.map(i=>folderOf(i.id)))],[preview])
  const inPath=useMemo(()=>path?preview.items.filter(i=>folderOf(i.id)===path):preview.items,[preview,path])
  const selected=useMemo(()=>inPath.filter(i=>!excluded.has(i.id)),[inPath,excluded])
  const size=useMemo(()=>selected.reduce((s,i)=>s+i.file.size,0),[selected])
  const declarations=useMemo(()=>selected.filter(i=>i.id.endsWith('CODEOWNERS')),[selected])
  const tooLarge=size>8e6||selected.length>1500
  const matches=useMemo(()=>needle?inPath.filter(i=>i.id.toLowerCase().includes(needle)):inPath,[inPath,needle])
  const shown=reviewPage(matches,page)
  function toggle(items,include) {
    const next=new Set(excluded)
    items.forEach(i=>include?next.delete(i.id):next.add(i.id))
    setExcluded(next)
  }
  return <>
    <header><b className="folder-name"><FolderOpen/>{preview.name}</b><button disabled={busy} onClick={clear}>Change folder</button></header>
    <p>{preview.items.length} of {preview.total} files supported. {preview.reasons.map(([why,count])=>why+': '+count).join(', ')}</p>
    <div className="fields">
      {groups.length<=200?<select aria-label="Folder scope" value={path} onChange={e=>{setPath(e.target.value);setPage(0)}}>
        <option value="">All folders</option>{groups.map(g=><option key={g}>{g}</option>)}
      </select>:<>
        <input aria-label="Folder scope" placeholder="Top folder (exact name)" list="folder-groups" value={path}
          onChange={e=>{setPath(e.target.value);setPage(0)}}/>
        <datalist id="folder-groups">{groups.filter(g=>g.startsWith(path)).slice(0,200).map(g=><option key={g} value={g}/>)}</datalist>
      </>}
      <input aria-label="Filter file list" value={filter} onChange={e=>{search(e.target.value);setPage(0)}} placeholder="Filter files"/>
    </div>
    <div className="row">
      <small>{matches.length} matching files across all pages</small>
      <button onClick={()=>toggle(matches,true)}>Select matches</button><button onClick={()=>toggle(matches,false)}>Exclude matches</button>
    </div>
    {shown.pages>1&&<div className="row">
      <button disabled={!shown.page} onClick={()=>setPage(shown.page-1)}>Previous files</button>
      <small role="status">{shown.start+1}-{shown.end} of {matches.length}</small>
      <button disabled={shown.page+1>=shown.pages} onClick={()=>setPage(shown.page+1)}>Next files</button>
    </div>}
    <div className="checklist" key={shown.page}>
      {shown.items.map(i=><SpringCheck key={i.id} checked={!excluded.has(i.id)}
        onChange={e=>toggle([i],e.target.checked)}>{i.id}</SpringCheck>)}
    </div>
    {!!declarations.length&&<div className="row"><small>Selected CODEOWNERS may contain names or email addresses.</small>
      <button onClick={()=>toggle(declarations,false)}>Exclude ownership files</button></div>}
    <p className={tooLarge?'warning':''}>{selected.length} selected ({(size/1e6).toFixed(2)} MB). {tooLarge?'Choose fewer files (1,500 files and 8 MB max).':''}</p>
    <p>{hosted?'Selected files will be uploaded to Traceboard in '+hostingRegion+'. Approved model requests are processed in the US.':'Selected files go to this local Traceboard server.'} Check for secrets before you continue. No repository code runs.</p>
    <button className="primary" disabled={busy||!selected.length||tooLarge} onClick={()=>load('folder',{preview,selected})}>
      <Check/>{hosted?'Upload and map selected files':'Map selected files'}
    </button>
  </>
}

export default function OpenRepo({repo,load,close,cancel,busy,issue,post,dirtyRef}) {
  const dialog=useRef(null),picker=useRef(null)
  const [preview,setPreview]=useState(null),[history,setHistory]=useState(null)
  const scan=useRef(null),[scanStatus,setScanStatus]=useState('')
  useEffect(()=>()=>{scan.current?.abort();scan.current=null},[])
  async function review(input) {
    if (!input.files.length) return
    scan.current?.abort()
    const controller=scan.current=new AbortController()
    setError('');setStatus('')
    try {
      const result=await inventoryFolder(input.files,{signal:controller.signal,progress:({stage,done,total})=>
        setScanStatus(stage+' '+done+' / '+total)})
      if (scan.current===controller && !controller.signal.aborted) setPreview(result)
    } catch(e) {
      if (scan.current===controller && !controller.signal.aborted) setError(e.message)
    } finally {
      if (scan.current===controller) {scan.current=null;input.value='';setScanStatus('')}
    }
  }
  const [status,setStatus]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false)
  useEffect(()=>{
    const el=dialog.current
    el.showModal()
    el.querySelector('h2')?.focus({preventScroll:true})
    return ()=>el.close()
  },[])
  async function snapshots(save=false) {
    setError('');setSaving(true);setStatus('')
    try {
      if (save) {
        const saved=await post('save',{snapshotId:repo.snapshotId,revision:repo.revision})
        setStatus('Snapshot submitted. Refresh to see it when ready.'+
          (saved.expiresAt?' Expires '+new Date(saved.expiresAt).toLocaleString()+'.':'')+
          (saved.auditIncomplete?' Final audit entry not confirmed.':''))
      }
      setHistory((await post('history')).items||[])
    } catch(e) {setError(e.message)}
    finally {setSaving(false)}
  }
  async function signOut() {
    if (dirtyRef.current&&!confirm('Sign out and discard unsaved changes?')) return
    try {await post('login',{logout:true});location.reload()}
    catch (e) {setError(e.message)}
  }
  if(repo?.capabilities?.judgeGuest)return <dialog className="modal repo-picker" ref={dialog} aria-labelledby="open-title" onCancel={e=>{e.preventDefault();close()}}>
    <header><h2 id="open-title" tabIndex={-1}><Glyph name="repository"/>Judge workspace</h2><button aria-label="Close" onClick={close}><X/></button></header>
    <p>You can ask about this code, draw on the canvas, or prepare a handoff. Judge sessions don’t allow uploads, private saves, or sharing.</p>
    <div className="row"><button className="primary" onClick={close}>Keep exploring</button><button onClick={signOut}>Exit judge access</button></div>
    {error&&<p role="alert">{error}</p>}
  </dialog>
  return <dialog className="modal repo-picker" ref={dialog} aria-labelledby="open-title" onCancel={e=>{e.preventDefault();busy?cancel():close()}}>
    <header><h2 id="open-title" tabIndex={-1}><Glyph name="repository"/>Open repository</h2><button aria-label="Close" onClick={busy?cancel:close}><X/></button></header>
    <fieldset disabled={!!busy||saving||!!scanStatus}>
      {preview?<Selection {...{preview,load,busy}} hosted={!!repo?.hosted} hostingRegion={repo?.hostingRegion} clear={()=>setPreview(null)}/>:<>
        <RemotePicker {...{repo,load}}/>
        {repo?.hosted&&repo.capabilities?.githubSync&&<SyncWatch {...{repo,load,post}}/>}
        <div className="repo-device">
        <h3>From your device</h3>
        <div className="local-pickers">
          <input hidden ref={picker} type="file" aria-label="Local folder" webkitdirectory="" multiple onChange={e=>review(e.target)}/>
          <ImportCard onClick={()=>picker.current.click()}>Choose folder</ImportCard>
          {(repo||['localhost','127.0.0.1','[::1]'].includes(location.hostname))&&<ZipPicker {...{repo,load}}/>}
        </div>
        <p>Up to 1,500 files and 8 MB of text. Source is never executed on import.</p>
        </div>
        <button className="repo-demo" onClick={()=>load('workspace')}><TraceMark/>Explore the Traceboard repository</button>
        {repo?.hosted&&<>
          <hr/>
          <h3>Private snapshots</h3>
          {repo.connector==='github-app'&&<p>Private GitHub App source stays in this session. Hosted saves are disabled.</p>}
          <p>Save the indexed source {repo.capabilities?.governance?'under your workspace retention policy':'for the demo lifetime'}. For chapter notes and board state, use Handoff instead.</p>
          <div className="row">
            <button disabled={!repo.snapshotId||repo.connector==='github-app'} onClick={()=>snapshots(true)}>Save current snapshot</button>
            <button onClick={()=>snapshots()}>List my snapshots</button>
            <button onClick={signOut}>Sign out</button>
          </div>
          {repo.capabilities?.governance&&<Governance post={post} load={load} changed={()=>setHistory(null)}/>}
          {history?.length===0&&<p>No snapshots ready yet.</p>}
          {history?.map(item=><button className="repo-snapshot" key={item.id} onClick={()=>load('restore',{id:item.id,time:item.time})}><strong>{item.name}</strong><code>{item.revision}</code><span>{item.time}</span></button>)}
        </>}
      </>}
    </fieldset>
    {scanStatus&&<div className="row"><span role="status"><StatusMark status="pending"/>{scanStatus}</span>
      <button onClick={()=>{scan.current?.abort();setStatus('Folder review canceled. No files sent.')}}>Cancel review</button></div>}
    {busy&&<div className="row"><span role="status"><StatusMark status="pending"/>{busy}</span><button onClick={cancel}>Cancel</button></div>}
    {!!status&&<p role="status">{status}</p>}
    {(issue||error)&&<p role="alert">{error||issue}</p>}
  </dialog>
}
