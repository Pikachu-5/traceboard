import React,{useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ChevronDown,ChevronUp,ExternalLink,FileCode2,MessageSquarePlus,Route,Waypoints} from 'lucide-react'
import ScrubField from './micro/ScrubField.jsx'
import {Glyph} from './art/Icons.jsx'
import {sourceLink} from './sourceLinks.js'
import {sourceRows,sourceWindow} from './sourceWindow.js'
import {leaf,nearby} from './workspace.js'
import {useSourceColors} from './useSourceColors.js'
import './source-editor.css'

export function Impact({impact,open}) {
  return <div className="impact">{[['upstream','Used by'],['downstream','Depends on']].map(([name,label])=>{
    const hits=impact?.[name]||[]
    return <details key={name}>
      <summary>{label} ({hits.length})</summary>
      {!hits.length&&<p>No paths resolved in this snapshot.</p>}
      {hits.slice(0,60).map((h,i)=><button key={i} onClick={()=>open(h.id,h.line)}>
        {h.id}:{h.line}<small>{h.kind==='inferred'?'inferred':h.depth>1?h.depth+' hops':'direct'}</small>
      </button>)}
      {hits.length>60&&<small>First 60 shown.</small>}
    </details>
  })}</div>
}

function SourceActions({repo,id,line,open,trace,note,plan,edge,chooseEdge,editCopy}) {
  const impact=useMemo(()=>nearby(repo,id),[repo,id])
  const calls=repo.calls?.filter(c=>c.source===id)||[]
  const unresolved=repo.unresolved?.filter(c=>c.id===id)||[]
  const pinned=line>0&&sourceLink(repo,id,line)
  return <div className="source-foot inset">
    {edge?.source===id&&<div className="connection">
      <strong>{edge.kind==='inferred'?'Inferred connection':'Source reference'} at line {edge.line}</strong>
      <button onClick={()=>open(edge.target)}><Waypoints/>{edge.target}</button>
      <button onClick={()=>trace('Why does '+leaf(id)+' reference '+leaf(edge.target)+'?')}>Investigate this link</button>
    </div>}
    <div className="row">
      <button className="primary" onClick={()=>trace()}><Route/>Investigate</button>
      <button onClick={plan}>What if?</button>
      {line>0&&<button onClick={()=>note({id,line,caption:''})}><MessageSquarePlus/>Ask about line</button>}
    </div>
    <button className="edit-source" onClick={editCopy}><Glyph name="edit"/>Edit a copy</button>
    <Impact {...{impact,open}}/>
    {!!calls.length&&<details><summary>Inferred calls ({calls.length})</summary>
      {calls.slice(0,40).map((c,i)=><button key={i} onClick={()=>chooseEdge(c)}>L{c.line}: {c.symbol} → {c.target}</button>)}
    </details>}
    {!!unresolved.length&&<details><summary>Unresolved ({unresolved.length})</summary>
      {unresolved.slice(0,40).map((r,i)=><button key={i} onClick={()=>open(r.id,r.line)}>L{r.line}: {r.spec}</button>)}
    </details>}
    {pinned&&<a href={pinned.url} target="_blank" rel="noopener noreferrer">View on {pinned.label} <ExternalLink/></a>}
  </div>
}

function SourceJump({symbols=[],line,total,jump}) {
  const [go,setGo]=useState(line?String(line):'')
  useEffect(()=>setGo(line?String(line):''),[line])
  return <div className="inset source-jump"><div className="fields">
    <select value="" aria-label="Jump to symbol" onChange={e=>jump(Number(e.target.value))} disabled={!symbols.length}>
      <option value="" disabled>{symbols.length?'Jump to symbol ('+symbols.length+')':'No symbols found'}</option>
      {symbols.map((s,i)=><option key={i} value={s.line}>{s.name} (L{s.line})</option>)}
    </select>
    <form onSubmit={e=>{e.preventDefault();jump(Number(go))}}>
      <ScrubField max={total} value={go} setValue={setGo} jump={jump}/><button>Go</button>
    </form>
  </div></div>
}

