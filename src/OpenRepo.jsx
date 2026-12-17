import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Check,FolderOpen,GitBranch,LoaderCircle,Workflow,X} from 'lucide-react'
import {previewFolder,folderOf} from './workspace.js'

function Selection({preview,busy,hosted,hostingRegion,load,clear}) {
  const [path,setPath]=useState(''), [excluded,setExcluded]=useState(new Set())
  const [filter,search]=useState('')
  const groups=useMemo(()=>[...new Set(preview.items.map(i=>folderOf(i.id)))],[preview])
  const inPath=preview.items.filter(i=>!path||folderOf(i.id)===path)
  const selected=inPath.filter(i=>!excluded.has(i.id))
  const size=selected.reduce((s,i)=>s+i.file.size,0)
  const tooLarge=size>8e6||selected.length>1500
  const matches=inPath.filter(i=>i.id.toLowerCase().includes(filter.toLowerCase()))
  function toggle(items,include) {
    const next=new Set(excluded)
    items.forEach(i=>include?next.delete(i.id):next.add(i.id))
    setExcluded(next)
  }
  return <>
    <header><b><FolderOpen/>{preview.name}</b><button disabled={busy} onClick={clear}>Change folder</button></header>
    <p>{preview.items.length} of {preview.total} files supported. {preview.reasons.map(([why,count])=>why+': '+count).join(' · ')}</p>
    <div className="fields">
      <select aria-label="Folder scope" value={path} onChange={e=>setPath(e.target.value)}>
        <option value="">All folders</option>{groups.map(g=><option key={g}>{g}</option>)}
      </select>
      <input aria-label="Filter file list" value={filter} onChange={e=>search(e.target.value)} placeholder="Filter files"/>
    </div>
    <div className="row">
      <small>{matches.length} shown by filter</small>
      <button onClick={()=>toggle(matches,true)}>Select shown</button><button onClick={()=>toggle(matches,false)}>Exclude shown</button>
    </div>
    <div className="checklist">
      {matches.slice(0,200).map(i=><label key={i.id}>
        <input type="checkbox" checked={!excluded.has(i.id)} onChange={e=>toggle([i],e.target.checked)}/>{i.id}
      </label>)}
      {matches.length>200&&<p>Showing the first 200. Narrow the filter to review the rest.</p>}
    </div>
    <p className={tooLarge?'warning':''}>{selected.length} selected · {(size/1e6).toFixed(2)} MB. {tooLarge?'Choose fewer files (1,500 files and 8 MB max).':''}</p>
    <p>{hosted?'Selected files will be uploaded to Traceboard in '+hostingRegion+'. Approved model requests are processed in the US.':'Selected files go to this local Traceboard server.'} Check for secrets before you continue. No repository code runs.</p>
    <button className="primary" disabled={busy||!selected.length||tooLarge} onClick={()=>load('folder',{preview,selected})}>
      <Check/>{hosted?'Upload and map selected files':'Map selected files'}
    </button>
  </>
}

export default function OpenRepo({repo,load,close,cancel,busy,issue,post,dirty}) {
  const dialog=useRef(null),picker=useRef(null)
  const [url,setUrl]=useState(repo?.url||''),[scope,setScope]=useState(repo?.scope||'')
  const [preview,setPreview]=useState(null),[history,setHistory]=useState(null)
  const [status,setStatus]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false)
  useEffect(()=>{
    const el=dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  async function snapshots(save=false) {
    setError('');setSaving(true);setStatus('')
    try {
      if (save) {
        await post('save',{snapshotId:repo.snapshotId,revision:repo.revision})
        setStatus('Snapshot submitted. Refresh to see it when ready.')
      }
      setHistory((await post('history')).items||[])
    } catch(e) {setError(e.message)}
    finally {setSaving(false)}
  }
  async function signOut() {
    if (dirty&&!confirm('Sign out and discard unsaved changes?')) return
    try {await post('login',{logout:true});location.reload()}
    catch (e) {setError(e.message)}
  }
  return <dialog className="modal" ref={dialog} aria-labelledby="open-title" onCancel={e=>{e.preventDefault();busy?cancel():close()}}>
    <header><h2 id="open-title">Open repository</h2><button aria-label="Close" onClick={busy?cancel:close}><X/></button></header>
    <fieldset disabled={!!busy||saving}>
      {preview?<Selection {...{preview,load,busy}} hosted={!!repo?.hosted} hostingRegion={repo?.hostingRegion} clear={()=>setPreview(null)}/>:<>
        <p>Paste a public GitHub repository, branch, tag, commit, issue or pull request. Traceboard reads the source without running it.</p>
        <form onSubmit={e=>{e.preventDefault();load('github',{url:url.trim(),scope:scope.trim(),side:'head'})}}>
          <label>GitHub URL<input aria-label="GitHub URL" required maxLength={500} value={url} placeholder="https://github.com/owner/repo" onChange={e=>setUrl(e.target.value)}/></label>
          <label>Limit to a subfolder (optional)<input aria-label="GitHub subfolder" maxLength={350} value={scope} placeholder="src" onChange={e=>setScope(e.target.value)}/></label>
          <button className="primary" disabled={!url.trim()}><GitBranch/>Import from GitHub</button>
        </form>
        <div className="divider">or</div>
        <div className="row">
          <input hidden ref={picker} type="file" aria-label="Local folder" webkitdirectory="" multiple onChange={e=>{
            if(e.target.files.length)setPreview(previewFolder(Array.from(e.target.files)))
            e.target.value=''
          }}/>
          <button className="secondary" onClick={()=>picker.current.click()}><FolderOpen/>Choose folder</button>
          <button onClick={()=>load('workspace')}><Workflow/>Explore Traceboard</button>
        </div>
        <p>Up to 1,500 files and 8 MB of text. For large repositories, choose a smaller local folder. Review the file list before importing.</p>
        {repo?.hosted&&<>
          <hr/>
          <h3>Private snapshots</h3>
          <p>Save the indexed source for the demo lifetime. For chapter notes and board state, use Handoff instead.</p>
          <div className="row">
            <button disabled={!repo.snapshotId} onClick={()=>snapshots(true)}>Save current snapshot</button>
            <button onClick={()=>snapshots()}>List my snapshots</button>
            <button onClick={signOut}>Sign out</button>
          </div>
          {history?.length===0&&<p>No snapshots ready yet.</p>}
          {history?.map(item=><button key={item.id} onClick={()=>load('restore',{id:item.id})}>{item.name} · {item.revision} · {item.time}</button>)}
        </>}
      </>}
    </fieldset>
    {busy&&<div className="row"><span role="status"><LoaderCircle className="spin"/>{busy}</span><button onClick={cancel}>Cancel</button></div>}
    {!!status&&<p role="status">{status}</p>}
    {(issue||error)&&<p role="alert">{error||issue}</p>}
  </dialog>
}
