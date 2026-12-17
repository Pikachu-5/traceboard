import React,{useState,useRef,useEffect,useMemo} from 'react'
import {BookPlus,Eye,EyeOff,Route,Square,WandSparkles,X} from 'lucide-react'
import {evidence,sensitive,validateAnswer} from './investigation.js'
import {leaf,reviewedModel,supports} from './workspace.js'
import Voice from './Voice.jsx'

export default function Investigate({
  repo,id,line,post,open,note,request,active,question,setQuestion,selection,edge,
  result,setResult,overlay,setOverlay,plan,refresh,clearSelection
}) {
  const [packs,review]=useState([])
  const [issue,setIssue]=useState(null),[busy,wait]=useState('')
  const [previous,remember]=useState([]),[voice,showVoice]=useState(false)
  const controller=useRef(),live=useRef(null)
  live.current={id,line,active}
  const targets=selection.filter(s=>s!==id)
  const excerpt=useMemo(()=>{
    if(!id||!active||!supports(repo,'voice'))return ''
    const pack=evidence(repo,id,line,'').find(p=>p.id===id)
    return pack?id+'\n'+pack.text:''
  },[id,line,active,repo])
  const pair=edge&&edge.source===id?edge:null
  function interrupt() {
    const c=controller.current
    if(!c)return
    c.abort()
    controller.current=null
    wait('');setIssue({message:busy==='model'?'Stopped waiting. Any model request already sent may still incur charges.':'Investigation stopped.'})
  }
  function publish(next) {
    if(result&&result!==next) remember(items=>[result,...items.filter(r=>r!==next&&r!==result)].slice(0,5))
    setResult(next);setOverlay(true)
  }
  async function run(model=false) {
    if(model&&(!question.trim()||!packs.length))return
    controller.current?.abort()
    const c=controller.current=new AbortController()
    wait(model?'model':'static');setIssue(null)
    const anchor=id?{id,line}:{}
    try {
      let next
      if(model) {
        const {answer}=await post('ask',{snapshotId:repo.snapshotId,revision:repo.revision,question,context:JSON.stringify(packs),consent:true},c.signal)
        next={steps:validateAnswer(answer,packs),kind:'Model interpretation',question,anchor}
      } else {
        const data=await post('investigate',{
          snapshotId:repo.snapshotId,revision:repo.revision,question,
          ...anchor,...(pair?{targetId:pair.target}:{}),targets
        },c.signal)
        next={...data,kind:'Static investigation',question,anchor}
      }
      if(!c.signal.aborted) {
        if (!next.steps?.length) throw Error('No source anchors found. Select a file or try another question.')
        const here=live.current
        if(!here.active || here.id!==id || here.line!==line)return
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
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{if(request)run()},[request])
  useEffect(()=>{review([]);showVoice(false)},[id,line,question,selection,active])
  useEffect(()=>{
    if(!active&&controller.current) interrupt()
  },[active])
  function reviewText(){
    if(!question.trim()) {setIssue({message:'Type a question before requesting an explanation.'});return}
    if(sensitive(question)){setIssue({message:'Remove possible credentials from your question before sharing it.'});return}
    const found=evidence(repo,id,line,question,targets)
    review(found);setIssue(found.length?null:{message:'No shareable excerpts found. Choose another file or run a static investigation.'})
  }
  return <div className="panel-body trace-panel">
    <h3>Investigate</h3>
    {selection.length>0&&<div className="selection">
      <div className="row"><strong>{pair?'Selected link':selection.length+' in selection'}</strong><button aria-label="Clear selection" onClick={clearSelection}><X/></button></div>
      {selection.map(path=><button key={path} onClick={()=>open(path,1,'trace')}>{path}</button>)}
    </div>}
    <form onSubmit={e=>{e.preventDefault();run()}}>
      <textarea maxLength={1000} rows={3} aria-label="Investigation question" placeholder="How does a request reach this file?" value={question}
        onChange={e=>setQuestion(e.target.value)} disabled={!!busy}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();run()}}}/>
      <div className="row">
        {busy?<button type="button" className="secondary" onClick={interrupt}><Square/>Stop</button>:
          <button className="primary"><Route/>Trace in source</button>}
        {supports(repo,'text')&&<button type="button" disabled={!!busy} onClick={reviewText}><WandSparkles/>Review for AI</button>}
      </div>
    </form>
    <p role="status">{busy?(busy==='model'?'Waiting for Bedrock…':'Following indexed references…'):
      'Source tracing uses the index, not a model. '+(!supports(repo,'text')?'Bedrock text is off.':'')}</p>
    {issue&&<div role="alert">{issue.message}
      {(/snapshot|expired|re-import/i.test(issue.message)||issue.status===410)&&<button onClick={refresh}>Reopen source</button>}
    </div>}
    {!!packs.length&&<div className="review">
      <strong>Review before sending</strong>
      <p>Only your question and these excerpts go to {reviewedModel(repo,'text')}. Check for secrets. Charges apply.</p>
      {packs.map(p=><details key={p.key}><summary>{p.key} · {p.id}:{p.line}</summary><pre>{p.text}</pre>
        <button disabled={!!busy} onClick={()=>review(packs.filter(x=>x!==p))}>Exclude</button></details>)}
      <div className="row">
        <button className="primary" disabled={!!busy} onClick={()=>run(true)}>Send {packs.length} to Bedrock</button>
        <button disabled={!!busy} onClick={()=>review([])}>Dismiss</button>
      </div>
    </div>}
    {supports(repo,'voice')&&active&&id&&<details open={voice} onToggle={e=>showVoice(e.currentTarget.open)}>
      <summary>Talk through this excerpt</summary>
      {voice&&(excerpt?<><pre>{excerpt}</pre><Voice key={id+':'+line} {...{repo,excerpt}} onCaption={setQuestion}/></>:<p>No shareable excerpt. Try another line.</p>)}
    </details>}
    {result&&<>
      <hr/>
      <header><h3>{result.kind||'Restored walkthrough'}</h3>
        <button title={overlay?'Hide map highlights':'Show map highlights'} aria-pressed={overlay} onClick={()=>setOverlay(!overlay)}>{overlay?<Eye/>:<EyeOff/>}Map</button>
      </header>
      {result.question&&<p className="quote">{result.question}</p>}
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
      {previous.map((r,i)=><button key={i} onClick={()=>{publish(r);setQuestion(r.question)}}>{r.question||r.steps[0].id} · {r.kind||'Restored'}</button>)}
    </details>}
  </div>
}
