import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUp,ArrowUpRight,CornerUpLeft,Focus,Mic,Square,X,Volume2,VolumeX,Check,ChevronDown} from 'lucide-react'
import {sensitive} from './investigation.js'
import {reviewedLinks} from './agentContext.js'
import {reviewedModel,supports} from './workspace.js'
import {approvedBody,boardKeys,pinOf,prepareExcerpts,previousMessages,readReply} from './nativeTurnData.js'
import GeneratedHandoff from './GeneratedHandoff.jsx'
import {approvalSignature,reportPacks} from './nativeTurnData.js'
import {useRepoLearning} from './useRepoLearning.js'
import {checkedFacts,compatibleFacts,entryAnchor} from './repoLearning.js'
import {cloudSpeaker,narrate} from './lesson.js'
import './native-turns.css'

const brief=(id)=>id?.split('/').at(-1)
const emptySelection=[]
function Cites({steps,open}){
  const seen=new Set()
  const unique=steps.filter(s=>{const k=s.id+'\0'+s.line;if(seen.has(k))return false;seen.add(k);return true})
  const ref=s=><button key={s.id+':'+s.line} type="button" className="ntv-cite" title={s.caption} aria-label={'Open source '+s.id+':'+s.line}
    onClick={()=>open(s.id,s.line)}><span>{s.id}:{s.line}</span><ArrowUpRight aria-hidden="true"/></button>
  return <>{unique.slice(0,2).map(ref)}{unique.length>2&&<details><summary>{unique.length-2} more sources</summary>{unique.slice(2).map(ref)}</details>}</>
}
function VoicePicker({voices,value,choose}){
  const [expanded,setExpanded]=useState(false)
  const root=useRef(null),trigger=useRef(null)
  useEffect(()=>{
    if(!expanded)return
    function close(e){if(!root.current?.contains(e.target))setExpanded(false)}
    document.addEventListener('pointerdown',close)
    return ()=>document.removeEventListener('pointerdown',close)
  },[expanded])
  const options=[['','Off','Silent'],['device','Device','On device'],...Object.entries(voices||{}).map(([id,accent])=>[id,id,accent])]
  return <div className="voice-picker" ref={root} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setExpanded(false)}}
    onKeyDown={e=>{if(e.key==='Escape'&&expanded){e.stopPropagation();setExpanded(false);trigger.current.focus()}}}>
    <button ref={trigger} type="button" aria-label="Narrate replies" aria-expanded={expanded} className="voice-trigger" onClick={()=>setExpanded(v=>!v)}>
      {value?<Volume2 size={16}/>:<VolumeX size={16}/>}{value==='device'?'Device':value||'Narrate'}<ChevronDown size={12}/>
    </button>
    {expanded&&<div className="voice-list" role="group" aria-label="Narration voice">
      <strong>Read replies aloud</strong>
      <div>{options.map(([id,label,accent])=><button type="button" key={id} aria-pressed={id===value}
        onClick={()=>{choose(id);setExpanded(false);trigger.current.focus()}}>
        <span>{label}<small>{accent}</small></span>{id===value&&<Check size={14}/>}</button>)}</div>
      {voices&&<small>Named voices use Amazon Polly. Charges may apply.</small>}
    </div>}
  </div>
}

