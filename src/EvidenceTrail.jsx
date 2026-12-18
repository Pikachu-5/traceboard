import React,{useState,useId} from 'react'
import {ArrowRight,ArrowUpRight,MessageSquarePlus,Eye,EyeOff,Route} from 'lucide-react'

function shortCaption(text) {
  const caption=String(text||'').trim()
  if(caption.length<=220)return caption
  const first=caption.match(/^.{24,219}?[.!?](?=\s|$)/u)
  return first?first[0]:null
}

export default function EvidenceTrail({result,id,line,overlay,setOverlay,open,note,plan}) {
  const [expanded,setExpanded]=useState(false)
  const listId=useId()
  const steps=result.steps||[]
  if(!steps.length)return <p role="status">No cited lines in this walkthrough.</p>
  // Prefer an actual indexed relationship to a generic starting-point caption.
  // Never promote a guessed link or synthesize a claim from filenames.
  const indexed=result.kind==='Static investigation'
  const relation=indexed&&steps.slice(0,3).find(s=>s.label==='static'&&/ (imports|references) /.test(s.caption))
  const featured=relation||steps[0]
  const contextOnly=indexed&&!relation&&featured.label!=='hypothesis'
  const lead=shortCaption(featured.caption)
  const noMatch=result.gaps?.find(gap=>gap.startsWith('No lexical match'))
  const snippet=(step,i)=><li className="trail-stop" key={i}>
    <span className="trail-index" aria-hidden="true">{i+1}</span>
    <div className="trail-stop-main">
      <button className="trail-ref" title={step.id} aria-label={`Open source for step ${i+1}: ${step.id}:${step.line}`}
        aria-current={step.id===id&&step.line===line?'location':undefined} onClick={()=>open(step.id,step.line)}>
        <code>{step.id}:{step.line}</code><ArrowUpRight aria-hidden="true"/>
      </button>
      <span className={'trail-type'+(step.label==='hypothesis'?' trail-uncertain':'')}>{step.label==='hypothesis'?'Hypothesis':step.label==='static'?'Static evidence':step.label||'Cited source'}</span>
      {(step!==featured||!lead||featured.caption!==lead||noMatch)&&<p>{step.caption}</p>}
    </div>
    <button className="trail-note" title="Discuss this step" aria-label={'Discuss step '+(i+1)} onClick={()=>note(step)}><MessageSquarePlus aria-hidden="true"/></button>
  </li>
  return <section className="evidence-trail" aria-label="Investigation result">
    <header className="trail-heading"><h3 className="quote">{result.question||'Source walkthrough'}</h3>
      <button title={overlay?'Hide map highlights':'Show map highlights'} aria-label={overlay?'Hide map highlights':'Show map highlights'} aria-pressed={overlay} onClick={()=>setOverlay(!overlay)}>{overlay?<Eye/>:<EyeOff/>}</button>
    </header>
    <p className="trail-kind"><Route aria-hidden="true"/>{result.kind||'Restored walkthrough'}</p>
    {noMatch?<p className="trail-answer">No direct match. These lines are starting points, not an answer.</p>:
      lead&&<p className="trail-answer">{contextOnly?<strong>Starting point: </strong>:featured.label==='hypothesis'?<strong>Hypothesis: </strong>:null}{lead}</p>}
    <h4 className="trail-anchor-title">Source evidence <span>{steps.length}</span></h4>
    <ol className="steps trail-list" id={listId}>{(expanded?steps:steps.slice(0,3)).map(snippet)}</ol>
    {steps.length>3&&<button className="trail-more" aria-expanded={expanded} aria-controls={listId} onClick={()=>setExpanded(!expanded)}>
      {expanded?'Show fewer lines':`Show ${steps.length-3} more cited ${steps.length===4?'line':'lines'}`}
    </button>}
    <button className="primary trail-next" onClick={plan}>Sketch change <ArrowRight aria-hidden="true"/></button>
  </section>
}
