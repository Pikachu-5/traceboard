import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUp,ArrowUpRight,CornerUpLeft,Focus,Mic,Square,X} from 'lucide-react'
import {sensitive} from './investigation.js'
import {matchingDecisions,reviewedLinks} from './agentContext.js'
import {reviewedModel,supports} from './workspace.js'
import {approvedBody,boardKeys,pinOf,prepareExcerpts,previousMessages,readReply} from './nativeTurnData.js'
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
export default function NativeTurns({repo,post,focus,selection=emptySelection,edge,canvas,covered,cancelToken,incoming,voiceTurn,
  onOpenSource,onPlan,onResult,onReviewDiff,onVoice,onInterrupt,onClearSelection,memory}){
  const [draft,setDraft]=useState(''),[turns,setTurns]=useState([]),[review,setReview]=useState(null)
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[showContext,contextMenu]=useState(false)
  const field=useRef(null),scroller=useRef(null),run=useRef(null),nearBottom=useRef(true),lastVoice=useRef(null)
  const ai=supports(repo,'text')
  const revision=JSON.stringify([repo.snapshotId,repo.digest,repo.revision,repo.commit])
  const scope=JSON.stringify([revision,focus?.id,focus?.line,selection,edge?.target,canvas?.marks?.length||0,canvas?.pins?.length||0])
  const file=focus?.id
  const selected=[...new Set([file,...selection].filter(Boolean))]
  const ink=canvas?.marks?.length||0
  const remember=(t)=>setTurns(list=>[...list,t].slice(-16))
  const update=(id,change)=>setTurns(list=>list.map(t=>t.id===id?{...t,...change}:t))
  function stop(notify=false){
    const pending=run.current
    if(pending){
      run.current=null;pending.controller.abort()
      update(pending.id,{status:'stopped',text:pending.model?'Stopped waiting. A sent request may still incur a charge.':'Stopped.'})
    }
    setBusy('');setReview(null)
    if(notify)onInterrupt?.()
  }
  useLayoutEffect(()=>{stop();setError('')},[scope,cancelToken,covered])
  useLayoutEffect(()=>()=>{run.current?.controller.abort();run.current=null},[])
  useEffect(()=>{
    if(!incoming?.token)return
    stop();if(incoming.text)setDraft(incoming.text.slice(0,1200));if(!covered)field.current?.focus()
  },[incoming?.token])
  useEffect(()=>{
    if(!voiceTurn?.token||lastVoice.current===voiceTurn.token||!voiceTurn.result)return
    lastVoice.current=voiceTurn.token
    const r=voiceTurn.result,model=r.kind==='Model interpretation',steps=(r.steps||[]).filter(s=>Object.hasOwn(repo.files,s.id))
    remember({id:crypto.randomUUID(),status:'done',model,replyKind:'voice',ask:voiceTurn.text,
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
  function contextFor(q){
    return {question:q,packs:prepareExcerpts(repo,focus,selection,q),history:previousMessages(turns),includeHistory:false,includeLinks:true,
      focus:focus?{...focus}:null,selection:[...selection],scope}
  }
  async function send(model=false,approval=null){
    const q=(model?approval?.question:draft)?.trim()
    if(!q||covered||model&&(!ai||approval.scope!==scope))return
    if(run.current)stop()
    setError('')
    let body
    try{
      body=model?approvedBody(repo,approval):{...pinOf(repo),question:q,...(file?{id:file,line:focus.line||1}:{}),
        ...(edge?.source===file&&edge?.target?{targetId:edge.target}:{}),targets:selection.filter(id=>id!==file).slice(0,12)}
    }catch(e){setError(e.message);return}
    const id=crypto.randomUUID(),controller=new AbortController()
    run.current={id,controller,model};nearBottom.current=true;setReview(null);setDraft('');setBusy(model?'model':'index')
    remember({id,ask:q,status:'pending',model,text:'',steps:[]})
    try{
      const wire=await post(model?'ask':'investigate',body,controller.signal)
      if(run.current?.id!==id||controller.signal.aborted)return
      const next=readReply(repo,wire,model,approval?.packs)
      const result={...next,question:q,anchor:file?{id:file,line:focus.line||1}:{}}
      update(id,{...next,status:'done'})
      if(next.steps.length)onResult?.(result)
      onPlan?.(next.plan,next.plan&&model?next.steps:undefined)
    }catch(e){
      if(run.current?.id!==id||controller.signal.aborted)return
      update(id,{status:'error',text:(e.message||'The turn failed.')+(model?' No automatic retry.':'')})
    }finally{
      if(run.current?.id===id){run.current=null;setBusy('')}
    }
  }
  function ask(){
    const q=draft.trim()
    if(!q||covered)return
    if(!ai)return send()
    if(run.current)stop()
    try{const next=contextFor(q);setReview(next);setError('');nearBottom.current=true}
    catch(e){setError(e.message)}
  }
  const adjust=fn=>setReview(r=>r&&fn(r))
  const selectionKeys=review&&boardKeys(review.packs,review.focus,review.selection)
  const links=review?reviewedLinks(repo,review.packs):[]
  const remembered=memory&&!covered?matchingDecisions(repo,memory,draft||turns.at(-1)?.ask||'',file):[]
  return <section className="ntv" aria-label="Canvas conversation">
    <div className="ntv-head"><h2>Conversation</h2><span className="ntv-mode" title={ai?'Model requests require your approval.':'Model is off. Responses come from the source index.'}><i data-model={ai}/>{ai?'Model available':'Source index'}</span></div>
    <div className="ntv-stream" ref={scroller} onScroll={e=>{const el=e.currentTarget;nearBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>
      {!turns.length&&!review&&<div className="ntv-empty"><span className="ntv-emblem" aria-hidden="true">↳</span>
        <h3>Where should we look?</h3><p>Ask about this repo, or point to something on the canvas.</p>
        {!ai&&<small>AI is off. You can still follow indexed source links.</small>}</div>}
      {turns.map((t,idx)=><article key={t.id} className="ntv-turn" aria-label={'Turn '+(idx+1)}>
        <div className="ntv-question"><p>{t.ask}</p><button type="button" title="Revise this message" aria-label={'Revise message '+(idx+1)} onClick={()=>edit(t.ask)}><CornerUpLeft aria-hidden="true"/></button></div>
        <div className="ntv-response"><span className="ntv-author">{t.model?'Traceboard AI':'Source index'}</span>
          <p role={t.status==='error'?'alert':undefined}>{t.status==='pending'?(t.model?'Waiting for the model…':'Looking through indexed source…'):t.text}</p>
          {t.status==='done'&&<><div className="ntv-citations"><Cites steps={t.steps} open={onOpenSource}/></div>
          {t.replyKind==='suggestChange'&&t.steps[0]&&onReviewDiff&&<button type="button" className="ntv-action" onClick={()=>onReviewDiff(t.steps[0].id,t.ask)}>Review suggested change</button>}
          </>}
          {t.status==='error'&&<button type="button" className="ntv-action" onClick={()=>edit(t.ask)}>Edit and retry</button>}</div>
      </article>)}
      {remembered.length>0&&<details className="ntv-memory"><summary>Related saved decision</summary><strong>{remembered[0].title}</strong>
        <p>{remembered[0].why}</p><div className="ntv-citations"><Cites steps={remembered[0].references} open={onOpenSource}/></div>
        <small>Previously confirmed intent. Not sent to the model.</small></details>}
    </div>
    <div className="ntv-foot">
      {review&&<section className="ntv-review" aria-label="Review model request">
        <div className="ntv-review-title"><strong>Review model request</strong><button aria-label="Cancel review" onClick={()=>setReview(null)}><X size={15}/></button></div>
        <p>One paid request to {reviewedModel(repo,'text')}. Only the question and data below are shared.</p>
        <details><summary>Question & source ({review.packs.length})</summary><p>{review.question}</p>
        {review.packs.map(p=><div key={p.key}><b>{p.key} · {p.id}:{p.line}</b><pre>{p.text}</pre>
          <button type="button" onClick={()=>adjust(r=>({...r,packs:r.packs.filter(x=>x.key!==p.key)}))}>Exclude {p.key}</button></div>)}</details>
        {(selectionKeys.focus||selectionKeys.selected.length>0)&&<small>Board context: {[selectionKeys.focus&&'focus '+selectionKeys.focus,selectionKeys.selected.length>0&&'selection '+selectionKeys.selected.join(', ')].filter(Boolean).join('; ')}. No raw drawing.</small>}
        {links.length>0&&<><label className="ntv-history"><input type="checkbox" checked={review.includeLinks} onChange={e=>adjust(r=>({...r,includeLinks:e.target.checked}))}/>Include {links.length} indexed link{links.length===1?'':'s'}</label><details><summary>Inspect links</summary>{links.map(l=><p key={l.from+':'+l.to}>{l.from}:{l.line} → {l.to} ({l.kind})</p>)}</details></>}
        {review.history.length>0&&<><label className="ntv-history"><input type="checkbox" disabled={review.history.some(h=>sensitive(h.text))}
          checked={review.includeHistory} onChange={e=>adjust(r=>({...r,includeHistory:e.target.checked}))}/>Include recent conversation ({review.history.length} messages)</label>
        <details><summary>Inspect recent messages</summary>{review.history.map((m,i)=><p key={i}><b>{m.role}:</b> {m.text}</p>)}</details></>}
        <button type="button" className="ntv-send-review" onClick={()=>send(true,review)}>Send to model</button>
        <button type="button" onClick={()=>send(false)}>Use source index instead</button>
      </section>}
      {error&&<p role="alert" className="ntv-error">{error}</p>}
      <div className="ntv-context">{selected.length>0||ink>0?<><button aria-expanded={showContext} onClick={()=>contextMenu(v=>!v)} title={selected.join(', ')}><Focus size={13}/>
        {selected.length===1?brief(selected[0]):selected.length?selected.length+' selected':'Canvas'}{ink?' · '+ink+' mark'+(ink===1?'':'s'):''}</button>
        {showContext&&<div>{selected.map(id=><code key={id}>{id}</code>)}{ink>0&&<small>Drawing stays on this board.</small>}{onClearSelection&&selection.length>0&&<button onClick={onClearSelection}>Clear selection</button>}</div>}</>:null}</div>
      <form className="ntv-compose" onSubmit={e=>{e.preventDefault();ask()}}>
        <textarea ref={field} aria-label="Message Traceboard" rows={2} maxLength={1200} placeholder={turns.length?'Follow up, or change direction…':'Ask about this repo…'} value={draft} onChange={e=>{setDraft(e.target.value);setReview(null);setError('')}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask()}if(e.key==='Escape'&&(busy||review)){e.preventDefault();stop(true)}}}/>
        <div className="ntv-row"><div>{onVoice&&supports(repo,'voice')&&<button aria-label="Open voice controls" type="button" onClick={onVoice}><Mic size={16}/></button>}
          {busy&&<button className="ntv-stop" type="button" onClick={()=>stop(true)}><Square size={12}/>Stop</button>}
          {!busy&&ai&&draft.trim()&&!review&&<button type="button" onClick={()=>send(false)}>Use source index</button>}</div>
          <button className="ntv-submit" aria-label="Send message" title={ai?'Review message for AI':'Look up in source index'} disabled={!draft.trim()||!!covered||!!review} type="submit"><ArrowUp size={18}/></button></div>
      </form>
      <span className="ntv-sr" role="status">{busy?'Working':turns.length?'Turn '+turns.length+': '+turns.at(-1).status:''}</span>
    </div>
  </section>
}
