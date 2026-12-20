import React,{useCallback,useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ArrowRight,PanelLeft,X} from 'lucide-react'
import {changes,validateAnchor} from './evidence.js'
import {boardReducer,emptyCanvas,initBoard} from './board.js'
import {layerName,leaf,readFolder,startProposal,supports} from './workspace.js'
import Login from './Login.jsx'
import {BrandArrival,canBrandArrive} from './BoardBrand.jsx'
import {EntryEmpty} from './EntryHome.jsx'
import JudgeAccess,{takeJudgeInvite} from './JudgeAccess.jsx'
import {judgeLimitMessage,untilNextISTDay} from './judgeLimits.js'
import OpenRepo from './OpenRepo.jsx'
import Explorer from './Explorer.jsx'
import Diagram from './Diagram.jsx'
import Source from './Source.jsx'
import Investigate from './Investigate.jsx'
import Plan from './Plan.jsx'
import Patch from './Patch.jsx'
import {readShelf} from './legacyShelf.js'
import {currentMemory} from './session.js'
import {entryAnchor} from './repoLearning.js'
import Continuity from './Continuity.jsx'
import {quietContinuity} from './continuity.js'
import {advanceShelf} from './revisionShelf.js'
import WelcomeGuide from './WelcomeGuide.jsx'
import {useWelcomeGuide} from './useWelcomeGuide.js'
import './style.css'
import './diagram.css'
import {CanvasHeading,NativeHeader} from './NativeWorkspace.jsx'
import {Winter} from './Winter.jsx'
import NativeTurns from './NativeTurns.jsx'

