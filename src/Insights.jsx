import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ChartNoAxesCombined,Upload,X} from 'lucide-react'
import {download} from './evidence.js'
import {churnLayer,heatForNodes,historyLimit,historyTemplate,ownershipLayer,parseHistory,runtimeLayer,staticLayer} from './insights.js'
import RevisionShelf from './RevisionShelf.jsx'
import './insights.css'

const labels={owners:'Owners',churn:'Churn',runtime:'Run events',links:'Static links',versions:'Revisions'}
const shades={owners:'#14664f',churn:'#ac3d25',runtime:'#7731b6',links:'#225e97'}

export function useInsights(repo,graph,runs=[]) {
  const [shown,show]=useState(false),[enabled,enable]=useState(false),[mode,choose]=useState('owners')
  const [filter,setFilter]=useState(''),[runId,setRun]=useState(''),[history,setHistory]=useState(null)
  const run=runs.find(r=>r.runId===runId)||runs[0]
  const trigger=useRef(null)
  useEffect(()=>{if (mode==='runtime') setFilter('')},[run])
  function select(name) {choose(name); enable(true); setFilter('')}
  function close() {show(false);const el=trigger.current; (el?.checkVisibility()?el:document.querySelector('.workspace-tools-trigger'))?.focus({preventScroll:true})}
  function toggle() {if (shown) close();else {show(true);enable(true)}}
  const layer=useMemo(()=>{
    if (!enabled) return null
    if (mode==='owners') return ownershipLayer(repo,filter)
    if (mode==='links') return staticLayer(repo)
    if (mode==='churn'&&history) return churnLayer(history,filter)
    if (mode==='runtime'&&run) return runtimeLayer(run,filter)
    return null
  },[repo,mode,enabled,filter,history,run])
  const heat=useMemo(()=>heatForNodes(graph?.nodes||[],layer),[graph,layer])
  return {shown,mode,filter,setFilter,run,setRun,history,setHistory,trigger,select,close,toggle,layer,heat,
    clear(){enable(false);close()}}
}

export function InsightToggle({state:s}) {
  const active=s.heat.length>0
  return <>
    <button className="tb-insight-toggle" ref={s.trigger} aria-expanded={s.shown} aria-label="Map insights"
      title="Ownership, churn, runtime and revision evidence" onClick={s.toggle}>
      <ChartNoAxesCombined style={active?{color:shades[s.mode]}:undefined}/>
      {active&&s.mode==='runtime'&&['simulated','predicted'].includes(s.run?.mode)?s.run.mode+' events':active?labels[s.mode]:'Insights'}
    </button>
    {active&&<button aria-label="Remove map insight overlay" title="Remove overlay" onClick={s.clear}><X/></button>}
  </>
}

// A visual layer only: never intercept SVG gestures or enter the exported board.
export function HeatOverlay({state:{heat,mode}}) {
  if (!heat.length) return null
  const fill=shades[mode]
  return <g className="tb-heat" pointerEvents="none" aria-hidden="true">
    {heat.map(({node:n,value,ratio})=><g key={n.id} transform={'translate('+n.x+' '+(n.y+n.height-5)+')'}>
      <rect x="5" width={Math.max(4,(n.width-10)*ratio)} height="4" rx="2" fill={fill}/>
      <rect x="5" y="1" width={String(value).length*7+13} height="15" rx="4" fill={fill}/>
      <text x="11" y="12" textAnchor="start" fontSize="11" fill="white" fontWeight="700">{value}</text>
    </g>)}
  </g>
}

function Selector({name,values,filter,setFilter}) {
  if (!values.length) return null
  return <select aria-label={name} value={filter} onChange={e=>setFilter(e.target.value)}>
    <option value="">{name}</option>
    {values.map(value=><option key={value} value={value}>{value}</option>)}
  </select>
}