export default function NativeTurns({repo,post,focus,selection=emptySelection,edge,canvas,covered,cancelToken,incoming,voiceTurn,
  setGuideSpeaker,onOpenSource,onPlan,onResult,onReviewDiff,onVoice,onInterrupt,onClearSelection,handoffRequest=0}){
  const [draft,setDraft]=useState(''),[turns,setTurns]=useState([]),[review,setReview]=useState(null)
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[showContext,contextMenu]=useState(false)
  const field=useRef(null),scroller=useRef(null),run=useRef(null),nearBottom=useRef(true),lastVoice=useRef(null)
  const [showLearning,setShowLearning]=useState(false),[reportOpen,setReportOpen]=useState(null),[report,setReport]=useState(null)
  const {learning,ref:learnRef,epoch,availability,change,afterTurn,retry}=useRepoLearning(repo,post)
  const [session,setSession]=useState(false),[styles,setStyles]=useState([])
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
  const grant=useRef(null),lastHandoff=useRef(handoffRequest)
  function changeMemory(next){grant.current=null;setStyles([]);stop();setReport(null);change(next)}
  const ai=supports(repo,'text')
  const revision=JSON.stringify([repo.snapshotId,repo.digest,repo.revision,repo.commit])
  const scope=JSON.stringify([revision,focus?.id,focus?.line,selection,edge?.target,canvas?.marks?.length||0,canvas?.pins?.length||0])
  const file=focus?.id
  const anchor=React.useMemo(()=>entryAnchor(repo),[repo])
  const startQuestion='I just joined this repository. Where should I start? Show me one useful path through the code on the board and explain why it matters.'
  const selected=[...new Set([file,...selection].filter(Boolean))]
  const remember=(t)=>setTurns(list=>[...list,t].slice(-16))
  const update=(id,change)=>setTurns(list=>list.map(t=>t.id===id?{...t,...change}:t))
  function stop(notify=false){
    cancelAudio.current?.()
    const pending=run.current
    if(pending){
      run.current=null;pending.controller.abort()
      update(pending.id,{status:'stopped',text:pending.model?'Stopped waiting. A sent request may still incur a charge.':'Stopped.'})
    }
    setBusy('');setReview(null)
    if(notify)onInterrupt?.()
  }
  useLayoutEffect(()=>{grant.current=null},[revision,focus?.id,focus?.line,JSON.stringify(selection)])
  useLayoutEffect(()=>{stop();setError('');if(covered)setReportOpen(null)},[scope,cancelToken,covered])
  useLayoutEffect(()=>{
    grant.current=null;setSession(false);setStyles([]);setTurns([]);setReport(null);setReportOpen(null);setDraft('')
  },[revision])
  useEffect(()=>{
    if(lastHandoff.current===handoffRequest)return
    lastHandoff.current=handoffRequest
    if(!handoffRequest||covered)return
    stop(true);setShowLearning(false)
    setReportOpen({handoff:true,question:'Write a concise handoff for the next engineer based on this reviewed code. Distinguish observed behavior from open questions.',packs:reportPacks(repo,turns,learning.facts,focus),
      history:previousMessages(turns),facts:learning.facts,focus:null,selection:[],includeLinks:false,includeLearning:false,includeHistory:session&&!previousMessages(turns).some(m=>sensitive(m.text))})
  },[handoffRequest])
  useLayoutEffect(()=>()=>{run.current?.controller.abort();run.current=null},[])
  useEffect(()=>{
    if(!incoming?.token)return
    stop();if(incoming.text)setDraft(incoming.text.slice(0,1200));if(!covered)field.current?.focus()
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
    if(nearBottom.current&&el)el.scrollTop=el.scrollHeight
  },[turns,review,busy])
  function edit(text){
    setDraft(text);setReview(null);setError('')
    requestAnimationFrame(()=>field.current?.focus())
  }
  function contextFor(q,options={}){
    const f=options.focus||focus,sel=options.selection||selection,packs=prepareExcerpts(repo,f,sel,q)
    return {question:q,packs,history:previousMessages(turns),facts:learnRef.current.facts,includeLearning:false,includeHistory:false,includeLinks:true,
      focus:f?{...f}:null,selection:[...sel],scope,orientation:!!options.orientation,grant:false}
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
    if(model&&approval.session)setSession(true)
    if(model&&approval.grant)grant.current=approvalSignature(repo,approval)
    const memoryEpoch=epoch.current
    run.current={id,controller,model};nearBottom.current=true;setReview(null);if(draft.trim()===q)setDraft('');setBusy(model?'model':'index')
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
        const linked=chosen.find(id=>repo.edges.some(e=>(e.source===source.id&&e.target===id)||(e.target===source.id&&e.source===id)))
        const outward=repo.edges.find(e=>e.source===source.id&&e.target===linked)
        const refs=[{id:source.id,line:source.line||1,label:'static',caption:'Suggested first source to read.'}]
        if(linked&&Object.hasOwn(repo.files,linked))refs.push({id:linked,line:1,label:'static',caption:'Connected file in the source index.'})
        next={...next,text:'Start in '+source.id+(linked?'. '+(outward?.kind==='import'?'It imports '+linked:'The index connects it to '+linked)+'. Read those two files together.':'. Open the cited line to inspect the code before exploring outward.'),steps:refs}
      }
      if(fallback)next.text='AI stopped early. Showing indexed evidence without another model call. '+next.text
      if(model&&wire.proposal&&next.steps.some(s=>s.id===wire.proposal.id))next.proposal=wire.proposal
      if(model&&wire.draftRejected)next.text+=' The edit could not be verified. No draft was applied.'
      if(model&&approval.session&&wire.preference&&q.includes(wire.preference)&&!sensitive(wire.preference)){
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
  function ask(){stage(draft.trim())}
  function stage(q,opts={}){
    if(!q||covered)return
    if(!ai)return send(false,null,q,opts)
    if(run.current)stop()
    try{const next=contextFor(q,opts)
      if(session)return send(true,{...next,session:true,styles,includeHistory:!next.history.some(m=>sensitive(m.text))})
      if(!next.orientation&&grant.current&&approvalSignature(repo,next)===grant.current)return send(true,next)
      setReview(next);setError('');nearBottom.current=true}
    catch(e){setError(e.message)}
  }
  const adjust=fn=>setReview(r=>r&&fn(r))
  const eligibleFacts=review?compatibleFacts(review.facts,review.packs):[]
  const selectionKeys=review&&boardKeys(review.packs,review.focus,review.selection)
  const links=review?reviewedLinks(repo,review.packs):[]
  return <section className="ntv" aria-label="Canvas conversation">
    <div className="ntv-head"><h2>Guide</h2><button type="button" className="ntv-learn-toggle" aria-expanded={showLearning} onClick={()=>setShowLearning(v=>!v)}>Memory{learning.facts.length?' / '+learning.facts.length:''}</button><span className="ntv-mode" title={ai?'Model requests require your approval.':'Model is off. Responses come from the source index.'}><i data-model={ai}/>{ai?'Model available':'Source index'}</span></div>
    {showLearning&&<section className="ntv-learn-panel" aria-label="Repository memory"><h3>Learned here</h3>
      {!!styles.length&&<><strong>Coding style · this session</strong>{styles.map(p=><p key={p}>{p} <button onClick={()=>setStyles(list=>list.filter(x=>x!==p))}>Forget</button></p>)}</>}
      <p>{availability==='loading'?'Checking account memory.':availability==='unavailable'?'Account memory could not be verified. No local copy was saved.':!learning.enabled?'Memory is off for this revision.':availability==='browser'?'Cited observations stay in this browser for this revision.':availability==='account'?'Cited observations are saved privately to your account for this repository revision.':'Cited observations stay in this session only.'} Nothing is sent to the model again unless you choose it.</p>
      {learning.facts.length?<ul>{learning.facts.map((f,i)=><li key={i}>{f.text}<button type="button" onClick={()=>onOpenSource(f.id,f.line)}>{f.id}:{f.line}</button></li>)}</ul>:<p>No observations saved.</p>}
      <small>Source links are checked. The interpretation is the model's.</small>
      <div>{availability==='unavailable'&&<button type="button" onClick={retry}>Check account memory</button>}{!!learning.facts.length&&<button type="button" onClick={()=>changeMemory({enabled:learning.enabled,facts:[]})}>Clear memory</button>}
      <button type="button" disabled={availability==='loading'||availability==='unavailable'} onClick={()=>changeMemory({enabled:!learning.enabled,facts:[]})}>{learning.enabled?'Turn off and clear':'Enable memory'}</button></div></section>}
    <div className="ntv-stream" ref={scroller} onScroll={e=>{const el=e.currentTarget;nearBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>
      {!turns.length&&!review&&<div className="ntv-empty">
        <h3>New to this codebase?</h3><p>Follow one real connection before taking on the whole map.</p>
        {anchor&&<button type="button" className="ntv-start" onClick={()=>stage(startQuestion,{focus:anchor,selection:anchor.neighbors,orientation:true})}>Show me where to start <ArrowUpRight size={16}/></button>}
        {anchor&&<small className="ntv-entry">First source to inspect: <code>{anchor.id}</code></small>}
        {!ai&&<small>AI is off. You can still follow indexed source links.</small>}</div>}
      {turns.map((t,idx)=><article key={t.id} className="ntv-turn" aria-label={'Turn '+(idx+1)}>
        <div className="ntv-question"><p>{t.ask}</p><button type="button" title="Revise this message" aria-label={'Revise message '+(idx+1)} onClick={()=>edit(t.ask)}><CornerUpLeft aria-hidden="true"/></button></div>
        <div className="ntv-response"><span className="ntv-author">{t.model?'Traceboard AI':'Source index'}</span>
          <p role={t.status==='error'?'alert':undefined}>{t.status==='pending'?(t.model?'Waiting for the model.':'Looking through indexed source.'):t.text}</p>
          {t.status==='done'&&<><div className="ntv-citations"><Cites steps={t.steps} open={onOpenSource}/></div>
          {t.preference&&styles.includes(t.preference)&&<small>Remembered for this session · {t.preference}</small>}
          {t.proposal&&<details><summary>Proposed diff · unapplied</summary><pre>{t.proposal.diff}</pre></details>}
          {t.replyKind==='suggestChange'&&t.steps[0]&&onReviewDiff&&<button type="button" className="ntv-action" onClick={()=>onReviewDiff(t.proposal?.id||t.steps[0].id,t.ask,t.proposal)}>Review suggested change</button>}
          </>}
          {t.status==='error'&&<button type="button" className="ntv-action" onClick={()=>edit(t.ask)}>Edit and retry</button>}</div>
      </article>)}
    </div>
    <div className="ntv-foot">
      {review&&<section className="ntv-review" aria-label="Review model request">
        <div className="ntv-review-title"><strong>Ask AI</strong><button aria-label="Cancel review" onClick={()=>setReview(null)}><X size={15}/></button></div>
        <p>Send your question and {review.packs.length} excerpts to {reviewedModel(repo,'text')}? Charges may apply.</p>
        <details className="ntv-permissions"><summary>Review sources and permissions</summary>
        <details><summary>Question & source ({review.packs.length})</summary><p>{review.question}</p>
        {review.packs.map(p=><div key={p.key}><b>{p.key} / {p.id}:{p.line}</b><pre>{p.text}</pre>
          <button type="button" onClick={()=>adjust(r=>({...r,packs:r.packs.filter(x=>x.key!==p.key)}))}>Exclude {p.key}</button></div>)}</details>
        {(selectionKeys.focus||selectionKeys.selected.length>0)&&<small>Board context: {[selectionKeys.focus&&'focus '+selectionKeys.focus,selectionKeys.selected.length>0&&'selection '+selectionKeys.selected.join(', ')].filter(Boolean).join('; ')}. No raw drawing.</small>}
        {links.length>0&&<><label className="ntv-history"><input type="checkbox" checked={review.includeLinks} onChange={e=>adjust(r=>({...r,includeLinks:e.target.checked}))}/>Include {links.length} indexed link{links.length===1?'':'s'}</label><details><summary>Inspect links</summary>{links.map(l=><p key={l.from+':'+l.to}>{l.from}:{l.line} to {l.to} ({l.kind})</p>)}</details></>}
        {review.history.length>0&&<><label className="ntv-history"><input type="checkbox" disabled={review.history.some(h=>sensitive(h.text))}
          checked={review.includeHistory} onChange={e=>adjust(r=>({...r,includeHistory:e.target.checked}))}/>Include recent conversation ({review.history.length} messages)</label>
        <details><summary>Inspect recent messages</summary>{review.history.map((m,i)=><p key={i}><b>{m.role}:</b> {m.text}</p>)}</details></>}
        {eligibleFacts.length>0&&<details><summary>Repository memory (optional)</summary>{eligibleFacts.map((f,i)=><p key={i}>{f.text} / {f.id}:{f.line}</p>)}<label className="ntv-history"><input type="checkbox" checked={review.includeLearning} onChange={e=>adjust(r=>({...r,includeLearning:e.target.checked}))}/>Include these observations</label></details>}
        <details><summary>Follow-up permission</summary><label className="ntv-history"><input type="checkbox" checked={review.grant} onChange={e=>adjust(r=>({...r,grant:e.target.checked,session:false}))}/>Send follow-ups on these exact excerpts without another review this session</label><small>Each message you send can cost money. New evidence still needs review. No history or memory is included automatically.</small></details>
        </details>
        <label className="ntv-history"><input type="checkbox" checked={!!review.session} onChange={e=>adjust(r=>({...r,session:e.target.checked,grant:false}))}/>Enable AI across this revision for this session</label>
        {review.session&&<small>Future messages may cost money and send up to six fresh excerpts, links, selected files, two recent turns and up to five coding preferences quoted from your requests. Forget preferences in Memory or revoke below.</small>}
        <button type="button" className="ntv-send-review" onClick={()=>send(true,review)}>Send to model</button>
        <button type="button" onClick={()=>send(false,review)}>Use source index instead</button>
      </section>}
      {error&&<p role="alert" className="ntv-error">{error}</p>}
      {session&&<div className="ntv-session-consent"><small>AI enabled · paid follow-ups</small><button onClick={()=>{stop(true);setSession(false);grant.current=null;setStyles([])}}>Revoke</button></div>}
      {!session&&!review&&grant.current&&<div className="ntv-session-consent"><small>Follow-ups on approved sources are enabled.</small><button type="button" onClick={()=>{grant.current=null;setError('Follow-up permission removed.')}}>Revoke</button></div>}
      {selected.length>0&&<div className="ntv-context">
        <button type="button" aria-expanded={showContext} onClick={()=>contextMenu(v=>!v)} title={selected.join(', ')}><Focus size={13}/>
          {selected.length===1?brief(selected[0]):selected.length+' files'}</button>
        <button type="button" onClick={()=>{contextMenu(false);onClearSelection()}} aria-label="Clear selection" title="Clear selection"><X size={14}/></button>
        {showContext&&<div>{selected.map(id=><code key={id}>{id}</code>)}</div>}
      </div>}
      <form className="ntv-compose" onSubmit={e=>{e.preventDefault();ask()}}>
        <textarea ref={field} aria-label="Message Traceboard" rows={2} maxLength={1200} placeholder={selected.length?'Ask about '+(selected.length===1?brief(selected[0]):'these files')+'…':turns.length?'Follow up, or change direction.':'Ask about this repo.'} value={draft} onChange={e=>{setDraft(e.target.value);setReview(null);setError('')}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask()}if(e.key==='Escape'&&(busy||review)){e.preventDefault();stop(true)}}}/>
        <div className="ntv-row"><div>{ai&&<VoicePicker voices={repo.capabilities?.voices} value={voice} choose={selectVoice}/>}{onVoice&&supports(repo,'voice')&&<button aria-label="Open voice controls" type="button" onClick={onVoice}><Mic size={16}/></button>}
          {busy&&<button className="ntv-stop" type="button" onClick={()=>stop(true)}><Square size={12}/>Stop</button>}
          {!busy&&ai&&draft.trim()&&!review&&<button type="button" onClick={()=>send(false)}>Use source index</button>}</div>
          <button className="ntv-submit" aria-label="Send message" title={ai?'Review message for AI':'Look up in source index'} disabled={!draft.trim()||!!covered||!!review} type="submit"><ArrowUp size={18}/></button></div>
      </form>
      <span className="ntv-sr" role="status">{busy?'Working':turns.length?'Turn '+turns.length+': '+turns.at(-1).status:''}</span>
    </div>
    {reportOpen&&<GeneratedHandoff {...{repo,post,report}} initial={reportOpen} onReport={setReport} onSource={onOpenSource} onClose={()=>setReportOpen(null)}/>}
  </section>
}
