import React,{useEffect,useMemo,useRef,useState} from 'react'
import {MessageSquarePlus,ExternalLink,Route,Waypoints} from 'lucide-react'
import ScrubField from './micro/ScrubField.jsx'
import {Glyph} from './art/Icons.jsx'
import {sourceLink} from './sourceLinks.js'
import {leaf,nearby} from './workspace.js'
import {useSourceColors} from './useSourceColors.js'
import './source-editor.css'

export function Impact({impact,open}) {
  return <div className="impact">{[['upstream','Used by'],['downstream','Depends on']].map(([name,label])=>{
    const hits=impact?.[name]||[]
    return <details key={name}>
      <summary>{label} · {hits.length}</summary>
      {!hits.length&&<p>No paths resolved in this snapshot.</p>}
      {hits.slice(0,60).map((h,i)=><button key={i} onClick={()=>open(h.id,h.line)}>
        {h.id}:{h.line}<small>{h.kind==='inferred'?'inferred':h.depth>1?h.depth+' hops':'direct'}</small>
      </button>)}
      {hits.length>60&&<small>First 60 shown.</small>}
    </details>
  })}</div>
}

export default function Source({editCopy,repo,id,line,open,trace,note,plan,edge,chooseEdge}) {
  const anchor=useRef(null),scroll=useRef(null)
  const source=repo.files[id]
  const code=useMemo(()=>source.split('\n'),[source])
  const colors=useSourceColors(id,source)
  const [go,setGo]=useState(String(line))
  const file=repo.nodes.find(n=>n.id===id)
  const impact=useMemo(()=>nearby(repo,id),[repo,id])
  const calls=repo.calls?.filter(c=>c.source===id)||[]
  const unresolved=repo.unresolved?.filter(c=>c.id===id)||[]
  const start=Math.max(0,line-100),end=Math.min(code.length,start+250)
  const pinned=sourceLink(repo,id,line)
  useEffect(()=>{
    setGo(String(line))
    if (anchor.current) scroll.current.scrollTop=anchor.current.offsetTop-scroll.current.clientHeight/3
  },[id,line])
  return <div className="source-view">
    <div className="inset">
      <header><h3 title={id}>{leaf(id)}</h3>{pinned&&<a href={pinned.url} target="_blank" rel="noopener noreferrer">{pinned.label} <ExternalLink/></a>}</header>
      <small>{[file.language||file.ext,file.role,file.package!=='.'&&file.package,code.length+' lines'].filter(Boolean).join(' · ')}</small>
      {edge?.source===id&&<div className="connection">
        <strong>{edge.kind==='inferred'?'Inferred connection':'Source reference'} · L{edge.line}</strong>
        <button onClick={()=>open(edge.target)}><Waypoints/>{edge.target}</button>
        <button onClick={()=>trace('Why does '+leaf(id)+' reference '+leaf(edge.target)+'?')}>Investigate this link</button>
      </div>}
      <div className="fields">
        <select value="" aria-label="Jump to symbol" onChange={e=>open(id,Number(e.target.value))} disabled={!file.symbols.length}>
          <option value="" disabled>{file.symbols.length?'Jump to symbol ('+file.symbols.length+')':'No symbols found'}</option>
          {file.symbols.map((s,i)=><option key={i} value={s.line}>{s.name} · L{s.line}</option>)}
        </select>
        <form onSubmit={e=>{e.preventDefault();open(id,Number(go))}}>
          <ScrubField max={code.length} value={go} setValue={setGo} jump={n=>open(id,n)}/>
          <button>Go</button>
        </form>
      </div>
    </div>
    <div className="source-code" ref={scroll} tabIndex={0} role="region" aria-label="Source lines">
      {start>0&&<button className="more" onClick={()=>open(id,Math.max(1,start-100))}>Earlier lines</button>}
      {code.slice(start,end).map((s,i)=>{
        const n=start+i+1
        return <div key={n} ref={n===line?anchor:null} className={n===line?'current':''} onClick={()=>{
          if (!window.getSelection()?.toString()) open(id,n)
        }}>
          <button aria-label={'Select line '+n} aria-current={n===line?'location':undefined} tabIndex={n===line?0:-1}
            onClick={e=>{e.stopPropagation();open(id,n)}}>{n}</button>{colors?.[n-1]?.map(([tone,value],index)=>tone?
            <span key={index} className={"source-token-"+tone}>{value}</span>:value)??s}
        </div>
      })}
      {end<code.length&&<button className="more" onClick={()=>open(id,Math.min(code.length,end+100))}>Later lines</button>}
    </div>
    <div className="source-foot inset">
      <div className="row">
        <button className="primary" onClick={()=>trace()}><Route/>Investigate</button>
        <button onClick={plan}>What if?</button>
        <button onClick={()=>note({id,line,caption:''})}><MessageSquarePlus/>Ask about line</button>
      </div>
      <button className="edit-source" onClick={editCopy}><Glyph name="edit"/>Edit a copy</button>
      <Impact {...{impact,open}}/>
      {!!calls.length&&<details><summary>Inferred calls · {calls.length}</summary>
        {calls.slice(0,40).map((c,i)=><button key={i} onClick={()=>chooseEdge(c)}>L{c.line} · {c.symbol} → {c.target}</button>)}
      </details>}
      {!!unresolved.length&&<details><summary>Unresolved · {unresolved.length}</summary>
        {unresolved.slice(0,40).map((r,i)=><button key={i} onClick={()=>open(r.id,r.line)}>L{r.line} · {r.spec}</button>)}
      </details>}
    </div>
  </div>
}
