import React,{useEffect,useId,useRef,useState} from 'react'
import {ChevronDown,CornerDownRight,Layers,NotebookPen,X} from 'lucide-react'
import {canvasViews} from './canvasActions.js'
import {leaf} from './workspace.js'
import TraceTimeline from './TraceTimeline.jsx'
import GlideSelect from './micro/GlideSelect.jsx'
import {Glyph} from './art/Icons.jsx'
import './repoViews.css'

const name = view => view[0].toUpperCase()+view.slice(1)
const hints = {
  architecture:'Group indexed files by their likely role',
  flow:'Follow a path through source references',
  dependencies:'Explore imports, references and callers',
  sequence:'Read a chain of source references one at a time',
  impact:'Find files that may depend on a change',
  compare:'Compare current source with the proposed design'
}

function EvidenceList({items,inspect}) {
  return <ol>{items.map(({id,line,label},i)=><li key={i}>
    <button type="button" onClick={()=>inspect(id,line)} title={id+':'+line}>
      <span>{label}</span><code>{id}:{line}</code>
    </button>
  </li>)}</ol>
}

function Comparison({change,proposal,open,plan}) {
  const {id,line,targetId,operation,kind}=change
  const title=proposal?.title?.trim().slice(0,300)||change.title
  const alternative=proposal?.alternative?.trim().slice(0,300)||change.alternative
  const current = leaf(id)+(targetId?(kind==='inferred'?' ⇢ ':' → ')+leaf(targetId):'')+' · L'+line
  const proposed = operation==='insert'?leaf(id)+' → '+(alternative||'New step')+' → '+leaf(targetId):
    operation==='remove'?'Remove '+leaf(id)+' → '+leaf(targetId):alternative||title||'Modify '+leaf(id)
  return <div className="rv-pair" role="group" aria-label="Proposed architecture comparison">
    <button type="button" onClick={()=>open(id,line)} title={current}>
      <strong>{kind==='inferred'?'Inferred':'Current'}</strong><span>{current}</span>
    </button>
    <button type="button" onClick={()=>plan()} title={proposed}>
      <strong>Proposed</strong><span>{proposed}</span><NotebookPen/>
    </button>
  </div>
}

export default function RepoViews({repo,graph,view='architecture',onView,open,plan,proposal,runs=[]}) {
  const [timeline,setTimeline]=useState(false), timelineId=useId(), timelineToggle=useRef(null)
  const hasTrace=runs.length>0
  useEffect(()=>{if(!hasTrace)setTimeline(false)},[hasTrace])
  function closeTimeline(){setTimeline(false);timelineToggle.current?.focus()}
  const [expanded,setExpanded]=useState(false)
  const toggle=useRef(null), popover=useRef(null), panelId=useId()
  const p=graph?.presentation
  useEffect(()=>{
    if (!expanded) return
    function away(e) {
      if (!popover.current?.contains(e.target)&&!toggle.current?.contains(e.target)) setExpanded(false)
    }
    function escape(e) {
      if (e.key==='Escape') {
        e.stopPropagation();setExpanded(false);toggle.current?.focus()
      }
    }
    document.addEventListener('pointerdown',away)
    document.addEventListener('focusin',away)
    document.addEventListener('keydown',escape,true)
    return ()=>{
      document.removeEventListener('pointerdown',away)
      document.removeEventListener('focusin',away)
      document.removeEventListener('keydown',escape,true)
    }
  },[expanded])
  useEffect(()=>{setExpanded(false)},[repo,view])
  function inspect(id,line){setExpanded(false);open(id,line)}
  const current = p?.view===view
  const signal = current&&p.profile
  return <section className="repo-views" aria-label="Map views">
    <div className="rv-row">
      <div className="rv-modes" role="group" aria-label="Visualization">
        {canvasViews.map(mode=><button type="button" key={mode} aria-label={name(mode)} aria-pressed={view===mode}
          title={hints[mode]} onClick={()=>onView(mode)}><Glyph name={mode}/><span>{name(mode)}</span></button>)}
      </div>
      <GlideSelect className="rv-glide" value={view} ariaLabel="Visualization" size="sm"
        options={canvasViews.map(mode=>({value:mode,label:name(mode)}))} onChange={onView}
        triggerContent={<><Glyph name={view}/>{name(view)}</>}/>
      <select className="rv-picker" aria-label="Visualization" value={view} onChange={e=>onView(e.target.value)}>
        {canvasViews.map(mode=><option value={mode} key={mode}>{name(mode)}</option>)}
      </select>
      {hasTrace&&<button type="button" ref={timelineToggle} aria-expanded={timeline} aria-controls={timelineId}
        onClick={()=>{setExpanded(false);setTimeline(!timeline)}}>Timeline</button>}
      <button type="button" ref={toggle} aria-expanded={expanded} aria-controls={panelId}
        aria-label="View source evidence" className="rv-trigger" title={current?p.description:'Arranging map'}
        disabled={!current} onClick={()=>setExpanded(!expanded)}>
        <Layers/><span>{current?p.title:'Arranging map'}</span><ChevronDown/>
      </button>
    </div>
    {hasTrace&&timeline&&<TraceTimeline {...{runs,open}} close={closeTimeline} id={timelineId}/>}
    {current&&p.proposal&&<Comparison change={p.proposal} {...{proposal,open,plan}}/>}
    {current&&view!=='architecture'&&view!=='dependencies'&&!p.proposal&&
      <div className="rv-note"><small role="status">{p.description}</small>
        {view==='compare'&&<button type="button" aria-label="Open comparison plan" onClick={()=>plan()}><NotebookPen/>Plan</button>}
      </div>}
    {expanded&&signal&&<div className="rv-evidence" role="region" aria-label="Source evidence for this view"
      id={panelId} ref={popover}>
      <header><strong>{p.title}</strong><button type="button" aria-label="Close map evidence" onClick={()=>{setExpanded(false);toggle.current?.focus()}}><X/></button></header>
      <p>{p.description}</p>

      {!!p.omitted&&<p>{p.omitted} more files in this scope. Use Explorer to open any file.</p>}
      {!!p.hiddenLinks&&<p>{p.hiddenLinks} additional static links are hidden.</p>}
      {!!repo.unresolved?.length&&<p>{repo.unresolved.length} unresolved references in this snapshot.</p>}
      {!!p.steps.length&&<><h3><CornerDownRight/>{view==='impact'||view==='compare'?'Possible dependents':'Links in reading order'}</h3>
        <EvidenceList items={p.steps} inspect={inspect}/></>}
      {signal.evidence.length>0&&<><h3>Why {signal.title.toLowerCase()}?</h3>
        <EvidenceList items={signal.evidence} inspect={inspect}/></>}
      {!!signal.alternatives.length&&<p>Other signals: {signal.alternatives.map(a=>a.title).join(', ')}.</p>}
      {signal.stages.length>0&&<><h3>Explore by role</h3>
        <p>Suggested starting points, not proof of execution.</p>
        <EvidenceList items={signal.stages} inspect={inspect}/></>}
    </div>}
  </section>
}
