import React,{useEffect,useRef,useState} from 'react'
import {X} from 'lucide-react'

// Imported runs have already been checked against the snapshot by trace().
// A worker's sequence is reliable within its own lane, not a cross-worker clock.
function Lanes({run,open}) {
  const [kind,chooseKind]=useState(''),[request,chooseRequest]=useState('')
  const [limit,setLimit]=useState(40)
  const events=run.events.filter(e=>(!kind||e.kind===kind)&&(!request||e.request===request))
  const lanes=new Map()
  for(const event of events.slice(0,limit)){
    if(!lanes.has(event.worker))lanes.set(event.worker,[])
    lanes.get(event.worker).push(event)
  }
  function picker(label,key,value,select,all) {
    return <select aria-label={label} value={value} onChange={e=>{select(e.target.value);setLimit(40)}}>
      <option value="">{all}</option>
      {[...new Set(run.events.map(e=>e[key]))].map(v=><option key={v} value={v}>{v}</option>)}
    </select>
  }
  return <>
    <small>{run.origin} · {run.mode} (unverified) · worker sequence, not global time
      {!run.digest&&' · no full source digest'}{run.gap&&' · sequence gaps'}</small>
    <div className="rv-filters">
      {picker('Timeline event kind','kind',kind,chooseKind,'All events')}
      {picker('Timeline request','request',request,chooseRequest,'All requests')}
      <small role="status">{events.length} of {run.events.length} events</small>
    </div>
    <div className="rv-lanes">
      {[...lanes].map(([worker,list])=><section key={worker} aria-label={'Worker '+worker}>
        <h4>{worker}</h4>
        <ol>{list.map(e=><li key={e.eventId}>
          {e.missingBefore>0&&<small>{e.missingBefore} missing before this event</small>}
          {e.missingParent&&<small>Unresolved parent span</small>}
          <strong>#{e.sequence} · {e.kind}{e.offsetMs!=null&&' · +'+e.offsetMs+' ms'}</strong>
          <span>{e.request} · {e.symbol}</span>
          {e.summary&&<span>{e.summary}</span>}
          {e.mapped?<button onClick={()=>open(e.id,e.line)}>{e.id}:{e.line}</button>:<small>Unmapped{e.id&&' · '+e.id}</small>}
        </li>)}</ol>
      </section>)}
    </div>
    {events.length>limit&&<button onClick={()=>setLimit(limit+40)}>More timeline events</button>}
  </>
}

export default function TraceTimeline({runs,open,close,id}) {
  const closeButton=useRef(null)
  const [runId,setRun]=useState('')
  const run=runs.find(r=>r.runId===runId)||runs[0]
  useEffect(()=>{closeButton.current?.focus()},[])
  return <section className="rv-timeline" id={id} aria-label="Trace timeline" onKeyDown={e=>{
    if(e.key==='Escape'){e.stopPropagation();close()}
  }}>
    <header>
      <strong>Timeline</strong>
      <select aria-label="Timeline run" value={run.runId} onChange={e=>setRun(e.target.value)}>
        {runs.map(r=><option key={r.runId}>{r.runId}</option>)}
      </select>
      <button ref={closeButton} aria-label="Close timeline" onClick={close}><X/></button>
    </header>
    <Lanes key={run.runId} {...{run,open}}/>
  </section>
}
