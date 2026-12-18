import React,{useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ArrowRight,BookOpen,ChevronDown,CircleHelp,GitBranch,Mic,PanelLeft,Plus,RefreshCw,Route,Map as MapIcon,X} from 'lucide-react'
import {changes,validateAnchor} from './evidence.js'
import {boardReducer,emptyCanvas,initBoard} from './board.js'
import {leaf,readFolder,startProposal,supports} from './workspace.js'
import Login from './Login.jsx'
import OpenRepo from './OpenRepo.jsx'
import {WatchBadge} from './SourcePickers.jsx'
import Explorer from './Explorer.jsx'
import Diagram from './Diagram.jsx'
import Source from './Source.jsx'
import Investigate from './Investigate.jsx'
import Plan from './Plan.jsx'
import Patch from './Patch.jsx'
import Notebook from './Notebook.jsx'
import Continuity from './Continuity.jsx'
import {quietContinuity} from './continuity.js'
import {advanceShelf} from './revisionShelf.js'
import WelcomeGuide from './WelcomeGuide.jsx'
import {useWelcomeGuide} from './useWelcomeGuide.js'
import './style.css'
import './diagram.css'
import {CanvasHeading,NativeHeader} from './NativeWorkspace.jsx'
import NativeTurns from './NativeTurns.jsx'
import {BoardBrand} from './BoardBrand.jsx'
import './review-workspace.css'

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

const projectScope=repo=>JSON.stringify([repo.connector||null,repo.access||null,repo.name,repo.scope||'',repo.mode,!!repo.hosted])
const identity=repo=>JSON.stringify([projectScope(repo),repo.digest||null,repo.revision,repo.commit||null,repo.hosted?repo.snapshotId:null])
const desktop=()=>window.matchMedia('(min-width: 960px)').matches
const initialView=()=>initBoard(emptyCanvas())
const brand=<BoardBrand/>
const tabs=[['source','Source'],['trace','Trace'],['plan','Plan'],['patch','Patch'],['notes','Handoff']]