export default function Source({repo,id,line:requested,open,navigation,...actions}) {
  const scroll=useRef(null),anchor=useRef(null),focusLine=useRef(false)
  const [full,setFull]=useState(false),codeId=useId()
  // The repository is never modified. CRLF displays like LF without drawing a
  // second visual break in a colored span, and keeps the original line numbers.
  const text=useMemo(()=>repo.files[id].replace(/\r\n/g,'\n'),[repo.files,id])
  const code=useMemo(()=>sourceRows(text),[text])
  const colors=useSourceColors(id,text)
  const {start,end,line}=sourceWindow(code.length,requested,full)
  const file=full?repo.nodes.find(n=>n.id===id):null
  function jump(n) {
    if (Number.isSafeInteger(n)&&n>=1&&n<=code.length) open(id,n)
  }
  function toggleFile() {
    focusLine.current=!full
    setFull(!full)
  }
  function lineKey(e,n) {
    const target={ArrowDown:n+1,ArrowUp:n-1,Home:1,End:code.length}[e.key]
    if (!Number.isSafeInteger(target) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    if(target>=1&&target<=code.length&&target!==line){focusLine.current=true;jump(target)}
  }
  useLayoutEffect(()=>{
    const row=anchor.current,box=scroll.current
    if (!row||!box) {focusLine.current=false;return}
    if(full) box.scrollTop=row.offsetTop-(box.clientHeight-row.offsetHeight)/2
    if(focusLine.current) row.querySelector('button')?.focus({preventScroll:true})
    focusLine.current=false
  },[id,line,full])
  const slash=id.lastIndexOf('/')+1
  return <div className="source-view" data-mode={full?'full':'peek'}>
    <header className="source-heading">
      <FileCode2 aria-hidden="true" className="source-file-icon"/>
      <h3 title={id} tabIndex={-1}><span>{id.slice(0,slash)}</span>{id.slice(slash)}</h3>
      {navigation&&<div className="source-nav">{navigation}</div>}
    </header>
    {code.length>0&&!line&&<p className="source-notice">That line is not in this file.</p>}
    {full&&code.length>0&&<SourceJump line={line} total={code.length} symbols={file?.symbols} jump={jump}/>}
    {code.length>0?<div id={codeId} className="source-code" ref={scroll} tabIndex={0} role="region" aria-label="Source lines">
      {full&&start>0&&<button className="more" onClick={()=>jump(Math.max(1,start-124))}>Earlier lines</button>}
      {code.slice(start,end).map((s,i)=>{
        const n=start+i+1,selected=n===line
        return <div key={n} ref={selected?anchor:null} className={selected?'current':''} onClick={()=>{
          if (!window.getSelection()?.toString()) jump(n)
        }}>
          <button type="button" aria-label={'Select line '+n} aria-current={selected?'location':undefined} tabIndex={selected||(!line&&i===0)?0:-1}
            onKeyDown={e=>lineKey(e,n)} onClick={e=>{e.stopPropagation();jump(n)}}>{n}</button><code>{colors?.[n-1]?.map(([tone,value],index)=>tone?
            <span key={index} className={'source-token-'+tone}>{value}</span>:value)??s}</code>
        </div>
      })}
      {full&&end<code.length&&<button className="more" onClick={()=>jump(Math.min(code.length,end+125))}>Later lines</button>}
    </div>:<p id={codeId} className="source-empty">This file is empty.</p>}
    <div className="source-toggle-row">
      <button className="source-toggle" type="button" aria-controls={codeId} aria-expanded={full} onClick={toggleFile}>
        {full?'Back to excerpt':'Open full file'}{full?<ChevronUp aria-hidden="true"/>:<ChevronDown aria-hidden="true"/>}
      </button>
    </div>
    {full&&<SourceActions {...{repo,id,line,open,...actions}}/>}
  </div>
}
