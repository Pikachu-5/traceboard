import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {CornerUpLeft,Mic,Square,Volume2,VolumeX,ChevronDown,X} from 'lucide-react'
import {sensitive} from './investigation.js'
import {supports} from './workspace.js'
import {approvedBody,starterPlan,reportPacks,pinOf,prepareExcerpts,previousMessages,readReply} from './nativeTurnData.js'
import GeneratedHandoff from './GeneratedHandoff.jsx'
import {useRepoLearning} from './useRepoLearning.js'
import {checkedFacts,entryAnchor} from './repoLearning.js'
import {cloudSpeaker,narrate} from './lesson.js'
import {Glyph,TraceMark} from './art/Icons.jsx'
import GlideSelect from './micro/GlideSelect.jsx'
import PromptBar from './micro/PromptBar.jsx'
import FoldSend from './micro/FoldSend.jsx'
import StatusMark from './micro/StatusMark.jsx'
import {mentionedFiles} from './micro/mentions.js'
import SourceStack from './micro/SourceStack.jsx'
import AgentRelay from './micro/AgentRelay.jsx'
import './native-turns.css'

const brief=(id)=>id?.split('/').at(-1)
const emptySelection=[]
function VoicePicker({voices,value,choose}){
  const options=[{value:'',label:'Off',tag:'Silent'},{value:'device',label:'Device',tag:'On device'},
    ...Object.entries(voices||{}).map(([id,accent])=>({value:id,label:id,tag:accent}))]
  return <GlideSelect ariaLabel="Narrate replies" options={options} value={value} onChange={choose}
    className="voice-picker" size="sm" actions align="right" menuWidth={205} placement="top"
    triggerContent={<>{value?<Volume2/>:<VolumeX/>}<span>{value==='device'?'Device':value||'Narrate'}</span></>}/>
}