function Workspace({repo,load,openDialog,openHelp,busy,dirtyRef,covered,continuity,setContinuity,shelf,exploring,setExploring}) {
  const [left,setLeft]=useState(exploring&&!!repo.ticket),[tab,setTab]=useState('')
  const [history,nav]=useState({list:[{id:null,line:1}],at:0})
  const cursor=history.list[history.at], {id,line}=cursor
  const [selection,setTargets]=useState([]),[edge,setEdge]=useState(null)
  const [board,dispatch]=useReducer(boardReducer,repo,initialView)
  const [question,setQuestion]=useState(repo.ticket?.title?.slice(0,1000)||'')
  const [request,run]=useState(null),[result,setResult]=useState(null),[overlay,setOverlay]=useState(true)
  const [proposal,setProposal]=useState(null),[compare,setCompare]=useState(true)
  const [edit,setEdit]=useState(null),[patch,setPatch]=useState(null)
  const [draft,setDraft]=useState(null),[notesDirty,setNotesDirty]=useState(false)
  const [speakingFocus,setSpeakingFocus]=useState(null)
  const [lesson,setLesson]=useState(null),[speaker,setSpeaker]=useState(false)
  const [actionPlan,setActionPlan]=useState(null),[cancelRequest,setCancelRequest]=useState(0)
  const [pendingVoice,setPendingVoice]=useState(null),[memory,setMemory]=useState(null)
  const [agentPeek,setAgentPeek]=useState(null),[insightRuns,setInsightRuns]=useState([])
  const searchRef=useRef(null),questionRef=useRef(null),nonce=useRef(0)
  const [nativeIncoming,setNativeIncoming]=useState(null),[nativeVoice,setNativeVoice]=useState(null)
  const active=tab||null
  function switchMode(next){
    if(next===exploring)return
    if(tab==='voice'||tab==='trace')cancelPlan()
    setLeft(false);setTab('');setExploring(next)
  }
  function mode(){switchMode(!exploring)}
  const dirty=!!(notesDirty||proposal||patch||board.canvas.marks.length||board.canvas.pins.length||edit&&edit.text!==repo.files[edit.id])
  useLayoutEffect(()=>{
    // Refresh can finish after the user starts editing. The replacement guard
    // must read the latest committed board, not the state when import began.
    dirtyRef.current=dirty
    function confirmLeave(e){e.preventDefault();e.returnValue=''}
    if(dirty)window.addEventListener('beforeunload',confirmLeave)
    return ()=>window.removeEventListener('beforeunload',confirmLeave)
  },[dirty,dirtyRef])
  const context=useMemo(()=>({
    canvas:board.canvas,
    ...(proposal?{proposal}:{}),
    ...(patch&&patch.diff.length<=125000?{patch}:{}),
    ...(result?{investigation:{question:result.question,steps:result.steps.map(step=>({...step,caption:step.caption.slice(0,1200)}))}}:{})
  }),[board.canvas,proposal,patch,result])
  function restore(saved) {
    cancelPlan()
    if (saved.canvas)dispatch({type:'restore',canvas:saved.canvas})
    if (saved.proposal){setProposal(saved.proposal);setCompare(true)}
    if (saved.patch){setEdit(null);setPatch(saved.patch)}
    if (saved.investigation){setResult(saved.investigation);setQuestion(saved.investigation.question);setOverlay(true)}
  }
  function show(name) {
    setTab(name)
    if(name&&(!desktop()||!exploring))setLeft(false)
  }
  function nativePrompt(text){
    const value=typeof text==='string'?text:''
    setNativeIncoming({text:value.slice(0,1000),token:++nonce.current})
    setTab('')
  }
  function browse(next=true) {
    setLeft(next)
    if(next&&(!desktop()||!exploring))setTab('')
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
    show(!exploring&&panel==='trace'?(tab==='voice'?'voice':''):panel)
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
      if((tab==='trace'||tab==='voice')&&document.querySelector('[data-voice-live="true"]'))cancelPlan()
      else{
        if(actionPlan)cancelPlan()
        show('')
        questionRef.current?.focus()
      }
    }
  }
  function jump(by) {
    clearSelection()
    nav(prev=>({...prev,at:Math.max(0,Math.min(prev.list.length-1,prev.at+by))}))
  }
  function stopWalkthrough(){
    setPendingVoice(null);setCancelRequest(n=>n+1)
  }
  function cancelPlan(){
    setActionPlan(null);setAgentPeek(null);stopWalkthrough()
  }
  function replayPlan(next){
    stopWalkthrough();setActionPlan(next)
  }
  function onVoiceTranscript(text,{model=false,context,anchor,audioReady,restoreFocus=false}={}) {
    if(typeof text!=='string'||!text.trim()||covered)return
    if(restoreFocus){
      // Resume the cited path, not the selection made during the interruption.
      if(!validateAnchor(repo,anchor))return
      clearSelection();navigate(anchor.id,anchor.line)
    }
    setActionPlan(null);setAgentPeek(null)
    setQuestion(text.slice(0,1000))
    setPendingVoice({text:text.slice(0,1000),model:model===true,context,anchor,audioReady,token:++nonce.current})
    show(exploring?'trace':'voice')
  }
  function reviewVoice() {
    if(!supports(repo,'voice'))return
    show(exploring?'trace':'voice')
    requestAnimationFrame(()=>{
      const panel=document.querySelector('.trace-panel .voice-panel')
      if(panel){panel.open=true;panel.querySelector('summary')?.focus()}
    })
  }
  function openFromBoard(path,number,panel) {
    if(exploring||number!=null||panel){open(path,number,panel);return}
    if(!Object.hasOwn(repo.files,path))return
    clearSelection();navigate(path);show('')
    if(actionPlan)cancelPlan()
  }
  function publishNativePlan(next,steps){
    setLesson(next&&steps?{plan:next,steps}:null);setActionPlan(next)
    if(!next){setOverlay(false);window.dispatchEvent(new Event('traceboard:clear-guide'))}
    else setOverlay(true)
  }
  function openAgentSource(path,number) {
    // A delayed guide cue must not unmount an editor the user just opened.
    if(!exploring){
      if(!tab||tab==='source'){navigate(path,number);show('source')}
      return
    }
    if(['plan','patch','notes'].includes(tab))return
    if(tab==='trace'){
      navigate(path,number)
      setAgentPeek({path,line:number})
    } else open(path,number)
  }
  function restoreAgentView(saved) {
    setAgentPeek(null);setOverlay(false)
    if(!saved)return
    navigate(saved.id,saved.line)
    if(saved.tab===''||tabs.some(([name])=>name===saved.tab))show(saved.tab)
  }
  function trace(text,typed=false) {
    if(!exploring){nativePrompt(text);return}
    setActionPlan(null);setPendingVoice(null);setAgentPeek(null)
    if(typeof text==='string')setQuestion(text.slice(0,1000))
    show('trace');run({typed})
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
  function beginEdit(target,requestText='') {
    if(!target){show('patch');return}
    if(edit?.id!==target){
      if((patch||edit&&edit.text!==repo.files[edit.id])&&!confirm('Replace your current proposed diff? Export it first if you need to keep it.'))return
      setPatch(null);setEdit({id:target,text:repo.files[target],initialRequest:typeof requestText==='string'?requestText.slice(0,1000):''})
    }
    if(typeof requestText==='string'&&requestText)navigate(target,1)
    show('patch')
  }
  function switchTab(next) {
    if(next==='plan')plan()
    else if(next==='patch'&&!edit&&!patch)beginEdit(proposal?.id||id)
    else show(next)
  }
  function refresh() {
    if(['restore','folder','archive'].includes(repo.mode))openDialog()
    else load(repo.mode,repo.mode==='github'?{url:repo.url,scope:repo.scope,side:repo.side,access:repo.access}:{})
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
  },[tab,covered,exploring,board.canvas.camera,actionPlan])
  const noFile=<div className="panel-body"><h3>Choose a starting point</h3>
    <p>Pick a file on the map or browse the indexed source.</p>
    <button className="secondary" onClick={()=>browse()}><PanelLeft/>Explorer</button>
    {(repo.suggestions||repo.nodes).slice(0,4).map(n=><button key={n.id} onClick={()=>open(n.id,n.line)}>{n.id}</button>)}
  </div>
  return <>
    {!exploring?<NativeHeader {...{repo,busy,covered,post,openDialog,openHelp,browse,left}} onTools={mode}
      onNotebook={()=>show(tab==='notes'?'':'notes')} notebook={tab==='notes'}/>:(
    <header className={'top review-top '+(exploring?'exploring':'guided')}>
      {brand}<i className="brand-divider" aria-hidden="true"/>
      <button className="repo" aria-label={exploring?undefined:'Open repo'} disabled={!!busy} title={'Choose repository · '+repo.name} onClick={openDialog}><GitBranch/><span>{repo.name}</span>{repo.hosted&&repo.capabilities?.githubSync&&<WatchBadge {...{repo,post,covered}}/>}<ChevronDown/></button>
      {exploring&&<><code title={(repo.commit?'Commit '+repo.commit+' · ':'')+'Snapshot '+repo.revision}>{(repo.commit||repo.revision).slice(0,8)}</code>
      <button className="reindex" title="Re-index source" aria-label="Re-index source" disabled={!!busy} onClick={refresh}><RefreshCw/></button>
      <button className="explore" aria-label="Explorer" aria-pressed={left} title="Explorer (Ctrl+K)" onClick={()=>browse(!left)}><PanelLeft/><span>Explorer</span></button></>}
      <div className="spacer"/>
      <button type="button" className="view-toggle" onClick={mode}>{exploring?<Route aria-hidden="true"/>:<MapIcon aria-hidden="true"/>}{exploring?'Shared canvas':'Explore repo'}</button>
      <button className="handoff" aria-label="Handoff" aria-pressed={tab==='notes'} onClick={()=>show(tab==='notes'?'':'notes')}><BookOpen/><span>Handoff</span></button>
      <button type="button" className="welcome-help" data-welcome-help aria-label="Help: quick tour" title="Help: quick tour" onClick={openHelp}><CircleHelp aria-hidden="true"/></button>
      {exploring&&<button className="primary add-repo" aria-label="Open repo" disabled={!!busy} onClick={openDialog}><Plus/><span>Open repo</span></button>}
    </header>)}
    <main className={exploring?'review-workspace exploring':'native-workbench'}>
      <div className={exploring?'native-advanced-shell':'native-stage'}>
      {!exploring&&<CanvasHeading repo={repo} focus={id?cursor:null} inspect={()=>open(id,line)}/>}
      {left&&<Explorer {...{repo,open,load,searchRef}} focus={id} close={()=>browse(false)}/>}
      <div className="board">
        <Diagram {...{repo,cursor,post,chooseEdge,board,dispatch,selection}} open={openFromBoard} plan={exploring?plan:()=>nativePrompt('')} setSelection={select}
          speakingFocus={speakingFocus} lesson={lesson?.plan===actionPlan?lesson:null} speaker={(tab==='trace'||tab==='voice')&&!covered?speaker:false} actionPlan={actionPlan} onCancelPlan={stopWalkthrough} onOpenSource={openAgentSource}
          inspectorTab={tab} onRestoreView={restoreAgentView} shelf={shelf} insightRuns={insightRuns}
          onSketch={(file,caption)=>{if(!Object.hasOwn(repo.files,file))return;select([file]);trace(caption||'Explain '+leaf(file))}}
          steps={overlay?result?.steps:null} proposal={compare?proposal:null}/>
        <Continuity {...{repo,memory,question,open}} focus={id} preferences={continuity} change={setContinuity} showHistory={()=>show('notes')}/>
        {exploring&&tab!=='trace'&&<form className="ask" onSubmit={e=>{e.preventDefault();trace(undefined,true)}}>
          {(selection.length||id)?<button type="button" className="chip" title="Clear focus" onClick={()=>{clearSelection();navigate(null);if(tab==='source')show('')}}>
            <span>{selection.length>1?selection.length+' files':leaf(id)}</span><X/>
          </button>:null}
          <input aria-label="Ask about this map" ref={questionRef} maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)}
            placeholder={selection.length?'Ask about your selection…':id?'What would break if this changed?':'Ask about this map or trace a path…'}/>
          {supports(repo,'voice')&&<button type="button" title="Review microphone access" aria-label="Review microphone access" onClick={reviewVoice}><Mic/></button>}
          <button className="primary" title={supports(repo,'text')?'Ask AI about the map':'Investigate in indexed source'} aria-label="Investigate map"><Route/><span>{supports(repo,'text')?'Ask AI':'Investigate'}</span></button>
        </form>}
      </div>
      <aside hidden={!active} className="inspector" aria-label="Inspector">
        <header className="crumb">
          <button title="Back" aria-label="Back" disabled={!history.at} onClick={()=>jump(-1)}><ArrowLeft/></button>
          <button title="Forward" aria-label="Forward" disabled={history.at===history.list.length-1} onClick={()=>jump(1)}><ArrowRight/></button>
          <strong title={id||repo.name}>{id?id+':'+line:repo.name}</strong>
          <button title="Close panel" aria-label="Close panel" onClick={()=>show('')}><X/></button>
        </header>
        {exploring?<div className="tabs" role="group" aria-label="Inspector views">
          {tabs.map(([name,label])=><button key={name} aria-pressed={tab===name} onClick={()=>switchTab(name)}>{label}</button>)}
        </div>:tab==='source'?<h2 className="review-pane-title">Source evidence</h2>:null}
        {tab==='source'&&(id?<Source key={id} {...{repo,id,line,open,trace,note,edge,chooseEdge}} plan={exploring?plan:()=>nativePrompt('')}/>:noFile)}
        <div className={'pane'+(!exploring?' native-voice':'')} hidden={tab!=='trace'&&tab!=='voice'}>
          <Investigate {...{repo,id,line,post,open,note,request,question,selection,edge,result,overlay,setOverlay,plan,refresh,clearSelection}}
            setQuestion={tab==='voice'?value=>{setQuestion(value);nativePrompt(value)}:setQuestion}
            setResult={value=>{setResult(value);if(!exploring&&tab==='voice'&&value?.steps?.length)setNativeVoice({token:++nonce.current,text:value.question,result:value})}}
            active={(tab==='trace'||tab==='voice')&&!covered}
            setSpeakingFocus={setSpeakingFocus} speaker={speaker} setSpeaker={setSpeaker} onPlan={(plan,steps)=>{setLesson(steps?{plan,steps}:null);setActionPlan(plan)}} cancelRequest={cancelRequest} pendingVoice={pendingVoice} memory={memory}
            onVoiceTranscript={onVoiceTranscript} onVoiceInterrupt={cancelPlan}/>
          {agentPeek&&<section className="panel-body source-peek" aria-label="Source opened by walkthrough">
            <div className="row"><h3>Source reference</h3>
              <button aria-label="Dismiss source reference" onClick={()=>setAgentPeek(null)}><X/></button></div>
            <button onClick={()=>open(agentPeek.path,agentPeek.line)}>{agentPeek.path}:{agentPeek.line}</button>
            <pre><code>{repo.files[agentPeek.path]?.split('\n')[agentPeek.line-1]?.slice(0,1000)}</code></pre>
          </section>}
        </div>
        {tab==='plan'&&(proposal?<Plan {...{repo,proposal,setProposal,open,result,refreshImpact}} note={s=>note({...s,kind:'proposal'})}
          current={id} begin={plan} overlay={compare} setOverlay={setCompare} patch={()=>beginEdit(proposal.id)}/>:noFile)}
        <div className="pane" hidden={tab!=='patch'}>
          {edit||patch?<Patch {...{repo,post,edit,setEdit,patch,setPatch,proposal,note}} initialRequest={edit?.initialRequest} current={id} begin={beginEdit} close={()=>show(id?'source':'')} handoff={()=>show('notes')}/>:noFile}
        </div>
        <div className="pane" hidden={tab!=='notes'}>
          <Notebook key={identity(repo)} {...{repo,line,context,post,draft}} focus={id} open={(file,n)=>open(file,n,'notes')} delta={repo.delta}
            onInspect={(file,n)=>open(file,n,'source')} onDirty={setNotesDirty}
            visible={tab==='notes'} actionPlan={actionPlan} onReplay={replayPlan} onMemory={setMemory} result={result}
            onInsightRuns={setInsightRuns} onVisibilityChange={v=>show(v?'notes':'')} onRestore={restore}/>
        </div>
      </aside>
      </div>
      <section className="native-dialogue" hidden={exploring} aria-label="Shared canvas conversation">
        <NativeTurns {...{repo,post,selection,edge,memory}} focus={id?cursor:null} canvas={board.canvas}
          covered={!!(covered||exploring||tab==='voice')} cancelToken={cancelRequest} incoming={nativeIncoming} voiceTurn={nativeVoice}
          onOpenSource={(file,n)=>open(file,n)} onPlan={publishNativePlan}
          onResult={next=>{if(next?.steps?.length){setResult(next);setOverlay(true);setQuestion(next.question||'')}}}
          onReviewDiff={(file,text)=>{if(Object.hasOwn(repo.files,file))beginEdit(file,text)}} onNotebook={()=>show('notes')}
          onVoice={reviewVoice} onInterrupt={cancelPlan} onClearSelection={()=>{clearSelection();navigate(null);if(tab==='source')show('')}}/>
      </section>
    </main>
  </>
}

