import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {BookPlus,Eye,EyeOff,Route,Square,Volume2,VolumeX,WandSparkles,X} from 'lucide-react'
import {evidence,sensitive,validateAnswer} from './investigation.js'
import {reviewedLinks,matchingDecisions,disclosure} from './agentContext.js'
import {leaf,reviewedModel,supports} from './workspace.js'
import {cloudSpeaker} from './lesson.js'
import Voice from './Voice.jsx'

export default function Investigate({
  repo,id,line,post,open,note,request,active,question,setQuestion,selection,edge,
  result,setResult,overlay,setOverlay,plan,refresh,clearSelection,
  setSpeakingFocus,speaker,setSpeaker,onPlan,cancelRequest,pendingVoice,memory,onVoiceTranscript,onVoiceInterrupt
}) {
  const ai=supports(repo,'text')
  const voices=repo.capabilities?.voices
  const audio=useRef(null)
  const [voice,selectVoice]=useState(voices?.Olivia?'Olivia':'device')
  useEffect(()=>()=>audio.current?.close(),[])
  function enableSpeaker(next){
    if(next==='device'){setSpeaker(true);return}
    try{
      audio.current??=cloudSpeaker(repo,post)
      const speak=audio.current.select(next)
      setSpeaker(()=>speak)
    }catch{setIssue({message:'Audio unavailable. Try the device voice.'})}
  }
  const [trusted,trust]=useState(false),[voiceLive,setVoiceLive]=useState(false)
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
    setSpeakingFocus(null)
    controller.current=null
    wait('');setIssue({message:busy==='model'?'Stopped waiting. Any model request already sent may still incur charges.':'Investigation stopped.'})
  }
  function publish(next,teach=false) {
    if(result&&result!==next) remember(items=>[result,...items.filter(r=>r!==next&&r!==result)].slice(0,5))
    setResult(next);setOverlay(true)
    onPlan?.(next.plan?{...next.plan}:null,teach?next.steps:null)
  }
  async function run(model=false,voiceTurn=null,excerpts=packs) {
    const query=voiceTurn?.text??question
    if (!active||model&&(!query.trim()||!voiceTurn&&!excerpts.length))return
    controller.current?.abort()
    setSpeakingFocus(null)
    onPlan?.(null)
    const c=controller.current=new AbortController()
    wait(model?'model':'static');setIssue(null)
    const anchor=voiceTurn?.anchor?.id?{id:voiceTurn.anchor.id,line:voiceTurn.anchor.line}:id?{id,line}:{}
    const pin={snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null}
    try {
      let next,cutoff
      if(model) {
        const context=voiceTurn?voiceTurn.context:JSON.stringify(excerpts)
        const reviewed=voiceTurn?JSON.parse(context):excerpts
        if(!Array.isArray(reviewed)||!reviewed.length) throw Error('Choose and review excerpts again before asking the model.')
        // Cue the cited area as Sonic starts, even when Ergo is still planning.
        if(voiceTurn?.audioReady){
          voiceTurn.audioReady(c.signal).then(ready=>{
            if(ready&&controller.current===c&&!c.signal.aborted)setSpeakingFocus(reviewed[0].id)
          })
        }
        const notes=voiceTurn||excerpts!==packs?[]:decisions.map(disclosure).filter(n=>shareNotes.includes(JSON.stringify(n)))
        try{
          const {answer,capabilities,enabled,hosted,hostingRegion,...report}=await post('ask',{
            ...pin,question:query,context,consent:true,requestId:crypto.randomUUID(),
            linksConsent:!voiceTurn&&reviewedLinks(repo,excerpts).length>0,
            ...(notes.length?{decisions:notes,memoryConsent:true}:{})
          },c.signal)
          next={...report,steps:validateAnswer(answer,reviewed),kind:'Model interpretation',question:query,anchor}
        }catch(e){
          if(c.signal.aborted||controller.current!==c||!['MODEL_OUTPUT_LIMIT','MODEL_TIMEOUT'].includes(e.code))throw e
          cutoff=e.code==='MODEL_TIMEOUT'?'The AI request timed out.':'The AI answer reached its output limit.'
          wait('static')
        }
      }
      if(!model||cutoff){
        const {capabilities,enabled,hosted,hostingRegion,...data}=await post('investigate',{
          ...pin,question:query,
          ...anchor,...(pair&&!voiceTurn?{targetId:pair.target}:{}),targets
        },c.signal)
        next={...data,kind:'Static investigation',question:query,anchor}
      }
      if(voiceTurn?.audioReady && !await voiceTurn.audioReady(c.signal))return
      if(!c.signal.aborted&&controller.current===c) {
        if (!next.steps?.length) throw Error('No source anchors found. Select a file or try another question.')
        if(cutoff){
          setIssue({message:cutoff+' Showing an indexed source trace. No paid retry was made.'})
        }
        publish(next,model&&!cutoff&&!voiceTurn&&!voiceLive)
        const first=next.steps[0]
        if(!id)open(first.id,first.line,'trace')
        review([])
      }
    } catch(e) {
      if(!c.signal.aborted)setIssue(e)
    } finally {
      if(controller.current===c) {controller.current=null;setSpeakingFocus(null);wait('')}
    }
  }
  // Invalidate the old turn before the next voice/request effect starts.
  // Selection can change even when the cursor remains on the same line.
  useLayoutEffect(()=>()=>controller.current?.abort(),[])
  useLayoutEffect(()=>{if(controller.current)interrupt()},[active,cancelRequest,repo.snapshotId,id,line,selection,edge])
  useEffect(()=>{review([]);chooseNotes([])},[id,line,question,selection,active])
  useEffect(()=>{if(request)request.typed?ask():run()},[request])
  useEffect(()=>{
    if(!active||!pendingVoice?.token||lastVoice.current===pendingVoice.token)return
    lastVoice.current=pendingVoice.token
    run(pendingVoice.model===true,pendingVoice)
  },[pendingVoice?.token])
  function ask(){
    if(busy)return
    if(!ai||!question.trim())return run()
    if(packs.length)return
    reviewText(trusted)
  }
  function reviewText(send=false){
    if(!question.trim()) {setIssue({message:'Type a question before requesting an explanation.'});return}
    if(sensitive(question)){setIssue({message:'Remove possible credentials from your question before sharing it.'});return}
    const start=id?{id,line}:result?.question===question?result.steps?.[0]:null
    let found=evidence(repo,start?.id,start?.line,question,targets)
    if(!found.length&&!start)found=evidence(repo,repo.suggestions?.[0]?.id||repo.nodes[0]?.id,1,question,targets)
    if(start?.id&&found[0]?.id!==start.id){
      setIssue({message:'That file could not be shared safely. Select another file or trace locally.'})
      return
    }
    if(send&&found.length)return run(true,null,found)
    chooseNotes([])
    review(found);setIssue(found.length?null:{message:'No shareable excerpts found. Choose another file or run a static investigation.'})
  }
  return <div className="panel-body trace-panel">
    <div className="row"><h3>Investigate</h3>
      {ai&&<button type="button" disabled={voiceLive||(voice==='device'&&!window.speechSynthesis)} aria-pressed={!!speaker&&!voiceLive}
        title="Read typed answers aloud" onClick={()=>speaker?setSpeaker(false):enableSpeaker(voice)}>
        {speaker&&!voiceLive?<Volume2/>:<VolumeX/>} Narrate</button>}
    </div>
    {ai&&voices&&!voiceLive&&<div className="lesson-voices">
      <label>Lesson voice <select aria-label="Lesson voice" value={voice} onChange={event=>{
        const next=event.target.value
        selectVoice(next)
        if(speaker)enableSpeaker(next)
      }}>
        {Object.entries(voices).map(([name,accent])=><option key={name} value={name}>{name} · {accent}</option>)}
        <option value="device">Device voice</option>
      </select></label>
      <small>{voice==='device'?'Uses an installed voice.':'Narrate sends explanation text to Amazon Polly in Sydney. Charges apply.'}</small>
    </div>}
    {selection.length>0&&<div className="selection">
      <div className="row"><strong>{pair?'Selected link':selection.length+' in selection'}</strong><button aria-label="Clear selection" onClick={clearSelection}><X/></button></div>
      {selection.map(path=><button key={path} onClick={()=>open(path,1,'trace')}>{path}</button>)}
    </div>}
    <form onSubmit={e=>{e.preventDefault();ask()}}>
      <textarea maxLength={1000} rows={3} aria-label="Investigation question" placeholder={selection.length?'What does this do?':'How does a request reach this file?'} value={question}
        onChange={e=>setQuestion(e.target.value)} disabled={!!busy}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask()}}}/>
      <div className="row">
        {busy?<button key="cancel" type="button" className="secondary" onClick={interrupt}><Square/>Stop</button>:
          ai&&!packs.length?<button key="start" type="submit" className="primary"><WandSparkles/>Ask AI</button>:null}
        {!busy&&<button type="button" className={ai?'':'primary'} onClick={()=>run()}><Route/>Trace in source</button>}
      </div>
    </form>
    <p role="status">{busy?(busy==='model'?'Waiting for Bedrock…':'Following indexed references…'):
      ai?(trusted?'AI enabled for this repo session. Each question can incur charges.':'Enter to review your first AI question. Trace in source uses only the index.'):'Source tracing uses the index. Bedrock text is off.'}</p>
    {ai&&!busy&&!packs.length&&<div className="row">
      <button type="button" onClick={()=>reviewText()}>Review for AI</button>
      {trusted&&<button type="button" onClick={()=>{trust(false);review([])}}>Revoke AI access</button>}
    </div>}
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
      {!trusted&&<p>Enable AI to send this and future typed questions, up to six relevant excerpts per question and their links to US Bedrock while this repo is open. Future excerpts may differ. Revoke anytime.</p>}
      <div className="row">
        {!trusted&&<button type="button" className="primary" disabled={!!busy} onClick={()=>{trust(true);run(true)}}>Enable AI & ask</button>}
        <button type="button" disabled={!!busy} title="Send only this question" onClick={()=>run(true)}>Send {packs.length} to Bedrock</button>
        <button disabled={!!busy} onClick={()=>review([])}>Dismiss</button>
      </div>
    </div>}
    {supports(repo,'voice')&&<Voice trusted={trusted} onLive={setVoiceLive} onStart={()=>{interrupt();onPlan(null)}} {...{repo,id,line,active,selection,note,onVoiceTranscript,onVoiceInterrupt,cancelRequest}} onCaption={setQuestion}/>}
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