export default function NativeTurns({repo,post,focus,sourceOpen=false,selection=emptySelection,edge,canvas,covered,cancelToken,incoming,voiceTurn,
  setGuideSpeaker,onOpenSource,onPlan,onResult,onReviewDiff,onVoice,onInterrupt,onClearSelection,handoffRequest=0}){
  const [expanded,setExpanded]=useState(true)
  const judge=repo.capabilities?.judgeGuest===true
  const memoryRoot=useRef(null),toolsToggle=useRef(null),modeHint=React.useId()
  const [replacement,setReplacement]=useState(null)
  const keepDraft=useRef(null)
  useLayoutEffect(()=>{if(replacement)keepDraft.current?.focus({preventScroll:true})},[replacement])
  const [draft,setDraft]=useState(''),[turns,setTurns]=useState([])
  const [busy,setBusy]=useState(''),[error,setError]=useState('')
  const field=useRef(null),scroller=useRef(null),run=useRef(null),nearBottom=useRef(true),lastVoice=useRef(null)
  const [showLearning,setShowLearning]=useState(false),[reportOpen,setReportOpen]=useState(null),[report,setReport]=useState(null)
  const {learning,ref:learnRef,epoch,availability,change,afterTurn,retry}=useRepoLearning(repo,post)
  const [localOnly,setLocalOnly]=useState(false),[recall,setRecall]=useState(true),[styles,setStyles]=useState([])
  const audio=useRef(null),speak=useRef(null),cancelAudio=useRef(null)
  const [voice,setVoice]=useState('')
  function selectVoice(name){
    cancelAudio.current?.()
    try{
      if(name&&name!=='device')audio.current??=cloudSpeaker(repo,post)
      speak.current=!name?false:name==='device'?narrate:audio.current.select(name)
      setGuideSpeaker(()=>speak.current)
      setVoice(name)
    }catch{setError('Audio unavailable. Try device narration.')}
  }
  useEffect(()=>()=>{cancelAudio.current?.();audio.current?.close()},[])
  const lastHandoff=useRef(handoffRequest)
  function changeMemory(next){setStyles([]);stop();setReport(null);change(next)}
  const ai=supports(repo,'text')&&!localOnly
  const revision=JSON.stringify([repo.snapshotId,repo.digest,repo.revision,repo.commit])
  const scope=JSON.stringify([revision,focus?.id,focus?.line,selection,edge?.target,canvas?.marks?.length||0,canvas?.pins?.length||0])
  const file=focus?.id
  const anchor=React.useMemo(()=>entryAnchor(repo),[repo])
  const startQuestion='I just joined this repository. Where should I start? Show me one useful path through the code on the board and explain why it matters.'
  const selected=[...new Set([file,...selection].filter(Boolean))]
  function openCitation(id,line){
    setShowLearning(false)
    setExpanded(false)
    onOpenSource(id,line)
  }
  const remember=t=>{
    setExpanded(true)
    setShowLearning(false)
    setTurns(list=>[...list,t].slice(-16))
  }
  useEffect(()=>{
    if(!showLearning)return
    memoryRoot.current?.querySelector('button')?.focus({preventScroll:true})
    function away(e){
      if(!memoryRoot.current?.contains(e.target))setShowLearning(false)
    }
    function escape(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setShowLearning(false);toolsToggle.current?.focus()}
    }
    document.addEventListener('pointerdown',away)
    document.addEventListener('keydown',escape,true)
    return ()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',escape,true)}
  },[showLearning])
  useLayoutEffect(()=>{
    if(expanded&&scroller.current&&nearBottom.current)scroller.current.scrollTop=scroller.current.scrollHeight
  },[expanded])
  const update=(id,change)=>setTurns(list=>list.map(t=>t.id===id?{...t,...change}:t))
  function stop(notify=false){
    cancelAudio.current?.()
    const pending=run.current
    if(pending){
      run.current=null;pending.controller.abort()
      update(pending.id,{status:'stopped',text:'Stopped.'})
    }
    setBusy('')
    if(notify)onInterrupt?.()
  }
  useLayoutEffect(()=>{stop();setError('');if(covered)setReportOpen(null)},[scope,cancelToken,covered])
  useLayoutEffect(()=>{
    setExpanded(true);setShowLearning(false);setLocalOnly(false);setRecall(true);setStyles([]);setTurns([]);setReport(null);setReportOpen(null);setDraft('');setReplacement(null)
  },[revision])
  useEffect(()=>{
    if(lastHandoff.current===handoffRequest)return
    lastHandoff.current=handoffRequest
    if(!handoffRequest||covered)return
    stop(true);setShowLearning(false)
    setReportOpen({handoff:true,question:'Write a concise handoff for the next engineer based on this reviewed code. Distinguish observed behavior from open questions.',packs:reportPacks(repo,turns,learning.facts,focus),
      history:previousMessages(turns),facts:learning.facts,focus:null,selection:[],includeLinks:false,includeLearning:false,includeHistory:recall&&!previousMessages(turns).some(m=>sensitive(m.text))})
  },[handoffRequest])
  useLayoutEffect(()=>()=>{run.current?.controller.abort();run.current=null},[])
  useEffect(()=>{
    if(!incoming?.token)return
    stop();setReplacement(null);if(incoming.text)setDraft(incoming.text.slice(0,1200));if(!covered)field.current?.focus()
  },[incoming?.token])
  useEffect(()=>{
    if(!voiceTurn?.token||lastVoice.current===voiceTurn.token||!voiceTurn.result)return
    lastVoice.current=voiceTurn.token
    const r=voiceTurn.result,model=r.kind==='Model interpretation',steps=(r.steps||[]).filter(s=>Object.hasOwn(repo.files,s.id))
    setReport(null);remember({id:crypto.randomUUID(),status:'done',model,replyKind:'voice',ask:voiceTurn.text,
      text:r.text||steps[0]?.caption||'Voice turn completed.',steps})
  },[voiceTurn?.token])
  useEffect(()=>{
    const el=scroller.current
    if(turns.length&&nearBottom.current&&el)el.scrollTop=el.scrollHeight
  },[turns,busy])
  function edit(text,confirmed=false){
    if(!confirmed&&draft.trim()&&draft!==text){setReplacement(text);return}
    setReplacement(null)
    setDraft(text);setError('')
    field.current?.focus({preventScroll:true})
  }
  function contextFor(q,options={}){
    const f=options.focus||focus,sel=options.selection||selection,packs=prepareExcerpts(repo,f,sel,q)
    return {question:q,packs,history:previousMessages(turns),facts:learnRef.current.facts,includeLearning:false,includeHistory:false,includeLinks:true,
      focus:f?{...f}:null,selection:[...sel],scope,orientation:!!options.orientation,styles:recall?styles:[]}
  }
  async function send(model=false,approval=null,qOverride,opts={}){
    const q=(qOverride||approval?.question||draft)?.trim()
    const source=approval?.focus||opts.focus||focus,chosen=approval?.selection||opts.selection||selection
    if(!q||covered||model&&(!ai||approval.scope!==scope))return
    if(run.current)stop()
    setError('')
    let body
    try{
      body=model?approvedBody(repo,approval):{...pinOf(repo),question:(opts.orientation||approval?.orientation)&&source?source.id+' '+chosen.slice(0,1).join(' '):q,...(source?{id:source.id,line:source.line||1}:{}),
        ...((opts.edge||edge)?.source===source?.id&&(opts.edge||edge)?.target?{targetId:(opts.edge||edge).target}:{}),targets:chosen.filter(id=>id!==source?.id).slice(0,12)}
    }catch(e){setError(e.message);return}
    const id=crypto.randomUUID(),controller=new AbortController()
    cancelAudio.current?.()
    const memoryEpoch=epoch.current
    // Starting a turn removes the introductory button (or disables Send).
    // Keep keyboard users in the composer, without opening a touch keyboard
    // when someone taps the walkthrough to watch the board.
    const trigger=document.activeElement
    if(trigger?.matches('button:focus-visible')&&trigger.closest('.ntv-foot'))field.current?.focus({preventScroll:true})
    run.current={id,controller,model};nearBottom.current=true;setReplacement(null);if(draft.trim()===q)setDraft('');setBusy(model?'model':'index')
    remember({id,ask:q,status:'pending',model,text:'',steps:[]})
    try{
      let wire,fallback=false
      try{wire=await post(model?'ask':'investigate',body,controller.signal)}
      catch(error){
        if(!model||controller.signal.aborted||!['MODEL_OUTPUT_LIMIT','MODEL_TIMEOUT'].includes(error.code))throw error
        fallback=true;model=false;setBusy('index')
        wire=await post('investigate',{...pinOf(repo),question:q,...(source?{id:source.id,line:source.line||1}:{}),
          targets:chosen.filter(file=>file!==source?.id).slice(0,12)},controller.signal)
      }
      if(run.current?.id!==id||controller.signal.aborted)return
      let next=readReply(repo,wire,model,approval?.packs)
      if(!model&&(opts.orientation||approval?.orientation)&&source&&Object.hasOwn(repo.files,source.id)){
        const linked=chosen.find(id=>id!==source.id&&repo.edges.some(e=>(e.source===source.id&&e.target===id)||(e.target===source.id&&e.source===id)))
        const outward=repo.edges.find(e=>e.source===source.id&&e.target===linked)
        const refs=[{id:source.id,line:source.line||1,label:'static',caption:'Suggested first source to read.'}]
        if(linked&&Object.hasOwn(repo.files,linked))refs.push({id:linked,line:1,label:'static',caption:'Connected file in the source index.'})
        next={...next,plan:starterPlan(repo,source,linked),text:'Start in '+source.id+(linked?'. '+(outward?.kind==='import'?'It imports '+linked:'The index connects it to '+linked)+'. Read those two files together.':'. Open the cited line to inspect the code before exploring outward.'),steps:refs}
      }
      if(fallback)next.text='AI stopped early. Showing indexed evidence without another model call. '+next.text
      if(model&&wire.proposal&&next.steps.some(s=>s.id===wire.proposal.id))next.proposal=wire.proposal
      if(model&&wire.draftRejected)next.text+=' The edit could not be verified. No draft was applied.'
      if(model&&recall&&wire.preference&&q.includes(wire.preference)&&!sensitive(wire.preference)){
        setStyles(old=>[wire.preference,...old.filter(x=>x!==wire.preference)].slice(0,5))
        next.preference=wire.preference
      }
      const result={...next,question:q,anchor:source?{id:source.id,line:source.line||1}:{}}
      update(id,{...next,status:'done'});setReport(null)
      if(model)afterTurn(wire,checkedFacts(repo,wire,approval.packs,next.steps),memoryEpoch)
      if(next.steps.length)onResult?.(result)
      onPlan?.(next.plan,next.plan&&model?next.steps:undefined)
      if(model&&!next.plan&&speak.current)cancelAudio.current=speak.current(wire.text,()=>{},msg=>setError(msg||'Narration unavailable.'))
    }catch(e){
      if(run.current?.id!==id||controller.signal.aborted)return
      update(id,{status:'error',text:(e.message||'The turn failed.')+(model?' No automatic retry.':'')})
    }finally{
      if(run.current?.id===id){run.current=null;setBusy('')}
    }
  }
  function ask(){
    const q=draft.trim(),refs=mentionedFiles(q,repo.files)
    if(!refs.length)return stage(q)
    const files=[...new Set([...refs,...selection])]
    stage(q,{focus:focus||{id:refs[0],line:1},selection:files})
  }
  function stage(q,opts={}){
    if(!q||covered)return
    if(!ai)return send(false,null,q,opts)
    if(run.current)stop()
    try{const next=contextFor(q,opts)
      return send(true,{...next,includeHistory:recall&&!next.history.some(m=>sensitive(m.text))})}
    catch(e){setError(e.message)}
  }
  const subject=selected.length>1?'these files':file?brief(file):anchor?brief(anchor.id):'this project'
  const dependency='Which files '+(selected.length>1?'do ':'does ')+subject+' depend on? Show me the path in the source.'
  const impact='What could be affected if I change '+subject+'?'
  const commands=[
    {icon:'start',title:'start',hint:'Where to begin',text:startQuestion},
    {icon:'flow',title:'trace',hint:'Trace a dependency',text:dependency},
    {icon:'impact',title:'impact',hint:'Explore change impact',text:impact}
  ]
  const chosenQuestion=selected.length>1?'How do these files work together? Show me their connections in the code.':'What does '+subject+' do here? Show me the relevant code.'
  const routes=[
    ...(selected.length?[{icon:'source',label:selected.length>1?'Explain these files':'Explain this file',short:selected.length>1?'Explain files':'Explain file',primary:true,action:()=>stage(chosenQuestion)}]:
      anchor?[{icon:'start',label:'Show me where to start',short:'Start here',primary:true,action:()=>stage(startQuestion,{focus:anchor,selection:anchor.neighbors,orientation:true})}]:[]),
    {icon:'flow',label:'Trace a dependency',short:'Trace a link',action:()=>edit(dependency)},
    {icon:'impact',label:'Explore change impact',short:'Impact',action:()=>edit(impact)}
  ]
  const controls=<button type="button" className="chat-toggle" aria-expanded={expanded}
    onClick={()=>setExpanded(v=>!v)} aria-label={expanded?'Collapse chat':'Expand chat'} title={expanded?'Collapse chat':'Expand chat'}>
    <Glyph name="chat"/><span>Chat</span><ChevronDown aria-hidden="true"/>
  </button>
  return <section className="ntv" aria-label="Canvas conversation" data-expanded={expanded||undefined} data-replies={!!turns.length||undefined}>
    <h2 className="ntv-sr">Chat</h2>
    {showLearning&&<section ref={memoryRoot} className="ntv-learn-panel" aria-label="Repository memory"><header><h3>Repository memory</h3>
      <button type="button" aria-label="Close memory" onClick={()=>{setShowLearning(false);toolsToggle.current?.focus()}}><X/></button></header>
      {supports(repo,'text')&&<>
        <label><input type="checkbox" checked={localOnly} onChange={e=>{stop(true);setLocalOnly(e.target.checked)}}/> Use source index only</label>
        <label><input type="checkbox" checked={recall} onChange={e=>{setRecall(e.target.checked);setStyles([])}}/> Remember two recent turns and coding preferences</label>
        <small>Sending a message uses up to six relevant source excerpts and their links in US Bedrock.</small>
      </>}
      {!!styles.length&&<><strong>Coding style · this session</strong>{styles.map(p=><p key={p}>{p} <button onClick={()=>setStyles(list=>list.filter(x=>x!==p))}>Forget</button></p>)}</>}
      <p>{availability==='loading'?'Checking account memory.':availability==='unavailable'?'Account memory could not be verified. No local copy was saved.':!learning.enabled?'Memory is off for this revision.':availability==='browser'?'Cited observations stay in this browser for this revision.':availability==='account'?'Cited observations are saved privately to your account for this repository revision.':'Cited observations stay in this session only.'} </p>
      {learning.facts.length?<ul>{learning.facts.map((f,i)=><li key={i}>{f.text}<button type="button" onClick={()=>openCitation(f.id,f.line)}>{f.id}:{f.line}</button></li>)}</ul>:<p>No observations saved.</p>}
      <small>Source links are checked. The interpretation is the model's.</small>
      <div>{availability==='unavailable'&&<button type="button" onClick={retry}>Check account memory</button>}{!!learning.facts.length&&<button type="button" onClick={()=>changeMemory({enabled:learning.enabled,facts:[]})}>Clear memory</button>}
      <button type="button" disabled={availability==='loading'||availability==='unavailable'} onClick={()=>changeMemory({enabled:!learning.enabled,facts:[]})}>{learning.enabled?'Turn off and clear':'Enable memory'}</button></div></section>}
    <div className="ntv-stream" hidden={!expanded||!turns.length} ref={scroller} onScroll={e=>{const el=e.currentTarget;nearBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>
      {turns.map((t,idx)=><article key={t.id} className="ntv-turn" aria-label={'Turn '+(idx+1)}>
        <div className="ntv-question"><p title={t.ask===startQuestion?t.ask:undefined}>{t.ask===startQuestion?'Show me where to start':t.ask}</p><button type="button" title="Revise this message" aria-label={'Revise message '+(idx+1)} onClick={()=>edit(t.ask)}><CornerUpLeft aria-hidden="true"/></button></div>
        <div className="ntv-response"><span className="ntv-author"><TraceMark/>{t.model?'Traceboard AI':'Source index'}<StatusMark status={t.status}/></span>
          <p aria-busy={t.status==='pending'} role={t.status==='error'?'alert':undefined}>{t.status==='pending'?(t.model?'Waiting for the model.':'Looking through indexed source.'):t.text}</p>
          {t.status==='done'&&<><div className="ntv-citations"><SourceStack repo={repo} steps={t.steps} open={openCitation}/></div>
          {t.preference&&styles.includes(t.preference)&&<small>Remembered for this session · {t.preference}</small>}
          {t.proposal&&<details><summary>Proposed diff · unapplied</summary><pre>{t.proposal.diff}</pre></details>}
          {t.replyKind==='suggestChange'&&t.steps[0]&&onReviewDiff&&<button type="button" className="ntv-action" onClick={()=>{setExpanded(false);onReviewDiff(t.proposal?.id||t.steps[0].id,t.ask,t.proposal)}}>Review suggested change</button>}
          </>}
          {t.status==='error'&&<button type="button" className="ntv-action" onClick={()=>edit(t.ask)}>Edit and retry</button>}</div>
      </article>)}
    </div>
    <div className="ntv-foot">
      {!turns.length&&expanded&&!sourceOpen&&<AgentRelay route={routes.find(r=>r.primary)}/>}
      {error&&<p role="alert" className="ntv-error">{error}</p>}
      {replacement&&<div className="ntv-replace" role="group" aria-label="Replace your unsent message?" onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setReplacement(null);field.current?.focus()}
      }}><span>Replace your unsent message?</span><button type="button" ref={keepDraft} onClick={()=>{setReplacement(null);field.current?.focus()}}>Keep draft</button>
        <button type="button" onClick={()=>edit(replacement,true)}>Replace draft</button></div>}
      {selected.length>0&&<div className="ntv-selection">
        <Glyph name="source"/><span title={selected.join(', ')}>{sourceOpen?(repo.files[file]?'Line '+focus.line+' selected':'File selected'):file?file+':'+focus.line:brief(selected[0])}</span>
        {selected.length>1&&<strong>+{selected.length-1}</strong>}
        <button type="button" onClick={onClearSelection} aria-label="Clear selection">Clear</button>
      </div>}
      <PromptBar {...{repo,field,commands,draft,controls,toolsToggle,modeHint}} suggestions={routes.filter(r=>!r.primary)}
        settings={!judge?closeTools=><>
          <button type="button" onClick={()=>{closeTools();setShowLearning(true)}}><Glyph name="memory"/>Memory</button>
          {ai&&<VoicePicker voices={repo.capabilities?.voices} value={voice} choose={selectVoice}/>}
        </>:null} setDraft={value=>{setDraft(value);setReplacement(null);setError('')}} submit={ask}
        cancel={()=>busy?stop(true):onClearSelection()} placeholder={selected.length?'Ask about '+(selected.length>1?'these files':sourceOpen?'this code':brief(selected[0]))+'…':turns.length?'Ask a follow-up…':'Ask about the repo…'}>
        <div className="ntv-row"><div>
          {!judge&&voice&&<button type="button" aria-label="Turn off narration" title={'Turn off '+(voice==='device'?'device':voice)+' narration'} onClick={()=>selectVoice('')}><Volume2 size={16}/></button>}
          {!judge&&onVoice&&!localOnly&&supports(repo,'voice')&&<button disabled={covered} aria-label="Start voice" title="Start voice with the current source context" type="button" onClick={onVoice}><Mic size={16}/></button>}
          {busy&&<button className="ntv-stop" aria-label="Stop" title="Stop response" type="button" onClick={()=>stop(true)}><Square size={12}/>Stop</button>}
        </div>
          <button className="ntv-submit" aria-label="Send message" title={ai?'Send with relevant source excerpts':'Look up in source index'} disabled={!draft.trim()||!!covered} type="submit"><FoldSend status={turns.at(-1)?.status||'idle'}/></button></div>
      </PromptBar>
      {repo.judgeLimit?<p id={modeHint} className="ntv-notice" role="status">{repo.judgeLimit} You can still ask the source index, inspect citations and draw.</p>:
        <div id={modeHint} className="ntv-hint">{ai?'Bedrock uses relevant code excerpts.':'Source index only. No AI requests.'}</div>}
      <span className="ntv-sr" role="status">{busy?'Working':turns.length?'Turn '+turns.length+': '+turns.at(-1).status:''}</span>
    </div>
    {reportOpen&&<GeneratedHandoff {...{repo,post,report}} initial={reportOpen} onReport={setReport} onSource={onOpenSource} onClose={()=>setReportOpen(null)}/>}
  </section>
}