function HistoryData({repo,state:s}) {
  const picker=useRef(null),active=useRef(null),[error,report]=useState('')
  const {history:h,layer}=s
  useEffect(()=>()=>{active.current=null},[])
  async function load(file) {
    if (!file) return
    const request=active.current={}
    report('')
    try {
      if (file.size>historyLimit) throw Error('History exceeds 1 MiB.')
      const text=await file.text()
      if (active.current!==request) return
      const next=parseHistory(repo,text)
      s.setFilter('');s.setHistory(next)
    } catch(e) { if(active.current===request) report(e.message) }
  }
  return <>
    <p>Added + removed lines from supplied history, not declared ownership. Only import authorized, anonymized counts. These stay in this tab.</p>
    <div className="tb-insight-row">
      <input hidden type="file" aria-label="History JSON" accept=".json,application/json" ref={picker}
        onChange={e=>{load(e.target.files[0]);e.target.value=''}}/>
      <button onClick={()=>picker.current.click()}><Upload/>{h?'Replace history':'Load history'}</button>
      <button onClick={()=>download('traceboard-history-template.json',JSON.stringify(historyTemplate(repo),null,2),repo,'history')}>Get template</button>
      {h&&<button onClick={()=>{active.current=null;s.setHistory(null);s.setFilter('');report('')}}>Remove</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {!h&&<small>1 MiB JSON · ISO UTC with milliseconds · full commit hashes · ≤500 commits. Use contributor labels like c01 or null. Set totalCommits to report omitted samples.</small>}
    {h&&<>
      <b>{h.origin} · external, unverified</b>
      <small>{h.from} → {h.until}</small>
      <p>{h.commits.length}/{h.total} commits supplied · {h.total-h.commits.length} missing. Historical paths are matched literally; renamed files may be absent.</p>
      <Selector name="All contributors" values={h.aliases} {...s}/>
      <small>{layer.commits} selected commits ({layer.anonymous} without alias) · {layer.records-layer.missing}/{layer.records} file records mapped · {layer.total} lines in this snapshot’s paths.</small>
    </>}
  </>
}

function DataSummary({repo,runs,state:s,inspect}) {
  const {mode,layer,run}=s
  if (mode==='owners') {
    const {source,unsupported,limited,matched}=layer.evidence
    return <>
      <p>{matched}/{repo.nodes.length} indexed files have a supported declaration at this snapshot. This is not contributor activity or verified access.</p>
      {source?<><button onClick={()=>inspect(source,1)}>{source}</button>
        <small>First available indexed declaration file. Last supported matching rule wins. An unsupported later rule suppresses earlier matches.</small></>:
        <p>No CODEOWNERS file selected. Include .github/CODEOWNERS, CODEOWNERS or docs/CODEOWNERS to inspect declarations.</p>}
      {unsupported.length>0&&<button onClick={()=>inspect(source,unsupported[0])}>{unsupported.length} unsupported rules · inspect L{unsupported[0]}</button>}
      {limited&&<p role="status">Rule matching stopped at the safety limit. Some declarations are unknown.</p>}
      <Selector name="All declared owners" values={layer.aliases} {...s}/>
    </>
  }
  if (mode==='churn') return <HistoryData {...{repo,state:s}}/>
  if (mode==='runtime') return run?<React.Fragment>
    <select aria-label="Run to overlay" value={run.runId} onChange={e=>{s.setRun(e.target.value);s.setFilter('')}}>
      {runs.map(r=><option key={r.runId} value={r.runId}>{r.runId}</option>)}
    </select>
    <p>{run.origin} · external, unverified · {run.mode} (reported). {['simulated','predicted'].includes(run.mode)?
      'Not measured runtime.':'Frequency of supplied events, not latency or invocation totals.'}</p>
    <small>Scenario: {run.scenario} · Patch: {run.patchHash}{!run.digest&&' · no full source digest'}</small>
    <Selector name="All event kinds" values={layer.kinds} {...s}/>
    <p>{layer.records-layer.missing}/{layer.records} selected events mapped · {layer.missing} unmapped · {layer.gaps} missing sequence entries across the run. Total coverage unknown.</p>
    <small>{layer.timed?layer.first+'–'+layer.last+' ms worker offsets · '+layer.timed+'/'+layer.records+' timed. Not a shared clock.':'No times supplied for this selection.'}</small>
  </React.Fragment>:<p>In Handoff → Traces, import an authorized trace for this revision. Mapped events will appear here; static links never substitute for run data.</p>
  return <p>Incoming references at this snapshot. {repo.edges.length-layer.inferred}/{repo.edges.length} indexed links included · {repo.unresolved?.length||0} unresolved references recorded. Not run data.</p>
}

function EvidenceRow({point:p,mode,inspect}) {
  const [limit,setLimit]=useState(8)
  return <div className="tb-insight-file">
    <button onClick={()=>inspect(p.id,p.line||1)}><b>{p.id}</b><span>{p.value}</span></button>
    <small>{p.description}</small>
    {p.anchor&&<button onClick={()=>inspect(p.anchor.id,p.anchor.line)}>Rule · {p.anchor.id}:{p.anchor.line}</button>}
    {!!p.samples?.length&&<details>
      <summary>Inspect {p.samples.length} records</summary>
      {p.samples.slice(0,limit).map((sample,i)=>mode==='churn'?
        <p key={i} title={sample.sha}>{sample.sha.slice(0,12)} · {sample.at} · {sample.contributor||'No alias'} · +{sample.added} / −{sample.removed}</p>:
        <button key={i} onClick={()=>inspect(sample.id||p.id,sample.line)}>{sample.eventId||sample.id}:{sample.line} · {sample.kind}</button>)}
      {limit<p.samples.length&&<button onClick={()=>setLimit(limit+12)}>More records</button>}
    </details>}
  </div>
}

function RankedFiles({state:s,inspect}) {
  const [query,search]=useState(''),[page,turn]=useState(0)
  const rows=useMemo(()=>[...s.layer.points.values()].sort((a,b)=>b.value-a.value||a.id.localeCompare(b.id)),[s.layer])
  const items=rows.filter(r=>r.id.toLowerCase().includes(query.trim().toLowerCase()))
  const size=12,offset=Math.min(page,Math.max(0,Math.ceil(items.length/size)-1))
  if (!rows.length) return <small>No file-level evidence to display for this selection.</small>
  return <>
    <div className="tb-insight-key"><i style={{background:shades[s.mode]}}/><b>{s.layer.unit}</b></div>
    <small>Bars scale to the largest visible total. Folders sum their files. A missing bar means zero or unavailable evidence.</small>
    <input aria-label="Filter map insights paths" placeholder="Find a file" value={query} onChange={e=>{search(e.target.value);turn(0)}}/>
    <div className="tb-insight-row">
      <small>{items.length} files</small>
      {items.length>size&&<>
        <button disabled={!offset} onClick={()=>turn(offset-1)}>Previous</button>
        <small>{offset+1}/{Math.ceil(items.length/size)}</small>
        <button disabled={(offset+1)*size>=items.length} onClick={()=>turn(offset+1)}>Next</button>
      </>}
    </div>
    {items.slice(offset*size,(offset+1)*size).map(point=><EvidenceRow key={point.id} mode={s.mode} {...{point,inspect}}/>)}
  </>
}

export function InsightPanel({state:s,repo,open,runs=[],shelf=[]}) {
  const closeButton=useRef(null)
  useEffect(()=>{if (s.shown) closeButton.current?.focus()},[s.shown])
  if (!s.shown) return null
  function inspect(id,line) {s.close();open(id,line)}
  return <section className="tb-insights" aria-label="Map evidence" onKeyDown={e=>{
    if (e.key==='Escape') {e.stopPropagation();s.close()}
  }}>
    <header><h3>Map insights</h3><button ref={closeButton} aria-label="Close map insights" onClick={s.close}><X/></button></header>
    <div role="group" className="tb-insight-row" aria-label="Evidence layers">
      {Object.entries(labels).map(([key,label])=><button key={key} aria-pressed={s.mode===key} onClick={()=>s.select(key)}>{label}</button>)}
    </div>
    <small>Snapshot {repo.revision} · selected source only</small>
    {s.mode==='versions'?<RevisionShelf {...{repo,shelf}} open={inspect}/>:<>
      <DataSummary {...{repo,runs,inspect}} state={s}/>
      {s.layer&&<RankedFiles state={s} inspect={inspect} key={JSON.stringify([s.mode,s.filter,s.run?.runId])}/>}
    </>}
  </section>
}
