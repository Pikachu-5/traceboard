import React,{useMemo} from 'react'
import {ArrowRight,MessageSquarePlus,Download,Eye,EyeOff} from 'lucide-react'
import {Impact} from './Source.jsx'
import {download} from './evidence.js'
import {nearby,suggestedTests} from './workspace.js'

export default function Plan({repo,current,proposal:p,setProposal,open,begin,overlay,setOverlay,result,patch,note,refreshImpact}) {
  const links=useMemo(()=>repo.edges.filter(e=>e.source===p.id),[repo,p.id])
  const local=useMemo(()=>nearby(repo,p.id),[repo,p.id])
  const evidence=result?.anchor?.id===p.id?result:null
  const impact=evidence?.impact||local
  const tests=useMemo(()=>suggestedTests(repo,p.id,evidence?.checks),[repo,p.id,evidence])
  function update(props){setProposal({...p,...props})}
  function operation(type) {
    if (type==='modify') {
      const {targetId,...rest}=p
      setProposal({...rest,operation:type})
    } else {
      const edge=links.find(e=>e.target===p.targetId)||links[0]
      update({operation:type,targetId:edge.target,line:edge.line})
    }
    setOverlay(true)
  }
  function field(name,label,limit,placeholder,rows=2) {
    return <label>{label}<textarea rows={rows} maxLength={limit} placeholder={placeholder}
      value={p[name]} onChange={e=>update({[name]:e.target.value})}/></label>
  }
  const affected=[...new Set([p.id,...(impact.upstream||[]).map(n=>n.id),...(impact.downstream||[]).map(n=>n.id)])]
  const considerations=[
    p.operation==='insert'?'Check the new boundary for latency, failure handling and duplicate requests.':
      p.operation==='remove'?'Check remaining callers, fallback behavior and any side effects the dependency supplied.':
      'Check compatibility with callers, error handling and observable side effects.',
    /\b(cache|caching|redis|memoiz\w*)\b/i.test(p.title+' '+p.alternative)?
      'For a cache, decide key isolation, expiry, write invalidation and behavior on a miss or outage.':''
  ].filter(Boolean)
  const decision=[
    p.title||'Proposed change',p.id+':'+p.line,
    ...p.targetId?[(p.operation==='remove'?'Remove reference to ':'Introduce a step before ')+p.targetId]:[],
    'Alternative: '+(p.alternative||'Not specified'),
    'Invariant: '+(p.invariant||'Not specified'),
    'Scenario: '+(p.scenario||'Not specified'),
    'Suggested checks (not run): '+(p.tests.join(', ')||'None selected'),
    'Rollback: '+(p.rollback||'Restore the pinned base or apply the reviewed reverse diff.'),
    'Base file SHA-256: '+repo.nodes.find(n=>n.id===p.id)?.hash,
    'Possible impact (static): '+affected.join(', '),
    'Review questions: '+considerations.join(' ')
  ].join('\n')
  return <div className="panel-body plan">
    <header><h3>What if?</h3><button aria-pressed={overlay} onClick={()=>setOverlay(!overlay)}>
      {overlay?<Eye/>:<EyeOff/>}Preview on map
    </button></header>
    <p>Switch to Compare on the map to see both routes. The indexed source stays unchanged.</p>
    <button className="link" onClick={()=>open(p.id,p.line,'plan')}>{p.id}:{p.line}</button>
    {current&&current!==p.id&&<button onClick={()=>begin(true)}>Start over at {current}</button>}
    <label>Proposed change
      <select value={p.operation||'modify'} onChange={e=>operation(e.target.value)}>
        <option value="modify">Modify implementation</option>
        <option value="remove" disabled={!links.length}>Remove a dependency</option>
        <option value="insert" disabled={!links.length}>Insert an intermediate step</option>
      </select>
    </label>
    {p.targetId&&<label>Current dependency
      <select value={p.targetId} onChange={e=>{const link=links.find(l=>l.target===e.target.value);update({targetId:link.target,line:link.line})}}>
        {links.map(e=><option key={e.target} value={e.target}>{e.target} · L{e.line}</option>)}
      </select>
    </label>}
    {field('title','Goal',300,'What should change?')}
    {field('alternative',p.operation==='insert'?'New component or route':'Alternative',1500,'Describe the replacement, tradeoffs and open questions.',3)}
    <h3>Possible impact</h3>
    <p>{evidence?.impact?'Bounded dependency trace.':'Direct references only.'} Connections do not prove runtime behavior.</p>
    <Impact {...{impact,open}}/>
    <button className="secondary" onClick={refreshImpact}>Trace affected paths</button>
    <div className="review"><strong>Before changing this</strong>
      {considerations.map(text=><p key={text}>{text}</p>)}
    </div>
    <h3>Verification plan</h3>
    {field('invariant','What must remain true?',500,'e.g. One response per request')}
    {field('scenario','Scenario',500,'Initial state, action and expected outcome')}
    <details>
      <summary>Candidate tests · {p.tests.length} selected</summary>
      {!tests.length&&<p>No indexed test files detected. Describe a manual check in the scenario.</p>}
      <div className="checklist">
        {tests.map(id=><label key={id}>
          <input type="checkbox" checked={p.tests.includes(id)} disabled={!p.tests.includes(id)&&p.tests.length>=10}
            onChange={e=>update({tests:e.target.checked?[...p.tests,id]:p.tests.filter(t=>t!==id)})}/>{id}
        </label>)}
      </div>
    </details>
    {field('rollback','Rollback',500,'How would you undo the change?')}
    <p>Edit a copy to run an isolated check without changing this repository.</p>
    <div className="row">
      <button title="Discuss this proposal on the canvas" onClick={()=>note({id:p.id,line:p.line,caption:decision.slice(0,1500)})}><MessageSquarePlus/>Discuss</button>
      <button onClick={()=>download('plan-'+repo.revision+'.txt',repo.name+' · '+(repo.commit||repo.revision)+'\n\n'+decision,repo,'plan')}><Download/>Plan</button>
      <button className="primary" onClick={patch}>Edit copy <ArrowRight/></button>
    </div>
    <button className="danger" onClick={()=>{if(confirm('Discard this proposal? Any patch remains separate.'))setProposal(null)}}>Discard proposal</button>
  </div>
}
