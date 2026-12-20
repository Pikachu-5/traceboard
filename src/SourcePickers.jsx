import React,{useEffect,useRef,useState} from 'react'
import {ImportCard} from './micro/ImportCards.jsx'
import {ChevronRight,CircleArrowUp,GitBranch} from 'lucide-react'

export function RemotePicker({repo,load}) {
  const [url,setUrl]=useState(repo?.url||'')
  const [scope,setScope]=useState(repo?.commit?repo.scope||'':'')
  const [showScope,setShowScope]=useState(Boolean(repo?.commit&&repo.scope))
  const [privateApp,setPrivateApp]=useState(repo?.connector==='github-app')
  const provider=/^https:\/\/gitlab\.com\//i.test(url.trim())?'GitLab':
    /^https:\/\/bitbucket\.org\//i.test(url.trim())?'Bitbucket':'GitHub'
  const hasGrant=repo?.hosted && repo?.capabilities?.privateGitHub && provider==='GitHub'
  const installed=hasGrant && privateApp
  return <>
    <form className="repo-remote" onSubmit={e=>{
      e.preventDefault()
      load('github',{url:url.trim(),scope:scope.trim(),side:'head',access:installed?'installation':'public'})
    }}>
      <label>Repository URL<input aria-label={provider+' URL'} aria-describedby="repo-providers" inputMode="url" required maxLength={500} value={url}
        placeholder="https://github.com/owner/repo" spellCheck={false} autoCapitalize="none" onChange={e=>setUrl(e.target.value)}/></label>
      <p id="repo-providers">GitHub, GitLab.com, or Bitbucket Cloud.</p>
      <button type="button" className="repo-scope-toggle" aria-expanded={showScope} aria-controls="repo-extra" onClick={()=>setShowScope(v=>!v)}>
        <ChevronRight aria-hidden="true"/>{scope&&!showScope?'Subfolder: '+scope:'Import options'}</button>
      <div id="repo-extra" hidden={!showScope}>
        <label>Subfolder (optional)<input aria-label={provider+' subfolder'} maxLength={350}
          value={scope} placeholder="e.g. src" onChange={e=>setScope(e.target.value)}/></label>
        <p>You can also paste a branch or commit URL, or a GitHub issue or pull request.</p>
      </div>
      {hasGrant && <>
        <label className="row"><input type="checkbox" checked={privateApp} onChange={e=>setPrivateApp(e.target.checked)}/>
          Use my authorized private GitHub App installation</label>
        {installed&&<p>Requires a server grant for your account and this exact repository. Read-only, session-only. Never paste credentials.</p>}
      </>}
      <button className="primary" disabled={!url.trim()}><GitBranch aria-hidden="true"/>{installed?'Import private source':!url.trim()?'Import repository':'Import from '+provider}</button>
    </form>
  </>
}

