import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {BookPlus,Eye,EyeOff,Route,Square,WandSparkles,X} from 'lucide-react'
import {evidence,sensitive,validateAnswer} from './investigation.js'
import {reviewedLinks,matchingDecisions,disclosure} from './agentContext.js'
import {leaf,reviewedModel,supports} from './workspace.js'
import Voice from './Voice.jsx'

export default function Investigate({
  repo,id,line,post,open,note,request,active,question,setQuestion,selection,edge,
  result,setResult,overlay,setOverlay,plan,refresh,clearSelection,
  onPlan,cancelRequest,pendingVoice,memory,onVoiceTranscript,onVoiceInterrupt
}) {
  const [packs,review]=useState([])
  const [issue,setIssue]=useState(null),[busy,wait]=useState('')
  const [previous,remember]=useState([]),[shareNotes,chooseNotes]=useState([])
  const controller=useRef(),lastVoice=useRef(null)
  const decisions=active?matchingDecisions(repo,memory,question,id):[]
  const links=packs.length?reviewedLinks(repo,packs):[]
  const targets=selection.filter(s=>s!==id)
  const pair=edge&&edge.source===id?edge:null
  function interrupt(event) {
    // React can restore the submit button before the click's default action.
    // Stopping a paid turn must not implicitly start a fresh source trace.
    event?.preventDefault()
    const c=controller.current
    if(!c)return
    c.abort()
    controller.current=null
    wait('');setIssue({message:busy==='model'?'Stopped waiting. Any model request already sent may still incur charges.':'Investigation stopped.'})
  }
  function publish(next) {
    if(result&&result!==next) remember(items=>[result,...items.filter(r=>r!==next&&r!==result)].slice(0,5))
    setResult(next);setOverlay(true)
    onPlan?.(next.plan?{...next.plan}:null)
  }
  async function run(model=false,voiceTurn=null) {
    const query=voiceTurn?.text??question
    if (!active||model&&(!query.trim()||!voiceTurn&&!packs.length))return
    controller.current?.abort()
    onPlan?.(null)
    const c=controller.current=new AbortController()
    wait(model?'model':'static');setIssue(null)
    const anchor=voiceTurn?.anchor?.id?{id:voiceTurn.anchor.id,line:voiceTurn.anchor.line}:id?{id,line}:{}
    const pin={snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null}
    try {
      let next
      if(model) {
        const context=voiceTurn?voiceTurn.context:JSON.stringify(packs)
        const reviewed=voiceTurn?JSON.parse(context):packs
        if(!Array.isArray(reviewed)||!reviewed.length) throw Error('Choose and review excerpts again before asking the model.')
        const notes=voiceTurn?[]:decisions.map(disclosure).filter(n=>shareNotes.includes(JSON.stringify(n)))
        const {answer,capabilities,enabled,hosted,hostingRegion,...report}=await post('ask',{
          ...pin,question:query,context,consent:true,requestId:crypto.randomUUID(),
          linksConsent:!voiceTurn&&links.length>0,
          ...(notes.length?{decisions:notes,memoryConsent:true}:{})
        },c.signal)
        next={...report,steps:validateAnswer(answer,reviewed),kind:'Model interpretation',question:query,anchor}
      } else {
        const {capabilities,enabled,hosted,hostingRegion,...data}=await post('investigate',{
          ...pin,question:query,
          ...anchor,...(pair&&!voiceTurn?{targetId:pair.target}:{}),targets
        },c.signal)
        next={...data,kind:'Static investigation',question:query,anchor}
      }
      if(voiceTurn?.audioReady && !await voiceTurn.audioReady(c.signal))return
      if(!c.signal.aborted&&controller.current===c) {
        if (!next.steps?.length) throw Error('No source anchors found. Select a file or try another question.')
        publish(next)
        const first=next.steps[0]
        if(!id)open(first.id,first.line,'trace')
        review([])
      }
    } catch(e) {
      if(!c.signal.aborted)setIssue(e)
    } finally {
      if(controller.current===c) {controller.current=null;wait('')}
    }
  }
  // Invalidate the old turn before the next voice/request effect starts.
  // Selection can change even when the cursor remains on the same line.
  useLayoutEffect(()=>()=>controller.current?.abort(),[])
  useLayoutEffect(()=>{if(controller.current)interrupt()},[active,cancelRequest,repo.snapshotId,id,line,selection,edge])
  useEffect(()=>{if(request)run()},[request])
  useEffect(()=>{
    if(!active||!pendingVoice?.token||lastVoice.current===pendingVoice.token)return
    lastVoice.current=pendingVoice.token
    run(pendingVoice.model===true,pendingVoice)
  },[pendingVoice?.token])
  useEffect(()=>{review([]);chooseNotes([])},[id,line,question,selection,active])
  function reviewText(){
    if(!question.trim()) {setIssue({message:'Type a question before requesting an explanation.'});return}
    if(sensitive(question)){setIssue({message:'Remove possible credentials from your question before sharing it.'});return}
    const start=id?{id,line}:result?.question===question?result.steps?.[0]:null
    const found=evidence(repo,start?.id,start?.line,question,targets)
    chooseNotes([])
    review(found);setIssue(found.length?null:{message:'No shareable excerpts found. Choose another file or run a static investigation.'})
  }
  return <div className="panel-body trace-panel">
    <h3>Investigate</h3>
    {selection.length>0&&<div className="selection">
      <div className="row"><strong>{pair?'Selected link':selection.length+' in selection'}</strong><button aria-label="Clear selection" onClick={clearSelection}><X/></button></div>
      {selection.map(path=><button key={path} onClick={()=>open(path,1,'trace')}>{path}</button>)}
    </div>}
    <form onSubmit={e=>{e.preventDefault();if(!busy)run()}}>
      <textarea maxLength={1000} rows={3} aria-label="Investigation question" placeholder="How does a request reach this file?" value={question}
        onChange={e=>setQuestion(e.target.value)} disabled={!!busy}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();run()}}}/>
      <div className="row">
        {busy?<button key="cancel" type="button" className="secondary" onClick={interrupt}><Square/>Stop</button>:
          <button key="start" type="submit" className="primary"><Route/>Trace in source</button>}
        {supports(repo,'text')&&<button type="button" disabled={!!busy} onClick={reviewText}><WandSparkles/>Review for AI</button>}
      </div>
    </form>
    <p role="status">{busy?(busy==='model'?'Waiting for Bedrock…':'Following indexed references…'):
      'Source tracing uses the index, not a model. '+(!supports(repo,'text')?'Bedrock text is off.':'')}</p>
    {issue&&<div role="alert">{issue.message}
      {(/snapshot|expired|re-import/i.test(issue.message)||issue.status===410)&&<button onClick={refresh}>Reopen source</button>}
    </div>}
    {decisions.length>0&&<details open={/\b(?:why|decid\w*|reject\w*|chose|remember)\b/i.test(question)}>
      <summary>Confirmed decisions · {decisions.length}</summary>
      {decisions.map((d,i)=><section key={i}>
        <strong>{d.title}</strong>
        <p>{d.why}</p>
        {d.alternatives&&<p>Alternatives: {d.alternatives}</p>}
        <small>{d.reason} · {d.author||'Project note'} · Intent, not execution evidence</small>
        {d.references.map(({id,line},i)=><button key={i} onClick={()=>open(id,line,'trace')}>{id}:{line}</button>)}
      </section>)}
    </details>}
    {!!packs.length&&<div className="review">
      <strong>Review before sending</strong>
      <p>One paid request to {reviewedModel(repo,'text')}: your question, these excerpts, links shown below and any checked decisions. Check for secrets.</p>
      {packs.map(p=><details key={p.key}><summary>{p.key} · {p.id}:{p.line}</summary><pre>{p.text}</pre>
        <button disabled={!!busy} onClick={()=>review(packs.filter(x=>x!==p))}>Exclude</button></details>)}
      {links.length>0&&<details><summary>Links between excerpts · {links.length}</summary>
        {links.map(link=><p key={link.from+link.to}>{link.from}:{link.line} → {link.to} ({link.kind})</p>)}
      </details>}
      {decisions.map(disclosure).map((d,i)=>{
        const key=JSON.stringify(d)
        return <div key={i}>
          <label><input type="checkbox" disabled={!!busy||sensitive(key)} checked={shareNotes.includes(key)}
            onChange={e=>chooseNotes(e.target.checked?[...shareNotes,key]:shareNotes.filter(k=>k!==key))}/>Include decision: {d.title}</label>
          <pre>{d.why}{d.alternatives?'\nAlternatives: '+d.alternatives:''}</pre>
        </div>
      })}
      <div className="row">
        <button className="primary" disabled={!!busy} onClick={()=>run(true)}>Send {packs.length} to Bedrock</button>
        <button disabled={!!busy} onClick={()=>review([])}>Dismiss</button>
      </div>
    </div>}
    {supports(repo,'voice')&&<Voice {...{repo,id,line,active,selection,note,onVoiceTranscript,onVoiceInterrupt,cancelRequest}} onCaption={setQuestion}/>}
    {result&&<>
      <hr/>
      <header><h3>{result.kind||'Restored walkthrough'}</h3>
        <button title={overlay?'Hide map highlights':'Show map highlights'} aria-pressed={overlay} onClick={()=>setOverlay(!overlay)}>{overlay?<Eye/>:<EyeOff/>}Map</button>
      </header>
      {result.question&&<p className="quote">{result.question}</p>}
      {result.usage&&<details>
        <summary>{result.reused?'Reused answer · no new model call':result.usage.model}
          {result.usage.totalTokens!=null?' · '+result.usage.totalTokens+' tokens':''}</summary>
        <p>{result.usage.model} via {result.usage.region}</p>
        <p>Input: {result.usage.inputTokens??'unknown'} · Output: {result.usage.outputTokens??'unknown'}</p>
        <p>{result.usage.estimatedUsd==null?'No token estimate available.':'Estimated original cost: $'+result.usage.estimatedUsd.toFixed(6)}</p>
        <small>{result.usage.estimatedUsdBasis}</small>
        {result.provenance?.actions==='citations'&&<p>Canvas steps were generated locally from the model’s citations.</p>}
      </details>}
      {result.toolResults?.length>0&&<details>
        <summary>Local checks requested by AI · {result.toolResults.length}</summary>
        <p>No additional calls, edits or execution.</p>
        {result.toolResults.map((r,i)=><div key={i}>
          <strong>{r.tool} · {r.evidence}</strong><p>{r.detail}</p>
          {r.anchors.map(a=><button key={a.id+':'+a.line} onClick={()=>open(a.id,a.line,'trace')}>{a.id}:{a.line}</button>)}
          {r.count>r.anchors.length&&<small>Showing {r.anchors.length} of {r.count} locations</small>}
        </div>)}
      </details>}
      {result.activity?.length>0&&<details>
        <summary>Activity · {result.budget?.used} of {result.budget?.limit} steps</summary>
        {result.activity.map((item,i)=><p key={i}><strong>{item.tool}</strong> {item.detail}</p>)}
      </details>}
      <ol className="steps">{result.steps.map((step,i)=><li key={i}>
        <div className="row">
          <button title={step.id} aria-current={step.id===id&&step.line===line?'location':undefined} onClick={()=>open(step.id,step.line,'trace')}>
            {i+1}. {leaf(step.id)}:{step.line}
          </button>
          <small>{step.label}</small>
          <button title="Save as chapter" aria-label={'Save step '+(i+1)+' as chapter'} onClick={()=>note(step)}><BookPlus/></button>
        </div>
        <p>{step.caption}</p>
      </li>)}</ol>
      {!!result.checks?.length&&<details><summary>Suggested checks · {result.checks.length}</summary>
        {result.checks.map((s,i)=><button key={i} onClick={()=>open(s.id,s.line)}>{s.id}:{s.line} · {s.reason}</button>)}
      </details>}
      {!!result.gaps?.length&&<details open><summary>What is still unknown</summary>{result.gaps.map((gap,i)=><p key={i}>{gap}</p>)}</details>}
      <div className="row">
        <button className="secondary" onClick={()=>open(result.steps[0].id,result.steps[0].line)}>View source</button>
        <button className="primary" onClick={plan}>Plan a change</button>
      </div>
    </>}
    {!!previous.length&&<details><summary>Previous investigations · {previous.length}</summary>
      {previous.map((r,i)=><button key={i} disabled={!!busy} onClick={()=>{publish(r);setQuestion(r.question)}}>{r.question||r.steps[0].id} · {r.kind||'Restored'}</button>)}
    </details>}
  </div>
}