async function post(action,body={},signal) {
  const res=await fetch('/api/'+action,{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await res.json().catch(()=>null)
  if(data?.login){window.dispatchEvent(new Event('login'));throw Error('Sign in to continue.')}
  if(!res.ok||!data||data.error) {
    const cap=judgeLimitMessage(data?.code)
    if(cap)window.dispatchEvent(new CustomEvent('traceboard:judge-limit',{detail:data.code}))
    const error=Error(cap||data?.error||'Unable to reach Traceboard. Check the server and retry.')
    error.status=res.status;error.code=data?.code
    throw error
  }
  return data
}

const projectScope=repo=>JSON.stringify([repo.connector||null,repo.access||null,repo.name,repo.scope||'',repo.mode,!!repo.hosted])
const identity=repo=>JSON.stringify([projectScope(repo),repo.digest||null,repo.revision,repo.commit||null,repo.hosted?repo.snapshotId:null])

// Begin with one real, connected neighborhood, not a wall of filenames.
const initialView=({repo,entry})=>initBoard({
  ...emptyCanvas(),...(repo.nodes.length>6&&entry?.neighbors?.length?{layer:layerName(entry.id)}:{})
})

function Workspace({repo,load,openDialog,openHelp,busy,dirtyRef,covered,continuity,setContinuity,shelf,revealing=false}) {
  const [left,setLeft]=useState(!!repo.ticket),[tab,setTab]=useState('')
  const [history,nav]=useState({list:[{id:null,line:1}],at:0})
  const cursor=history.list[history.at], {id,line}=cursor
  const [selection,setTargets]=useState([]),[edge,setEdge]=useState(null)
  const entry=useMemo(()=>entryAnchor(repo),[repo])
  const [board,dispatch]=useReducer(boardReducer,{repo,entry},initialView)
  const [question,setQuestion]=useState(repo.ticket?.title?.slice(0,1000)||'')
  const [voiceStart,startVoice]=useState(0),[result,setResult]=useState(null),[overlay,setOverlay]=useState(true)
  const [proposal,setProposal]=useState(null),[compare,setCompare]=useState(true)
  const [edit,setEdit]=useState(null),[patch,setPatch]=useState(null)
  const [handoffRequest,setHandoffRequest]=useState(0)
  const [canvasExpanded,setCanvasExpanded]=useState(false)
  const [toolsSlot,setToolsSlot]=useState(null)
  const [speakingFocus,setSpeakingFocus]=useState(null)
  const [guideSpeaker,setGuideSpeaker]=useState(false)
  const [lesson,setLesson]=useState(null)
  const [actionPlan,setActionPlan]=useState(null),[cancelRequest,setCancelRequest]=useState(0)
  const [pendingVoice,setPendingVoice]=useState(null)
  const memory=useMemo(()=>currentMemory(repo,readShelf(repo).book),[repo])
  const [agentPeek,setAgentPeek]=useState(null)
  const searchRef=useRef(null),nonce=useRef(0)
  const inspectorRef=useRef(null),sourceOpener=useRef(null),enterSource=useRef(false),historyFocus=useRef('')
  const [nativeIncoming,setNativeIncoming]=useState(null),[nativeVoice,setNativeVoice]=useState(null)
  const active=tab||null
  const dirty=!!(proposal||patch||board.canvas.marks.length||board.canvas.pins.length||edit&&edit.text!==repo.files[edit.id])
  useLayoutEffect(()=>{
    // Refresh can finish after the user starts editing. The replacement guard
    // must read the latest committed board, not the state when import began.
    dirtyRef.current=dirty
    function confirmLeave(e){e.preventDefault();e.returnValue=''}
    if(dirty)window.addEventListener('beforeunload',confirmLeave)
    return ()=>window.removeEventListener('beforeunload',confirmLeave)
  },[dirty,dirtyRef])
  function openHandoff(){
    if(tab==='voice'||tab==='trace')cancelPlan()
    setTab('');setLeft(false);setCanvasExpanded(false)
    setHandoffRequest(n=>n+1)
  }
  function inkContext(targets,_link,caption=''){
    if(!targets?.length||tab==='voice')return
    setCanvasExpanded(false);setTab('');setLeft(false)
    nativePrompt(caption)
  }
  function show(name,focusSource=true) {
    if(name==='source'&&tab!=='source'){
      const from=document.activeElement
      sourceOpener.current=focusSource?{from,fallback:from?.closest('.ntv')?'.chat-toggle':
        from?.closest('.tree')?'button.studio-files':'.native-focus'}:null
      enterSource.current=focusSource
    }
    setTab(name)
    if(name)setLeft(false)
  }
  useLayoutEffect(()=>{
    if(tab!=='source'||(!enterSource.current&&!historyFocus.current))return
    enterSource.current=false
    const panel=inspectorRef.current
    // Across files React remounts the reader. Keep keyboard history navigation
    // on the same control, or land on the new file when the history ends.
    const target=(historyFocus.current&&panel?.querySelector('button[aria-label="'+historyFocus.current+'"]:not(:disabled)'))||
      panel?.querySelector('.source-heading h3')||panel
    historyFocus.current=''
    target?.focus({preventScroll:true})
  },[tab,id,line])
  function closeInspector(){
    const opener=tab==='source'?sourceOpener.current:null
    const wasInside=inspectorRef.current?.contains(document.activeElement)
    show('')
    if(!opener&&!wasInside)return
    requestAnimationFrame(()=>{
      // A source opened from Explorer or a collapsed citation has no visible trigger left.
      const targets=[opener?.from,opener&&document.querySelector(opener.fallback),document.querySelector('button.studio-files')]
      for(const el of targets)if(el&&el!==document.body&&el.getClientRects().length&&!el.matches(':disabled')){
        el.focus({preventScroll:true})
        if(document.activeElement===el)break
      }
    })
  }
  function nativePrompt(text){
    const value=typeof text==='string'?text:''
    setNativeIncoming({text:value.slice(0,1000),token:++nonce.current})
    setTab('')
  }
  function browse(next=true) {
    setLeft(next)
    if(next)setTab('')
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
    show(panel==='trace'&&tab==='voice'?'voice':panel)
  }
  function chooseEdge(e) {
    const source=e.anchor||e.source,target=e.targetId||e.target
    navigate(source,e.line)
    setTargets([source,target]);setEdge({source,target,line:e.line,kind:e.kind})
    show('source')
  }
  function deselect(){
    clearSelection()
    navigate(null)
    if(tab==='source')show('')
    if(actionPlan)cancelPlan()
  }
  function select(paths,link) {
    if(!paths.length&&id)return deselect()
    setTargets(paths);setEdge(link||null)
    if(paths.length) {
      navigate(link?.source||paths[0],link?.line||1)
      if((tab==='trace'||tab==='voice')&&document.querySelector('[data-voice-live="true"]'))cancelPlan()
      else{
        if(actionPlan)cancelPlan()
        show('')
      }
    }
  }
  function jump(by) {
    clearSelection()
    if(tab==='source')historyFocus.current=by<0?'Back':'Forward'
    nav(prev=>({...prev,at:Math.max(0,Math.min(prev.list.length-1,prev.at+by))}))
  }
  function stopWalkthrough(){
    setPendingVoice(null);setCancelRequest(n=>n+1)
  }
  function cancelPlan(){
    setActionPlan(null);setAgentPeek(null);stopWalkthrough()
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
    show('voice')
  }
  function beginVoice(){
    if(!supports(repo,'voice')||covered)return
    cancelPlan()
    show('voice')
    startVoice(n=>n+1)
  }
  function openFromBoard(path,number,panel) {
    if(number!=null||panel){open(path,number,panel);return}
    if(!Object.hasOwn(repo.files,path))return
    if(path===id&&selection.length<=1)return deselect()
    if(tab==='voice'){select([path]);return}
    clearSelection();navigate(path);show('')
    if(actionPlan)cancelPlan()
  }
  function publishNativePlan(next,steps){
    setLesson(next&&steps?{plan:next,steps,mentor:true}:null);setActionPlan(next)
    if(!next){setOverlay(false);window.dispatchEvent(new Event('traceboard:clear-guide'))}
    else setOverlay(true)
  }
  function openAgentSource(path,number) {
    // A delayed guide cue must not unmount an editor the user just opened.
    if(['plan','patch'].includes(tab))return
    if(tab==='voice')return
    if(tab==='trace'){
      navigate(path,number)
      setAgentPeek({path,line:number})
    } else {clearSelection();navigate(path,number);show('source',false)}
  }
  function restoreAgentView(saved) {
    setAgentPeek(null);setOverlay(false)
    if(!saved)return
    navigate(saved.id,saved.line)
    if(['','source','trace','plan','patch'].includes(saved.tab))show(saved.tab)
  }
  function trace(text){
    setCanvasExpanded(false)
    nativePrompt(text)
  }
  function note(step) {
    if(!Object.hasOwn(repo.files,step.id))return
    // A cited source can become a conversation turn, never a manual chapter form.
    navigate(step.id,step.line);setTargets([step.id]);setEdge(null)
    inkContext([step.id],null,step.caption||'Explain this source line.')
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
  function beginEdit(target,requestText='',candidate=null) {
    if(!target){show('patch');return}
    if(candidate||edit?.id!==target){
      if((patch||edit&&edit.text!==repo.files[edit.id])&&!confirm('Replace your current proposed diff? Export it first if you need to keep it.'))return
      setPatch(null);setEdit({id:target,text:candidate?.after??repo.files[target],candidate,initialRequest:typeof requestText==='string'?requestText.slice(0,1000):''})
    }
    if(typeof requestText==='string'&&requestText)navigate(target,1)
    show('patch')
  }
  function refresh() {
    if(['restore','folder','archive'].includes(repo.mode))openDialog()
    else load(repo.mode,repo.mode==='github'?{url:repo.url,scope:repo.scope,side:repo.side,access:repo.access}:{})
  }
  useEffect(()=>{
    function key(e){
      if(covered||document.querySelector('.workspace-tool-menu:popover-open')||e.defaultPrevented||e.isComposing||e.target.closest?.('dialog'))return
      if(e.key==='Escape'&&tab==='source'&&inspectorRef.current?.contains(e.target)&&!e.target.closest?.('select')){
        e.preventDefault();closeInspector();return
      }
      if(e.target.closest?.('input, textarea, select, [contenteditable]'))return
      if(e.key==='Escape'){if(tab)closeInspector();else if(left)setLeft(false);else if(id)deselect()}
      if(e.key==='/'||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){
        e.preventDefault();browse();requestAnimationFrame(()=>searchRef.current?.focus())
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[tab,covered,board.canvas.camera,actionPlan,left,id])
  const noFile=<div className="panel-body"><h3>Choose a starting point</h3>
    <p>Pick a file on the map or browse the indexed source.</p>
    <button className="secondary" onClick={()=>browse()}><PanelLeft/>Explorer</button>
    {(repo.suggestions||repo.nodes).slice(0,4).map(n=><button key={n.id} onClick={()=>open(n.id,n.line)}>{n.id}</button>)}
  </div>
  const sourceOpen=tab==='source'&&!!id
  const historyControls=<>
    <button type="button" title="Back" aria-label="Back" disabled={!history.at} onClick={()=>jump(-1)}><ArrowLeft/></button>
    <button type="button" title="Forward" aria-label="Forward" disabled={history.at===history.list.length-1} onClick={()=>jump(1)}><ArrowRight/></button>
  </>
  const closeControl=<button type="button" title="Close panel" aria-label="Close panel" onClick={closeInspector}><X/></button>
  return <>
    <NativeHeader {...{repo,busy,covered,post,openDialog,openHelp,browse,left,refresh,revealing}} onHandoff={openHandoff} toolsSlot={setToolsSlot}/>
    <main className="native-workbench tb-arrival-content" inert={revealing} data-canvas-expanded={canvasExpanded||undefined}>
      <div className="native-stage">
      <CanvasHeading focus={id&&!sourceOpen?cursor:null} inspect={()=>open(id,line)} entry={!id&&!result&&entry&&board.canvas.layer===layerName(entry.id)?entry:null} inspectEntry={()=>entry&&open(entry.id,entry.line)} canvasExpanded={canvasExpanded} toggleCanvas={()=>setCanvasExpanded(v=>!v)}/>
      {left&&<Explorer {...{repo,open,load,searchRef}} ask={path=>{select([path]);inkContext([path])}} focus={id} close={()=>browse(false)}/>}
      <div className="board">
        <Diagram {...{repo,cursor,post,chooseEdge,board,dispatch,selection}} open={openFromBoard} plan={plan} setSelection={select}
          speakingFocus={speakingFocus} lesson={lesson?.plan===actionPlan?lesson:null} speaker={!covered&&tab!=='voice'&&guideSpeaker} actionPlan={actionPlan} onCancelPlan={stopWalkthrough} onOpenSource={openAgentSource}
          inspectorTab={tab} onRestoreView={restoreAgentView} shelf={shelf} toolsSlot={toolsSlot} onInkTarget={inkContext}
          onSketch={(file,caption)=>{if(!Object.hasOwn(repo.files,file))return;select([file]);inkContext([file],null,caption||'Explain '+leaf(file))}}
          steps={overlay?result?.steps:null} proposal={compare?proposal:null}/>
        {!repo.capabilities?.judgeGuest&&<Continuity {...{repo,memory,question,open}} focus={id} preferences={continuity} change={setContinuity} showHistory={openHandoff}/>}
      </div>
      <aside hidden={!active} className="inspector" aria-label={sourceOpen?'Source':'Inspector'} ref={inspectorRef} tabIndex={-1}>
        {!sourceOpen&&<header className="crumb">
          {historyControls}
          <strong title={id||repo.name}>{id?id+':'+line:repo.name}</strong>
          {closeControl}
        </header>}
        {tab==='source'&&(id?<Source navigation={<>{historyControls}{closeControl}</>} editCopy={()=>beginEdit(id)} key={id} {...{repo,id,line,open,trace,note,edge,chooseEdge}} plan={plan}/>:noFile)}
        <div className="pane" hidden={tab!=='trace'&&tab!=='voice'}>
          <Investigate {...{repo,id,line,post,open,note,voiceStart,question,selection,edge,result,overlay,setOverlay,plan,refresh}}
            setQuestion={tab==='voice'?value=>{setQuestion(value);nativePrompt(value)}:setQuestion}
            setResult={value=>{setResult(value);if(tab==='voice'&&value?.steps?.length)setNativeVoice({token:++nonce.current,text:value.question,result:value})}}
            active={(tab==='trace'||tab==='voice')&&!covered}
            setSpeakingFocus={setSpeakingFocus} voiceMode={tab==='voice'} onPlan={(plan,steps)=>{setLesson(steps?{plan,steps}:null);setActionPlan(plan)}} cancelRequest={cancelRequest} pendingVoice={pendingVoice} memory={memory}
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
          {edit||patch?<Patch {...{repo,post,edit,setEdit,patch,setPatch,proposal,note}} initialRequest={edit?.initialRequest} current={id} begin={beginEdit} close={()=>show(id?'source':'')} handoff={openHandoff}/>:noFile}
        </div>
      </aside>
      </div>
      <section className="native-dialogue" aria-label="Shared canvas conversation">
        <NativeTurns sourceOpen={sourceOpen} setGuideSpeaker={setGuideSpeaker} {...{repo,post,selection,edge,memory}} focus={id?cursor:null} canvas={board.canvas}
          covered={!!(covered||tab==='voice')} cancelToken={cancelRequest} incoming={nativeIncoming} voiceTurn={nativeVoice} handoffRequest={handoffRequest}
          onOpenSource={(file,n)=>open(file,n)} onPlan={publishNativePlan}
          onResult={next=>{if(next?.steps?.length){setResult(next);setOverlay(true);setQuestion(next.question||'')}}}
          onReviewDiff={(file,text,candidate)=>{if(Object.hasOwn(repo.files,file))beginEdit(file,text,candidate)}}
          onVoice={beginVoice} onInterrupt={cancelPlan} onClearSelection={deselect}/>
      </section>
    </main>
  </>
}

function App({afterJudge=false,judgeLeaving=false}) {
  const [source,setRepo]=useState(null),[auth,signIn]=useState(false)
  const [judgeLimit,setJudgeLimit]=useState('')
  const repo=useMemo(()=>source?.capabilities?.judgeGuest&&judgeLimit?
    {...source,judgeLimit:judgeLimitMessage(judgeLimit),capabilities:{...source.capabilities,text:false,patch:false,sketch:false}}:source,[source,judgeLimit])
  const [modal,setModal]=useState(false),[issue,setIssue]=useState(''),[busy,setBusy]=useState(afterJudge?'Indexing source.':'')
  const [arrival,setArrival]=useState(()=>afterJudge&&canBrandArrive())
  const [leaving,setLeaving]=useState(false)
  const finishLeaving=useCallback(()=>setLeaving(false),[])
  const finishArrival=useCallback(()=>setArrival(false),[])
  const dirtyRef=useRef(false),pending=useRef(null)
  const [continuity,setContinuity]=useState(quietContinuity),[shelf,setShelf]=useState([])
  const guide=useWelcomeGuide(!auth&&!arrival&&repo?.capabilities?.welcomeGuide===true,!!repo?.hosted)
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
        !confirm('Replace this board? Unsaved drawings, proposed edits and this conversation will leave the screen.'))return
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
      guide.reset()
      setArrival(false);setLeaving(false);setBusy('');setModal(false);setRepo(null);setJudgeLimit('');setShelf([]);setContinuity(quietContinuity());dirtyRef.current=false;signIn(true)
    }
    const cap=e=>setJudgeLimit(e.detail)
    window.addEventListener('login',login)
    window.addEventListener('traceboard:judge-limit',cap)
    load('workspace')
    return ()=>{pending.current?.abort();window.removeEventListener('login',login);window.removeEventListener('traceboard:judge-limit',cap)}
  },[])
  useEffect(()=>{
    if(judgeLimit!=='JUDGE_BUDGET')return
    const timer=setTimeout(()=>setJudgeLimit(code=>code==='JUDGE_BUDGET'?'':code),untilNextISTDay()+500)
    return ()=>clearTimeout(timer)
  },[judgeLimit])
  const revealing=arrival||leaving||judgeLeaving
  function enterWorkspace(){
    const animate=canBrandArrive()
    setLeaving(animate);setArrival(animate);signIn(false);load('workspace')
  }
  return <>
    {(auth||leaving)&&<Login post={post} onSuccess={enterWorkspace} leaving={leaving} onLeave={finishLeaving}/>}
    {!auth&&(repo?<Workspace key={identity(repo)} {...{repo,load,openDialog,busy,dirtyRef,continuity,setContinuity,shelf,revealing}} openHelp={guide.replay} covered={revealing||modal||guide.open}/>:
      <EntryEmpty busy={busy} onHelp={guide.replay} onOpen={openDialog} revealing={revealing}/>)}
    {arrival&&<BrandArrival waitingForSlide={leaving||judgeLeaving} ready={!!repo||!busy} onComplete={finishArrival} onCancel={cancel}/>}
    {!auth&&!revealing&&(guide.open&&<WelcomeGuide repoName={repo?.name} onDismiss={guide.dismiss} onOpenRepository={()=>{guide.dismiss();openDialog()}}/>)}
    {!auth&&!revealing&&(modal?<OpenRepo {...{repo,load,cancel,busy,issue,post,dirtyRef}} close={()=>setModal(false)}/>:
      busy&&<div className="loading" role="status">{busy}<button onClick={cancel}>Cancel</button></div>)}
  </>
}

const initialJudgePath=location.pathname==='/judge'||location.pathname==='/judge/'
const takeInvite=initialJudgePath?takeJudgeInvite():null
function Root(){
  const [judgePath,setJudgePath]=useState(initialJudgePath),[judgeLeaving,setJudgeLeaving]=useState(false)
  const finishJudgeSlide=useCallback(()=>setJudgeLeaving(false),[])
  const enterJudge=useCallback(()=>{
    history.replaceState(history.state,'','/')
    setJudgeLeaving(canBrandArrive());setJudgePath(false)
  },[])
  return <Winter>
    {(judgePath||judgeLeaving)&&<JudgeAccess takeInvite={takeInvite} onSuccess={enterJudge} leaving={judgeLeaving} onLeave={finishJudgeSlide}/>}
    {!judgePath&&<App afterJudge={initialJudgePath} judgeLeaving={judgeLeaving}/>}
  </Winter>
}
createRoot(document.getElementById('root')).render(<Root/>)