export function ZipPicker({repo,load}) {
  const picker=useRef(null),reader=useRef(null)
  const [file,setFile]=useState(null),[scope,setScope]=useState(''),[error,setError]=useState('')
  const [reading,setReading]=useState(false)
  useEffect(()=>()=>{reader.current?.abort()},[])
  function clear() {
    reader.current?.abort()
    setReading(false);setFile(null);setScope('');setError('')
  }
  function start() {
    const task=reader.current=new FileReader()
    setReading(true)
    task.onerror=()=>{setReading(false);setError('Unable to read this ZIP. Choose another file.')}
    task.onload=()=>{
      setReading(false)
      load('archive',{name:file.name,data:String(task.result).split(',')[1],scope:scope.trim()})
    }
    task.readAsDataURL(file)
  }
  return <div className={file||error?'zip-selected':'zip-choice'}>
    <input hidden ref={picker} type="file" aria-label="Local ZIP" accept=".zip,application/zip" onChange={e=>{
      const next=e.target.files[0]
      e.target.value=''
      if (!next) return
      clear()
      if (!/\.zip$/i.test(next.name) || !next.size || next.size>10_000_000) setError('Choose a nonempty ZIP up to 10 MB.')
      else setFile(next)
    }}/>
    {!file&&<ImportCard archive onClick={()=>picker.current.click()}>Choose ZIP</ImportCard>}
    {file&&<>
      <strong>{file.name} ({(file.size/1e6).toFixed(2)} MB)</strong>
      <p>The entire archive, including excluded files, goes to {repo?.hosted?'Traceboard in '+repo.hostingRegion:'this local server'}. Remove secrets first. To select individual files, choose a folder instead.</p>
      <label>ZIP subfolder (optional)<input maxLength={350} value={scope} placeholder="src" onChange={e=>setScope(e.target.value)}/></label>
      <div className="row">
        <button className="primary" onClick={start} disabled={reading}>{reading?'Reading ZIP':repo?.hosted?'Upload and map ZIP':'Map ZIP'}</button>
        <button onClick={clear}>Cancel ZIP</button>
      </div>
    </>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

// An in-memory signal, scoped to the mounted workspace. No persisted browser
// identifiers, source data or provider credentials. The badge is dormant
// until a server-confirmed opt-in is reported by the repository dialog.
let notifyWatch=()=>{}
export function WatchBadge({repo,post,covered}) {
  const [watch,setWatch]=useState(null)
  useEffect(()=>{
    notifyWatch=setWatch
    return ()=>{ if (notifyWatch===setWatch) notifyWatch=()=>{} }
  },[])
  useEffect(()=>{
    if (!watch || covered) return
    const job=new AbortController()
    const delay=watch.phase==='checking'?3000:25_000
    const timer=setTimeout(async()=>{
      try {
        const next=await post('sync',{op:'status'},job.signal)
        if (!job.signal.aborted) setWatch(next.watch)
      } catch { if (!job.signal.aborted) setWatch(null) }
    },delay)
    return ()=>{ clearTimeout(timer);job.abort() }
  },[watch,post,covered])
  if (watch?.phase!=='ready' || !watch.candidate || watch.name!==repo.name ||
      watch.scope!==(repo.scope||'') || watch.candidate===repo.commit) return null
  return <CircleArrowUp role="img" aria-label="Branch update ready" color="var(--accent)" size={14}/>
}

// Fetch local watch status only while this dialog is open. Checking the
// provider requires a separate opt-in, never a component mount.
export function SyncWatch({repo,post,load}) {
  const [watch,setWatch]=useState(null),[branches,setBranches]=useState([])
  const [pending,setPending]=useState(false),[error,setError]=useState('')
  const active=useRef(null)
  async function request(op,options={}) {
    active.current?.abort()
    const job=active.current=new AbortController()
    setPending(op!=='status')
    try {
      const pin=repo.connector==='github' && ['status','subscribe'].includes(op)?
        {snapshotId:repo.snapshotId,revision:repo.revision}: {}
      const result=await post('sync',{op,...pin,...options},job.signal)
      if (job.signal.aborted) return
      setWatch(result.watch)
      notifyWatch(result.watch)
      if (result.eligible) setBranches(result.eligible)
      setError('')
    } catch(e) {
      if (!job.signal.aborted) setError(e.message)
    } finally {
      if (!job.signal.aborted) {setPending(false);active.current=null}
    }
  }
  useEffect(()=>{
    request('status')
    return ()=>active.current?.abort()
  },[repo.snapshotId])
  useEffect(()=>{
    if (!watch || pending || error) return
    const timer=setTimeout(()=>{if(!active.current)request('status')},watch.phase==='checking'?2000:12_000)
    return ()=>clearTimeout(timer)
  },[watch,pending,error])
  if (!watch && !branches.length && !error) return null
  const current=watch && repo.connector==='github' && watch.name===repo.name &&
    watch.scope===(repo.scope||'') && watch.head===repo.commit
  return <section aria-label="Branch updates">
    <h3>Branch updates</h3>
    {watch?<>
      <p>{watch.name} / {watch.branch}{watch.scope?' / '+watch.scope:''}. Watch ends at {new Date(watch.expires).toLocaleTimeString()}.</p>
      <p role="status">{watch.phase==='failed'?'Could not verify this public branch. Check its access and try again.':
        watch.phase==='queued'?'Another check is queued.':watch.phase==='checking'?'Checking the current branch head.':
        current?'This board is up to date.':'Verified head: '+watch.head?.slice(0,12)+'. The open board has not changed.'}</p>
      <div className="row">
        {watch.candidate && !current && watch.phase==='ready' &&
          <button className="primary" onClick={()=>load('sync',{op:'open',commit:watch.candidate})} disabled={pending}>Open {watch.candidate.slice(0,8)}</button>}
        <button onClick={()=>request('check')} disabled={pending || ['queued','checking'].includes(watch.phase)}>Check now</button>
        <button onClick={()=>request('unsubscribe')} disabled={pending}>Stop watching</button>
      </div>
    </>:<>
      {branches.length>0&&<p>For 30 minutes, signed GitHub pushes can stage a fresh public index on this server. Your current board stays pinned until you open the update.</p>}
      {branches.map(branch=><button key={branch} disabled={pending}
        onClick={()=>request('subscribe',{approved:true,branch})}>Watch {branch} for 30 minutes</button>)}
    </>}
    {error&&<><p role="alert">{error}</p><button onClick={()=>request('status')}>Retry status</button></>}
  </section>
}
