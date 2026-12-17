import React,{useEffect,useMemo,useReducer,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ArrowRight,BookOpen,ChevronDown,GitBranch,PanelLeft,Plus,RefreshCw,Route,Workflow,X} from 'lucide-react'
import {changes} from './evidence.js'
import {boardReducer,emptyCanvas,initBoard} from './board.js'
import {layerName,leaf,readFolder,startProposal} from './workspace.js'
import Login from './Login.jsx'
import OpenRepo from './OpenRepo.jsx'
import Explorer from './Explorer.jsx'
import Diagram from './Diagram.jsx'
import Source from './Source.jsx'
import Investigate from './Investigate.jsx'
import Plan from './Plan.jsx'
import Patch from './Patch.jsx'
import Notebook from './Notebook.jsx'
import './style.css'
import './diagram.css'

async function post(action,body={},signal) {
  const res=await fetch('/api/'+action,{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await res.json().catch(()=>null)
  if(data?.login){window.dispatchEvent(new Event('login'));throw Error('Sign in to continue.')}
  if(!res.ok||!data||data.error) {
    const error=Error(data?.error||'Unable to reach Traceboard. Check the server and retry.')
    error.status=res.status;error.code=data?.code
    throw error
  }
  return data
}

const identity=repo=>JSON.stringify([repo.name,repo.revision,repo.commit||null,!!repo.hosted,repo.hosted?repo.snapshotId:null,repo.mode])
const desktop=()=>window.matchMedia('(min-width: 960px)').matches
function initialView(repo) {
  const canvas=emptyCanvas()
  if(repo.nodes.length>24&&repo.edges.length&&window.innerWidth>660){
    const weight=new Map()
    for(const e of repo.edges)for(const id of [e.source,e.target])weight.set(id,(weight.get(id)||0)+1)
    const top=[...weight].sort((a,b)=>b[1]-a[1])[0]?.[0]
    const entry=repo.suggestions?.find(n=>weight.get(n.id)>=3)
    canvas.layer=layerName(entry?.id||top)
  }
  return initBoard(canvas)
}
const brand=<div className="logo"><Workflow/><span>Traceboard</span></div>
const tabs=[['source','Source'],['trace','Trace'],['plan','Plan'],['patch','Patch'],['notes','Handoff']]

function Workspace({repo,load,openDialog,busy,markDirty,covered}) {
  const [left,setLeft]=useState(!!repo.ticket),[tab,setTab]=useState('')
  const [history,nav]=useState({list:[{id:null,line:1}],at:0})
  const cursor=history.list[history.at], {id,line}=cursor
  const [selection,setTargets]=useState([]),[edge,setEdge]=useState(null)
  const [board,dispatch]=useReducer(boardReducer,repo,initialView)
  const [question,setQuestion]=useState(repo.ticket?.title?.slice(0,1000)||'')
  const [request,run]=useState(0),[result,setResult]=useState(null),[overlay,setOverlay]=useState(true)
  const [proposal,setProposal]=useState(null),[compare,setCompare]=useState(true)
  const [edit,setEdit]=useState(null),[patch,setPatch]=useState(null)
  const [draft,setDraft]=useState(null),[notesDirty,setNotesDirty]=useState(false)
  const searchRef=useRef(null),questionRef=useRef(null),nonce=useRef(0)
  const active=tab||null
  const dirty=!!(notesDirty||proposal||patch||board.canvas.marks.length||board.canvas.pins.length||edit&&edit.text!==repo.files[edit.id])
  useEffect(()=>{
    markDirty(dirty)
    function confirmLeave(e){e.preventDefault();e.returnValue=''}
    if(dirty)window.addEventListener('beforeunload',confirmLeave)
    return ()=>window.removeEventListener('beforeunload',confirmLeave)
  },[dirty,markDirty])
  const context=useMemo(()=>({
    canvas:board.canvas,
    ...(proposal?{proposal}:{}),
    ...(patch&&patch.diff.length<=125000?{patch}:{}),
    ...(result?{investigation:{question:result.question,steps:result.steps.map(step=>({...step,caption:step.caption.slice(0,1200)}))}}:{})
  }),[board.canvas,proposal,patch,result])
  function restore(saved) {
    if (saved.canvas)dispatch({type:'restore',canvas:saved.canvas})
    if (saved.proposal){setProposal(saved.proposal);setCompare(true)}
    if (saved.patch){setEdit(null);setPatch(saved.patch)}
    if (saved.investigation){setResult(saved.investigation);setQuestion(saved.investigation.question);setOverlay(true)}
  }
  function show(name) {
    setTab(name)
    if(name&&!desktop())setLeft(false)
  }
  function browse(next=true) {
    setLeft(next)
    if(next&&!desktop())setTab('')
  }
  function clearSelection(){setTargets([]);setEdge(null)}
  function navigate(path,number=1) {
    if(path&&!Object.hasOwn(repo.files,path))return
    const next={id:path,line:number||1}
    nav(prev=>{
      const current=prev.list[prev.at]
      if(current.id===path&&current.line===next.line)return prev
      const list=[...prev.list.slice(0,prev.at+1),next].slice(-100)
      return {list,at:list.length-1}
    })
  }
  function open(path,number=1,panel='source'){
    if(panel!=='trace')clearSelection()
    navigate(path,number)
    show(panel)
  }
  function chooseEdge(e) {
    const source=e.anchor||e.source,target=e.targetId||e.target
    navigate(source,e.line)
    setTargets([source,target]);setEdge({source,target,line:e.line,kind:e.kind})
    show('source')
  }
  function select(paths,link) {
    setTargets(paths);setEdge(link||null)
    if(paths.length) {
      navigate(link?.source||paths[0],link?.line||1)
      show('')
      questionRef.current?.focus()
    }
  }
  function jump(by) {
    clearSelection()
    nav(prev=>({...prev,at:Math.max(0,Math.min(prev.list.length-1,prev.at+by))}))
  }
  function trace(text) {
    if(typeof text==='string')setQuestion(text.slice(0,1000))
    show('trace');run(v=>v+1)
  }
  function note(step) {
    navigate(step.id,step.line);setDraft({...step,token:++nonce.current,kind:step.kind||'note'})
    show('notes')
  }
  function plan(replace=false) {
    if(!proposal||replace===true) {
      const anchor=id?cursor:result?.steps[0]
      if(anchor) {
        if(proposal&&!confirm('Replace your existing proposal with a new draft?'))return
        const next=startProposal(repo,anchor,question,result?.checks)
        const wire=edge&&repo.edges.find(e=>e.source===anchor.id&&e.target===edge.target)
        if(wire&&/\b(remove|delete|drop|without)\b/i.test(question)){
          Object.assign(next,{targetId:wire.target,operation:'remove',line:wire.line})
        }
        setProposal(next);setCompare(true)
        if(!id)navigate(anchor.id,anchor.line)
      }
    }
    show('plan')
  }
  function refreshImpact(){
    clearSelection()
    navigate(proposal.id,proposal.line)
    trace('What is the impact of changing '+leaf(proposal.id)+'? '+proposal.title)
  }
  function beginEdit(target) {
    if(!target){show('patch');return}
    if(edit?.id!==target){
      if((patch||edit&&edit.text!==repo.files[edit.id])&&!confirm('Replace your current proposed diff? Export it first if you need to keep it.'))return
      setPatch(null);setEdit({id:target,text:repo.files[target]})
    }
    show('patch')
  }
  function switchTab(next) {
    if(next==='plan')plan()
    else if(next==='patch'&&!edit&&!patch)beginEdit(proposal?.id||id)
    else show(next)
  }
  function refresh() {
    if(['restore','folder'].includes(repo.mode))openDialog()
    else load(repo.mode,repo.mode==='github'?{url:repo.url,scope:repo.scope,side:repo.side}:{})
  }
  useEffect(()=>{
    function key(e){
      if(covered||e.target.closest?.('input, textarea, select, [contenteditable], dialog'))return
      if(e.key==='Escape'){if(tab)setTab('');else setLeft(false)}
      if(e.key==='/'||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){
        e.preventDefault();browse();requestAnimationFrame(()=>searchRef.current?.focus())
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[tab,covered])
  const noFile=<div className="panel-body"><h3>Choose a starting point</h3>
    <p>Pick a file on the map or browse the indexed source.</p>
    <button className="secondary" onClick={()=>browse()}><PanelLeft/>Explorer</button>
    {(repo.suggestions||repo.nodes).slice(0,4).map(n=><button key={n.id} onClick={()=>open(n.id,n.line)}>{n.id}</button>)}
  </div>
  return <>
    <header className="top">
      {brand}
      <button className="repo" title={'Choose repository · '+repo.name} onClick={openDialog}><GitBranch/><span>{repo.name}</span><ChevronDown/></button>
      <code title={(repo.commit?'Commit '+repo.commit+' · ':'')+'Snapshot '+repo.revision}>{(repo.commit||repo.revision).slice(0,8)}</code>
      <button className="reindex" title="Re-index source" aria-label="Re-index source" disabled={!!busy} onClick={refresh}><RefreshCw/></button>
      <button className="explore" aria-label="Explorer" aria-pressed={left} title="Explorer (Ctrl+K)" onClick={()=>browse(!left)}><PanelLeft/><span>Explorer</span></button>
      <div className="spacer"/>
      <button className="handoff" aria-label="Handoff" aria-pressed={tab==='notes'} onClick={()=>show(tab==='notes'?'':'notes')}><BookOpen/><span>Handoff</span></button>
      <button className="primary add-repo" aria-label="Open repo" disabled={!!busy} onClick={openDialog}><Plus/><span>Open repo</span></button>
    </header>
    <main>
      {left&&<Explorer {...{repo,open,load,searchRef}} focus={id} close={()=>browse(false)}/>}
      <div className="board">
        <Diagram {...{repo,cursor,open,post,chooseEdge,board,dispatch,selection,plan}} setSelection={select}
          steps={overlay?result?.steps:null} proposal={compare?proposal:null}/>
        {tab!=='trace'&&<form className="ask" onSubmit={e=>{e.preventDefault();trace()}}>
          {(selection.length||id)?<button type="button" className="chip" title="Clear focus" onClick={()=>{clearSelection();navigate(null);if(tab==='source')show('')}}>
            <span>{selection.length>1?selection.length+' files':leaf(id)}</span><X/>
          </button>:null}
          <input aria-label="Ask about this map" ref={questionRef} maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)}
            placeholder={id?'What would break if this changed?':'Ask about this map or trace a path…'}/>
          <button className="primary" title="Investigate in indexed source" aria-label="Investigate map"><Route/><span>Investigate</span></button>
        </form>}
      </div>
      <aside hidden={!active} className="inspector" aria-label="Inspector">
        <header className="crumb">
          <button title="Back" aria-label="Back" disabled={!history.at} onClick={()=>jump(-1)}><ArrowLeft/></button>
          <button title="Forward" aria-label="Forward" disabled={history.at===history.list.length-1} onClick={()=>jump(1)}><ArrowRight/></button>
          <strong title={id||repo.name}>{id?id+':'+line:repo.name}</strong>
          <button title="Close panel" aria-label="Close panel" onClick={()=>show('')}><X/></button>
        </header>
        <div className="tabs" role="group" aria-label="Inspector views">
          {tabs.map(([name,label])=><button key={name} aria-pressed={tab===name} onClick={()=>switchTab(name)}>{label}</button>)}
        </div>
        {tab==='source'&&(id?<Source key={id} {...{repo,id,line,open,trace,note,plan,edge,chooseEdge}}/>:noFile)}
        <div className="pane" hidden={tab!=='trace'}>
          <Investigate {...{repo,id,line,post,open,note,request,question,setQuestion,selection,edge,result,setResult,overlay,setOverlay,plan,refresh,clearSelection}} active={tab==='trace'&&!covered}/>
        </div>
        {tab==='plan'&&(proposal?<Plan {...{repo,proposal,setProposal,open,result,refreshImpact}} note={s=>note({...s,kind:'proposal'})}
          current={id} begin={plan} overlay={compare} setOverlay={setCompare} patch={()=>beginEdit(proposal.id)}/>:noFile)}
        <div className="pane" hidden={tab!=='patch'}>
          {edit||patch?<Patch {...{repo,post,edit,setEdit,patch,setPatch,proposal}} current={id} begin={beginEdit} close={()=>show(id?'source':'')} handoff={()=>show('notes')}/>:noFile}
        </div>
        <div className="pane" hidden={tab!=='notes'}>
          <Notebook key={identity(repo)} {...{repo,line,context,post,draft}} focus={id} open={(file,n)=>open(file,n,'notes')} delta={repo.delta}
            onInspect={(file,n)=>open(file,n,'source')} onDirty={setNotesDirty}
            visible={tab==='notes'} onVisibilityChange={v=>show(v?'notes':'')} onRestore={restore}/>
        </div>
      </aside>
    </main>
  </>
}

function App() {
  const [repo,setRepo]=useState(null),[auth,signIn]=useState(false)
  const [modal,setModal]=useState(false),[issue,setIssue]=useState(''),[busy,setBusy]=useState('')
  const [dirty,markDirty]=useState(false),pending=useRef(null)
  function openDialog(){setIssue('');setModal(true)}
  function cancel(){
    pending.current?.abort();pending.current=null
    setBusy('');setIssue('Import canceled. The current board is unchanged.')
    setModal(true)
  }
  async function load(mode,options={}) {
    pending.current?.abort()
    const c=pending.current=new AbortController()
    const {signal}=c
    setIssue('');setBusy(mode==='github'?'Resolving GitHub source…':mode==='restore'?'Restoring pinned snapshot…':'Indexing source…')
    try {
      let body=options,omitted=0
      if(mode==='folder') {
        if(!repo&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
          throw Error('Open the workspace first to confirm where selected files are sent.')
        }
        const {selected,preview}=options
        const read=await readFolder(preview,selected,signal,n=>setBusy('Reading '+n+' / '+selected.length+' files…'))
        body=read.body;omitted=read.omitted
        setBusy('Building the source index…')
      }
      const next=await post(mode,body,signal)
      if(signal.aborted)return
      if(!next.nodes?.length||!next.files)throw Error('No indexed source. Choose another folder or repository.')
      const data={...next,mode,omitted,url:mode==='github'?options.url:undefined}
      if(repo&&identity(repo)!==identity(data)&&(dirty||repo.hosted)&&
        !confirm('Replace this board? Unsaved drawings, proposals, edited copies and session notes will be lost.'))return
      setRepo({...data,delta:changes(repo,data)})
      setModal(false)
    }catch(e){
      if(!signal.aborted){setIssue(e.message);setModal(true)}
    }finally{
      if(pending.current===c){pending.current=null;setBusy('')}
    }
  }
  useEffect(()=>{
    const login=()=>{
      pending.current?.abort();pending.current=null
      setBusy('');setModal(false);setRepo(null);markDirty(false);signIn(true)
    }
    window.addEventListener('login',login)
    load('workspace')
    return ()=>{pending.current?.abort();window.removeEventListener('login',login)}
  },[])
  // Sign-in and workspace have disjoint hook trees, including a mid-session 401.
  if(auth)return <Login post={post} onSuccess={()=>{signIn(false);load('workspace')}}/>
  return <>
    {repo?<Workspace key={identity(repo)} {...{repo,load,openDialog,busy,markDirty}} covered={modal}/>:
      <div className="welcome">{brand}{!busy&&<button className="primary" onClick={openDialog}>Open repo</button>}</div>}
    {modal?<OpenRepo {...{repo,load,cancel,busy,issue,post,dirty}} close={()=>setModal(false)}/>:
      busy&&<div className="loading" role="status">{busy}<button onClick={cancel}>Cancel</button></div>}
  </>
}

createRoot(document.getElementById('root')).render(<App/>)
