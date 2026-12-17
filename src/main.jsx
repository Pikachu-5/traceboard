import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Workflow,Folder,FileCode2,Search,Plus,GitBranch,X,FolderOpen,PanelLeft,ChevronRight,Network,RefreshCw} from 'lucide-react'
import {rank} from './investigation.js'
import Login from './Login.jsx'
import Notebook from './Notebook.jsx'
import {changes} from './evidence.js'
import MapView from './Diagram.jsx'
import Source from './Source.jsx'
import './style.css'
import './diagram.css'

async function post(action,body={},signal){
  const res=await fetch('/api/'+action,{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await res.json()
  if(data.login){window.dispatchEvent(new Event('login'));throw Error('Sign in to continue.')}
  if(data.error) throw Error(data.error)
  return data
}
function Tree({items,open,focus,level=0}){
  const folders=new Map(), files=[]
  for(const n of items){
    const parts=n.id.split('/')
    if(parts.length===level+1) files.push(n)
    else{
      const key=parts[level]
      if(!folders.has(key)) folders.set(key,[])
      folders.get(key).push(n)
    }
  }
  return <>{[...folders].map(([key,children])=><details key={key} open={level===0||children.some(n=>n.id===focus)}>
    <summary><ChevronRight/><Folder/>{key}</summary>
    <Tree items={children} open={open} focus={focus} level={level+1}/>
  </details>)}
  {files.map(n=><button title={n.id} key={n.id} className={focus===n.id?'chosen':''} onClick={()=>open(n.id)}><FileCode2/>{n.id.split('/').pop()}</button>)}</>
}
async function readFolder(list){
  const files=Object.create(null)
  let total=0
  for(const file of list){
    const id=file.webkitRelativePath.split('/').slice(1).join('/')
    if(/(^|\/)(\.|node_modules\/|dist\/|build\/|vendor\/|target\/|coverage\/|package-lock\.json|.*\.min\.|.*(?:secret|credentials|private.key))/i.test(id)||file.size>180000||!/\.(?:[cm]?[jt]sx?|py|html|css|scss|json|md|rs|go|java|kt|cs|swift|rb|php|c|cpp|cc|h|hpp|toml|yaml|yml|sql|vue|svelte|sh|txt|dart|scala|lua|xml|gradle|zig|ex|r)$/i.test(id)) continue
    if((total+=file.size)>8e6) throw Error('Select a smaller folder (8 MB of text max).')
    files[id]=await file.text()
  }
  return {files,name:list[0].webkitRelativePath.split('/')[0]}
}
function App(){
  const [auth,signIn]=useState(false),[history,setHistory]=useState([])
  const [repo,setRepo]=useState(null),[left,setLeft]=useState(false),[modal,setModal]=useState(false)
  const [q,search]=useState(''),[url,setUrl]=useState(''),[issue,error]=useState(''),[busy,setBusy]=useState(false)
  const [[focus,line],select]=useState([null,1])
  const open=(id,line=1)=>{select([id,line]);if(innerWidth<750)setLeft(false)}
  async function load(mode,list){
    const location=mode==='github'&&list?repo.url:url
    setBusy(true);error('')
    try{
      const data=await post(mode,mode==='restore'?{id:list}:mode==='folder'?await readFolder(list):{url:location,side:list||'head'})
      setRepo({...data,url:location,mode,delta:changes(repo,data)});open(null);search('');setModal(false)
      if(data.ticket)setLeft(true)
    }catch(e){error(e.message);setModal(true)}finally{setBusy(false)}
  }
  useEffect(()=>{
    const login=()=>{setRepo(null);setModal(false);setHistory([]);signIn(true)}
    window.addEventListener('login',login)
    load('workspace')
    return ()=>window.removeEventListener('login',login)
  },[])
  async function refresh(){
    try{setHistory((await post('history')).items)}catch(e){error(e.message)}
  }
  if(auth)return <Login post={post} onSuccess={()=>{signIn(false);load('workspace')}}/>
  const query=q.trim().toLowerCase()
  const candidates=React.useMemo(()=>repo?.ticket?rank(repo,repo.ticket.title):[],[repo])
  return <>
    <header className="top"><div className="logo"><Workflow/>Traceboard</div>
      <i/><button className="repo" title="Choose repository" onClick={()=>setModal(true)}><GitBranch/>{repo?.name||'Repository'}</button>
      <button className="purple" onClick={()=>setLeft(!left)}><PanelLeft/>Explorer</button>
      <button disabled={busy||!repo} onClick={()=>['folder','restore'].includes(repo.mode)?setModal(true):load(repo.mode,repo.side)}><RefreshCw/>{busy?'Indexing…':'Re-index'}</button>
      <code title={repo?.commit||repo?.revision}>{(repo?.commit||repo?.revision)?.slice(0,8)}</code>
      <button className="primary" disabled={busy} onClick={()=>{error('');setModal(true)}}><Plus/>Open repo</button>
    </header>
    {repo&&<main>
      {left&&<aside className="tree"><header><strong>Explorer</strong><button title="Hide explorer" onClick={()=>setLeft(false)}><PanelLeft/></button></header>
        {repo.ticket&&<div className="ticket"><strong>#{repo.ticket.number} {repo.ticket.title}</strong>
          {candidates.slice(0,3).map(m=><button key={m.id} title={'Matched '+m.hits.join(', ')} onClick={()=>open(m.id,m.line)}>{m.id.split('/').pop()} · L{m.line}</button>)}
          {repo.ticket.kind==='pull'&&['base','head'].map(side=><button key={side} disabled={busy} className={repo.side===side?'chosen':''} onClick={()=>load('github',side)}>{side} · {repo.ticket[side].slice(0,8)}</button>)}</div>}
        <label><Search/><input value={q} placeholder="Search code or files" onChange={e=>search(e.target.value)}/></label>
        <nav>{query?repo.nodes.flatMap(n=>[...(n.id.toLowerCase().includes(query)?[{name:n.id,line:1}]:[]),...repo.files[n.id].split('\n').flatMap((s,i)=>s.toLowerCase().includes(query)?[{name:n.id.split('/').pop(),line:i+1}]:[]).slice(0,4),...n.symbols.filter(s=>s.name.toLowerCase().includes(query))].map((s,i)=><button title={n.id} key={n.id+i} onClick={()=>open(n.id,s.line)}>{s.name} · L{s.line}</button>)).slice(0,150):<Tree items={repo.nodes} focus={focus} open={open}/>}</nav>
        <footer>{repo.nodes.length} files · {repo.nodes.reduce((s,n)=>s+n.symbols.length,0)} symbols<br/>{repo.skipped} skipped by server · Static map</footer>
      </aside>}
      <div className="board">

        <Notebook key={'notes-'+repo.name+repo.revision} {...{repo,focus,line,open,delta:repo.delta}}/>
        <MapView post={post} key={'map-'+repo.name+repo.revision} repo={repo} focus={focus} open={open}/>
      </div>
      {focus&&<Source key={repo.revision+focus} {...{repo,id:focus,line,open,post}}/>}
    </main>}
    {modal&&<div className="shade"><section className="modal">
      <header><h2>Open repository</h2><button disabled={busy} onClick={()=>setModal(false)}><X/></button></header>
      <p>Paste a public GitHub repository, branch, tag, commit, issue or pull request URL, or choose a local folder. Traceboard reads source without running it.</p>
      <form onSubmit={e=>{e.preventDefault();load('github')}}><input required placeholder="https://github.com/owner/repo" value={url} onChange={e=>setUrl(e.target.value)}/><button disabled={busy} className="primary">Import</button></form>
      <label className="folder"><FolderOpen/>Choose folder<input hidden type="file" webkitdirectory="" multiple disabled={busy} onChange={e=>{if(e.target.files.length)load('folder',Array.from(e.target.files));e.target.value=''}}/></label>
      {repo?.hosted&&<>
        <p>Folder imports upload supported files to the US demo server. Save stores a private snapshot for the demo lifetime.</p>
        <button onClick={async()=>{try{await post('save',{files:repo.files,name:repo.name});error('Saved. Refresh the list shortly.')}catch(e){error(e.message)}}}>Save current snapshot</button>
        <button onClick={refresh}>List my snapshots</button>
        {history.map(item=><button key={item.id} onClick={()=>load('restore',item.id)}>{item.revision} · {item.time}</button>)}
        <button onClick={async()=>{await post('login',{logout:true});location.reload()}}>Sign out</button>
      </>}
      <button disabled={busy} onClick={()=>load('workspace')}><Workflow/>Explore Traceboard itself</button>
      <p>Up to 1,500 files and 8 MB of text. Large files, hidden directories and build outputs are skipped. Check for sensitive files first. Opening a new revision clears drawings.</p>
      {busy?'Building map…':<span role="alert">{issue}</span>}
    </section></div>}
  </>
}
createRoot(document.getElementById('root')).render(<App/>)
