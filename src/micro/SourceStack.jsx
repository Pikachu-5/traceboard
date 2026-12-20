// React Bits Source Stack adapted to the pinned repository. A preview stays
// inside chat, and a citation opens the same line in Traceboard's inspector.
import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {ChevronDown,ChevronLeft,ChevronRight,ArrowUpRight} from 'lucide-react'
import TiltedCard from './TiltedCard.jsx'
import {Glyph} from '../art/Icons.jsx'

export default function SourceStack({repo,steps,open}){
  const [expanded,toggle]=useState(false)
  const [active,setActive]=useState(0)
  const trigger=useRef(null),panel=useId()
  const seen=new Set()
  const sources=steps.filter(s=>{
    const key=s.id+'\0'+s.line
    if(seen.has(key)||!Object.hasOwn(repo.files,s.id))return false
    seen.add(key);return true
  })
  const count=sources.length
  const index=Math.min(active,count-1)
  const selected=sources[index]
  useLayoutEffect(()=>{
    if(!expanded)return
    // Opening a card at the foot of a long reply can put it below the scroll
    // boundary. Keep the navigation and the cited line together when possible.
    const stack=trigger.current?.closest('.source-stack')
    const stream=stack?.closest('.ntv-stream')
    if(!stream)return
    const rect=stack.getBoundingClientRect(),viewport=stream.getBoundingClientRect()
    if(rect.bottom>viewport.bottom)
      stream.scrollTop+=Math.min(rect.top-viewport.top-4,rect.bottom-viewport.bottom+6)
  },[expanded,index])
  if(!selected)return null
  function select(next){setActive((count+next)%count)}
  function navigate(e){
    if(!expanded)return
    if(e.key==='Escape'){
      toggle(false);trigger.current?.focus()
      e.preventDefault();e.stopPropagation()
      return
    }
    if(e.target.tagName==='PRE')return
    if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
    e.preventDefault()
    select(e.key==='Home'?0:e.key==='End'?count-1:index+(e.key==='ArrowRight'?1:-1))
  }
  const cite=s=><button key={s.id+':'+s.line} type="button" className="ntv-cite" title={s.caption}
    aria-label={'Open source '+s.id+':'+s.line} onClick={()=>open(s.id,s.line)}>
    <Glyph name="source"/><span>{s.id}:{s.line}</span><ArrowUpRight aria-hidden="true"/>
  </button>
  const start=Math.max(0,selected.line-2)
  return <div className="source-stack" onKeyDown={navigate}>
    <header>
      <button ref={trigger} aria-expanded={expanded} aria-controls={panel} onClick={()=>toggle(!expanded)}>
        <span className="stack-icons" aria-hidden="true">{sources.slice(0,3).map((s,i)=><Glyph key={i} name="source"/>)}</span>
        {expanded?'Hide preview':'Preview sources'} <span>{count}</span><ChevronDown/>
      </button>
      {expanded&&count>1&&<div className="fields">
        <button aria-label="Previous source" onClick={()=>select(index-1)}><ChevronLeft/></button>
        <small aria-live="polite">{index+1} / {count}</small>
        <button aria-label="Next source" onClick={()=>select(index+1)}><ChevronRight/></button>
      </div>}
    </header>
    <div id={panel} hidden={!expanded}>
      {expanded&&<TiltedCard key={index} amplitude={2.1} className="stack-preview">
        {cite(selected)}
        <pre tabIndex={0} aria-label="Source excerpt">{repo.files[selected.id].split('\n').slice(start,selected.line+1).map((text,i)=>
          <span key={i} data-current={start+i+1===selected.line||undefined}>{start+i+1}  {text.slice(0,500)}{'\n'}</span>)}</pre>
      </TiltedCard>}
    </div>
    {!expanded&&<>{sources.slice(0,2).map(cite)}{count>2&&<details><summary>{count-2} more sources</summary>{sources.slice(2).map(cite)}</details>}</>}
  </div>
}
