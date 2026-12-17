import React,{useState} from 'react'
import {ChevronDown,Upload} from 'lucide-react'
import {compare,identity} from './evidence.js'

function Event({event,jump}) {
  if(!event) return <p>Missing event</p>
  return <div>
    <small>{event.worker} #{event.sequence} · {event.kind}</small>
    {(event.span || event.parent || event.offsetMs != null) && <p>
      {event.span && 'Span: '+event.span+' '}{event.parent && 'Parent: '+event.parent+' '}
      {event.offsetMs != null && '+'+event.offsetMs+' ms'}
    </p>}
    {event.missingParent && <p className="nt-alert">Unresolved parent span</p>}
    {event.ambiguous && <p>Ambiguous order · unpaired</p>}
    {event.missingBefore > 0 && <p className="nt-alert">Gap: {event.missingBefore} missing before this event</p>}
    <p>{event.summary || 'No summary'}</p>
    {event.mapped ? <button className="nt-link" onClick={()=>jump(event)}>{event.id}:{event.line}</button> :
      <small>Unmapped{event.id && ' · '+event.id}</small>}
  </div>
}

export default function Traces({runs,remove,jump,importFile,repo}) {
  const [kind,setKind] = useState(''), [request,setRequest] = useState('')
  const [limit,setLimit] = useState(24), [lane,setLane] = useState('Compare')
  let pairs, issue
  if(runs.length === 2) {
    try { pairs = compare(...runs) } catch(e) { issue = e.message }
  }
  const comparing = lane === 'Compare' && Boolean(pairs)
  const run = runs[lane === 'B' ? 1 : 0] || runs[0]
  const rows = comparing ? pairs : (run?.events || []).map(e=>[e])
  const filtered = rows.filter(([a,b])=>(!kind || (a || b).kind === kind) &&
    (a || b).request.toLowerCase().includes(request.trim().toLowerCase()))
  return <>
    <p>External evidence · unverified. Import a run against this source, then a second to compare. No code is executed.</p>
    <button onClick={importFile}><Upload/>Import trace</button>
    <details><summary><ChevronDown/>Trace JSON format</summary>
      <p>Use actual run settings and unique event IDs. Each worker starts at sequence 1. Optional: offsetMs, span, parent per event; redacted (boolean) and mode (external, simulated, predicted, instrumented) per run.</p>
      <pre>{JSON.stringify({type:'trace',version:1,...identity(repo),origin:'runner name',mode:'external',runId:'unique run ID',
        scenario:'scenario',patchHash:'base or digest',harnessHash:'digest',imageDigest:'digest',
        fixtureDigest:'digest',adapter:'adapter',limits:'resource limits',seed:'seed',
        events:[{eventId:'e1',worker:'main',sequence:1,request:'r1',kind:'write',symbol:'symbol',
          id:repo.nodes[0]?.id,line:1,summary:'event summary'}]},null,2)}</pre>
    </details>
    {runs.map((r,i)=><details key={r.runId}>
      <summary><ChevronDown/>{i ? 'B' : 'A'} · {r.runId} · {r.events.length} events</summary>
      {['origin','scenario','patchHash','harnessHash','imageDigest','fixtureDigest','adapter','limits','seed'].map(k=>
        <p key={k}>{k}: {r[k]}</p>)}
      <button onClick={()=>remove(i)}>Remove run {i ? 'B' : 'A'}</button>
    </details>)}
    {runs.length > 0 && <>
      {runs.map((r,i)=><p key={r.runId}>{i ? 'B' : 'A'}: {r.mode} (reported) · {r.redacted == null ? 'redaction unknown' : r.redacted ? 'reported redacted' : 'not redacted'} · {r.gap ? 'sequence gaps' : 'no detected gaps'} · {r.events.filter(e=>!e.mapped).length} unmapped{r.events.some(e=>e.missingParent) && ' · incomplete spans'}{!r.digest && ' · no full source digest'}</p>)}
      {issue && <p className="nt-alert" role="alert">{issue} View each run separately.</p>}
      {runs.length === 2 && <div className="nt-row">
        {['A','B','Compare'].map(k=><button key={k} disabled={k === 'Compare' && !pairs}
          aria-pressed={k === (comparing ? 'Compare' : run === runs[1] ? 'B' : 'A')}
          onClick={()=>{setLane(k);setLimit(24)}}>{k}</button>)}
      </div>}
      {comparing && <p>{pairs.length} different or unmatched events. Paired by request, symbol, kind and occurrence. Ambiguous repetitions are unpaired. Coverage and missing preconditions remain unknown.</p>}
      <div className="nt-row">
        <select aria-label="Event kind" value={kind} onChange={e=>{setKind(e.target.value);setLimit(24)}}>
          <option value="">All kinds</option>
          {[...new Set(runs.flatMap(r=>r.events.map(e=>e.kind)))].map(k=><option key={k}>{k}</option>)}
        </select>
        <input aria-label="Filter by request" placeholder="Request ID" value={request}
          onChange={e=>{setRequest(e.target.value);setLimit(24)}}/>
      </div>
      <p>{filtered.length} matching filters · {comparing ? 'A on left, B on right' : 'Input order, not global time'}</p>
      {filtered.slice(0,limit).map(([a,b],i)=><div className="nt-item" key={i}>
        <strong>{(a || b).request} · {(a || b).symbol}</strong>
        <div className={comparing ? 'nt-pair' : ''}>
          <Event event={a} jump={jump}/>{comparing && <Event event={b} jump={jump}/>}
        </div>
      </div>)}
      {filtered.length > limit && <button onClick={()=>setLimit(limit+24)}>Show more</button>}
    </>}
  </>
}
