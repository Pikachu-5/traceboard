import React,{useState,useRef,useEffect,useLayoutEffect} from 'react'
import {Route,Square} from 'lucide-react'
import {validateAnswer} from './investigation.js'
import {matchingDecisions} from './agentContext.js'
import {supports} from './workspace.js'
import Voice from './Voice.jsx'
import StatusMark from './micro/StatusMark.jsx'
import EvidenceTrail from './EvidenceTrail.jsx'
import './evidence-trail.css'

export default function Investigate({
  repo,id,line,post,open,note,voiceStart,active,question,setQuestion,selection,edge,
  result,setResult,overlay,setOverlay,plan,refresh,
  setSpeakingFocus,voiceMode,onPlan,cancelRequest,pendingVoice,memory,onVoiceTranscript,onVoiceInterrupt
}) {
  const [issue,setIssue]=useState(null),[busy,wait]=useState('')
  const [previous,remember]=useState([])
  const controller=useRef(),lastVoice=useRef(null)
  const decisions=active?matchingDecisions(repo,memory,question,id):[]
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
    wait('');setIssue({message:'Investigation stopped.'})
  }
  function publish(next) {
    if(result&&result!==next) remember(items=>[result,...items.filter(r=>r!==next&&r!==result)].slice(0,5))
    setResult(next);setOverlay(true)
    onPlan?.(next.plan?{...next.plan}:null,null)
  }
  async function run(model=false,voiceTurn=null) {
    const query=voiceTurn?.text??question
    if (!active||model&&(!query.trim()||!voiceTurn))return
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
        const context=voiceTurn.context
        const reviewed=JSON.parse(context)
        if(!Array.isArray(reviewed)||!reviewed.length) throw Error('Choose and review excerpts again before asking the model.')
        // Cue the cited area as Sonic starts, even when Ergo is still planning.
        if(voiceTurn?.audioReady){
          voiceTurn.audioReady(c.signal).then(ready=>{
            if(ready&&controller.current===c&&!c.signal.aborted)setSpeakingFocus(reviewed[0].id)
          })
        }
        try{
          const {answer,capabilities,enabled,hosted,hostingRegion,...report}=await post('ask',{
            ...pin,question:query,context,consent:true,requestId:crypto.randomUUID(),
            linksConsent:true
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
        publish(next)
        const first=next.steps[0]
        if(!id)open(first.id,first.line,'trace')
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
  useEffect(()=>{
    if(!active||!pendingVoice?.token||lastVoice.current===pendingVoice.token)return
    lastVoice.current=pendingVoice.token
    run(pendingVoice.model===true,pendingVoice)
  },[pendingVoice?.token])
  return <div className="panel-body trace-panel review-rail">
    <p role="status" className="trace-status" aria-atomic="true">{busy&&<><StatusMark status="pending"/>{busy==='model'?'Preparing a cited walkthrough with Bedrock…':'Tracing indexed source links…'}</>}</p>
    {issue&&<div role="alert">{issue.message}
      {(/snapshot|expired|re-import/i.test(issue.message)||issue.status===410)&&<button onClick={refresh}>Reopen source</button>}
    </div>}
    {voiceMode&&supports(repo,'voice')&&<Voice voiceStart={voiceStart} onStart={()=>{interrupt();onPlan(null)}} {...{repo,id,line,active,selection,note,onVoiceTranscript,onVoiceInterrupt,cancelRequest}} onCaption={setQuestion}/>}
    {!voiceMode&&<>
    <form className="trace-search" onSubmit={e=>{e.preventDefault();if(!busy)run()}}>
      <input aria-label="Trace indexed source" placeholder="Trace indexed source" value={question} maxLength={1000} onChange={e=>setQuestion(e.target.value)}/>
      {busy?<button type="button" onClick={interrupt}><Square/>Stop</button>:<button type="submit"><Route/>Trace</button>}
    </form>
    {result&&!busy&&<EvidenceTrail key={result.question+'|'+result.steps?.[0]?.id+'|'+result.kind} {...{result,id,line,overlay,setOverlay,open,note,plan}}/>}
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
    {result&&!busy&&<div className="trail-tools">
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
      {!!result.checks?.length&&<details><summary>Suggested checks · {result.checks.length}</summary>
        {result.checks.map((s,i)=><button key={i} onClick={()=>open(s.id,s.line)}>{s.id}:{s.line} · {s.reason}</button>)}
      </details>}
      {!!result.gaps?.length&&<details><summary>Evidence limits · {result.gaps.length}</summary>{result.gaps.map((gap,i)=><p key={i}>{gap}</p>)}</details>}
    </div>}
    {!!previous.length&&<details><summary>Previous investigations · {previous.length}</summary>
      {previous.map((r,i)=><button key={i} disabled={!!busy} onClick={()=>{publish(r);setQuestion(r.question)}}>{r.question||r.steps[0].id} · {r.kind||'Restored'}</button>)}
    </details>}
    </>}
  </div>
}