function App() {
  const [repo,setRepo]=useState(null),[auth,signIn]=useState(false)
  const [modal,setModal]=useState(false),[issue,setIssue]=useState(''),[busy,setBusy]=useState('')
  const dirtyRef=useRef(false),pending=useRef(null)
  const [exploring,setExploring]=useState(false)
  const [continuity,setContinuity]=useState(quietContinuity),[shelf,setShelf]=useState([])
  const guide=useWelcomeGuide(!auth&&repo?.capabilities?.welcomeGuide===true,!!repo?.hosted)
  function openDialog(){guide.skipAutomatic();setIssue('');setModal(true)}
  function cancel(){
    pending.current?.abort();pending.current=null
    setBusy('');setIssue('Import canceled. The current board is unchanged.')
    setModal(true)
  }
  async function load(mode,options={}) {
    pending.current?.abort()
    const c=pending.current=new AbortController()
    const {signal}=c
    setIssue('');setBusy(mode==='sync'?'Checking the pinned update.':mode==='archive'?'Checking ZIP contents.':mode==='github'?'Resolving repository source…':mode==='restore'?'Restoring pinned snapshot…':'Indexing source…')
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
      const data={...next,mode:mode==='sync'?'github':mode,omitted,url:mode==='sync'?next.sourceURL:mode==='github'?options.url:undefined}
      if(repo&&identity(repo)!==identity(data)&&(dirtyRef.current||repo.hosted)&&
        !confirm('Replace this board? Unsaved drawings, proposals, edited copies and session notes will be lost.'))return
      setShelf(old=>advanceShelf(old,repo,data))
      setRepo({...data,delta:repo&&projectScope(repo)===projectScope(data)?changes(repo,data):[]})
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
      guide.reset();setExploring(false)
      setBusy('');setModal(false);setRepo(null);setShelf([]);setContinuity(quietContinuity());dirtyRef.current=false;signIn(true)
    }
    window.addEventListener('login',login)
    load('workspace')
    return ()=>{pending.current?.abort();window.removeEventListener('login',login)}
  },[])
  // Sign-in and workspace have disjoint hook trees, including a mid-session 401.
  if(auth)return <Login post={post} onSuccess={()=>{signIn(false);load('workspace')}}/>
  return <>
    {repo?<Workspace key={identity(repo)} {...{repo,load,openDialog,busy,dirtyRef,continuity,setContinuity,shelf,exploring,setExploring}} openHelp={guide.replay} covered={modal||guide.open}/>:
      <div className="welcome">{brand}{!busy&&<><button className="welcome-help" type="button" data-welcome-help aria-label="Help: quick tour" title="Help: quick tour" onClick={guide.replay}><CircleHelp aria-hidden="true"/></button><button className="primary" onClick={openDialog}>Open repo</button></>}</div>}
    {guide.open&&<WelcomeGuide onDismiss={guide.dismiss} onOpenRepository={()=>{guide.dismiss();openDialog()}}/>}
    {modal?<OpenRepo {...{repo,load,cancel,busy,issue,post,dirtyRef}} close={()=>setModal(false)}/>:
      busy&&<div className="loading" role="status">{busy}<button onClick={cancel}>Cancel</button></div>}
  </>
}

createRoot(document.getElementById('root')).render(<App/>)
