import React,{useMemo,useState} from 'react'
import {ArrowRight,CornerDownRight,FileCode2,GitBranch,Mic,Route} from 'lucide-react'
import {leaf} from './workspace.js'

// A preview of one actual indexed path, not a prediction about runtime. The
// anchor on a source row is the line for its outgoing edge, when one exists.
export function chooseFirstTrail(repo){
  const nodes=new Map(repo.nodes.map(n=>[n.id,n]))
  const outgoing=new Map()
  for(const edge of repo.edges||[]){
    if(edge.source===edge.target||!nodes.has(edge.source)||!nodes.has(edge.target))continue
    if(!outgoing.has(edge.source))outgoing.set(edge.source,[])
    outgoing.get(edge.source).push(edge)
  }
  const excluded=n=>!n||['test','documentation','manifest'].includes(n.role)||/(^|\/)(test[s]?|examples?|benchmarks?)\//i.test(n.id)
  const candidates=[...new Set([...(repo.suggestions||[]).map(n=>n.id),...outgoing.keys(),...nodes.keys()])].filter(id=>nodes.has(id))
  const start=candidates.find(id=>!excluded(nodes.get(id))&&outgoing.has(id))||candidates.find(id=>outgoing.has(id))||candidates[0]
  if(!start)return []
  const seen=new Set(),trail=[];let id=start
  while(id&&trail.length<3){
    seen.add(id)
    const edges=(outgoing.get(id)||[]).filter(e=>!seen.has(e.target))
    const next=trail.length<2&&(edges.find(e=>!excluded(nodes.get(e.target))&&e.kind==='import')||edges.find(e=>!excluded(nodes.get(e.target)))||edges[0])
    const n=nodes.get(id)
    trail.push({id,line:next?.line||n.symbols?.[0]?.line||1,kind:next?.kind||null})
    id=next?.target
  }
  return trail
}
export default function ReviewStart({repo,question,setQuestion,trace,open,questionRef,reviewVoice,hasVoice,fresh}){
  const trail=useMemo(()=>chooseFirstTrail(repo),[repo])
  const [edited,setEdited]=useState(false)
  const first=trail[0]
  const next=trail[1],name=n=>leaf(n.id)
  const example=next?'How does '+name(first)+' connect to '+name(next)+'?':first?'What would change if I edit '+name(first)+'?':'Where does this project start?'
  const value=edited||fresh||question?question:example
  return <section className="review-start" aria-label="Start a change review"><div className="review-inner">
    <div className="brief-copy">
      <h1>What are we <br/><em>changing?</em></h1>
      <p>Trace a question through the source. Leave a change the next developer can follow.</p>
      <form className="brief-entry" onSubmit={e=>{e.preventDefault();if(value.trim())trace(value.trim(),!edited&&!fresh&&value===example?trail.slice(0,2):[])}}>
        <label htmlFor="brief-question">Your question</label>
        <textarea id="brief-question" ref={questionRef} rows={2} maxLength={1000} value={value} onChange={e=>{setEdited(true);setQuestion(e.target.value)}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form.requestSubmit()}}} placeholder="What would break if this changed?"/>
        <div className="brief-actions">{hasVoice&&<button type="button" title="Review microphone access" aria-label="Review microphone access" onClick={reviewVoice}><Mic/></button>}
        <button className="primary brief-submit" disabled={!value.trim()}><span>Trace this change</span><ArrowRight aria-hidden="true"/></button></div>
      </form>
    </div>
    {trail.length>0&&<section className="trail-print" aria-label="Indexed source preview">
      <div className="trail-meta"><GitBranch aria-hidden="true"/><span>{repo.name}</span><code>{(repo.commit||repo.revision||'').slice(0,8)}</code></div>
      <h2>One path through the source</h2>
      <ol className="trail-paper">{trail.map((n,i)=><li key={n.id}>
        <button type="button" onClick={()=>open(n.id,n.line)} aria-label={'Inspect '+n.id+' line '+n.line}>
          <span className="file-glyph"><FileCode2 aria-hidden="true"/></span>
          <span><strong>{leaf(n.id)}</strong><small>{n.id}:{n.line}</small></span>
          <ArrowRight aria-hidden="true"/>
        </button>
        {n.kind&&<span className="trail-link"><CornerDownRight aria-hidden="true"/>{n.kind==='import'?'imports':n.kind==='inferred'?'inferred link':'references'}</span>}
      </li>)}</ol>
    </section>}
  </div></section>
}
export function ReviewProgress({tab,question,result,proposal,onNew,onTrace,onSketch,onHandoff}){
  const current=tab==='notes'?2:['plan','patch'].includes(tab)?1:0
  return <div className="review-progress"><div className="review-context"><Route/><strong>{result?.question||question||'Change review'}</strong></div>
    <button className="new-brief" type="button" onClick={onNew}>New question</button>
    <nav aria-label="Change review stages">{[['Trace',onTrace,false],['Sketch change',onSketch,!result?.steps?.length&&!proposal],['Share handoff',onHandoff,false]].map(([name,act,disabled],i)=><button type="button" key={name} onClick={act} disabled={disabled} aria-current={current===i?'step':undefined}><span aria-hidden="true">{i+1}</span>{name}</button>)}</nav>
  </div>
}
