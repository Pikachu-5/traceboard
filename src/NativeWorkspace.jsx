import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeftToLine,ArrowUpRight,Check,ChevronDown,CircleHelp,FileCode2,FolderClosed,GitFork,Maximize2,Minimize2,MoreHorizontal,NotebookPen,RefreshCw,SlidersHorizontal} from 'lucide-react'
import {BoardBrand} from './BoardBrand.jsx'
import {WatchBadge} from './SourcePickers.jsx'
import './native-workspace.css'

function Options({exploring,onTools,openHelp,refresh,disabled}) {
  const menu=useRef(null)
  useEffect(()=>{
    const outside=e=>{if(!menu.current?.contains(e.target)&&menu.current)menu.current.open=false}
    const escape=e=>{
      if(e.key==='Escape'&&menu.current?.open){menu.current.open=false;menu.current.querySelector('summary')?.focus();e.stopPropagation()}
    }
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true)
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true)}
  },[])
  function select(act){menu.current.open=false;menu.current.querySelector('summary')?.focus();act()}
  return <details ref={menu} className="studio-options">
    <summary role="button" data-welcome-help aria-label="Workspace options" title="Workspace options"><MoreHorizontal aria-hidden="true"/></summary>
    <div className="studio-options-list">
      <button onClick={()=>select(onTools)} aria-label={exploring?'Shared canvas':'Explore repo'}>{exploring?<ArrowLeftToLine/>:<SlidersHorizontal/>}{exploring?'Back to canvas':'Advanced tools'}</button>
      {exploring&&<button disabled={disabled} onClick={()=>select(refresh)}><RefreshCw/>Re-index source</button>}
      <button onClick={()=>select(openHelp)} data-welcome-help aria-label="Help: quick tour"><CircleHelp/>Quick tour</button>
    </div>
  </details>
}

export function NativeHeader({repo,busy,covered,post,openDialog,openHelp,browse,onTools,onHandoff,left,exploring,refresh}) {
  return <header className="native-top top" aria-label="Workspace">
    <BoardBrand/><span className="native-divider" aria-hidden="true">/</span>
    <button className="native-repo" onClick={openDialog} disabled={!!busy} aria-label="Open repo" title={'Switch repository: '+repo.name}>
      <GitFork aria-hidden="true"/><span>{repo.name}</span><ChevronDown aria-hidden="true"/>
    </button>
    {repo.hosted&&repo.capabilities?.githubSync&&<WatchBadge {...{repo,post,covered}}/>}
    <div className="spacer"/>
    {exploring&&<button className="studio-return" onClick={onTools}><ArrowLeftToLine/>Shared canvas</button>}
    <button className="studio-files" onClick={()=>browse(!left)} aria-pressed={left} title="Browse files (Ctrl+K)" aria-label={exploring?'Explorer':'Browse files'}><FolderClosed/><span>Files</span></button>
    <button className="studio-handoff" onClick={onHandoff} aria-haspopup="dialog" aria-label="Handoff" title="Generate a handoff for the next engineer"><NotebookPen/><span>Handoff</span></button>
    <Options {...{exploring,onTools,openHelp,refresh}} disabled={!!busy}/>
  </header>
}

export function CanvasHeading({repo,focus,inspect,entry,inspectEntry,canvasExpanded,toggleCanvas}) {
  return <header className="native-board-heading">
    <div className="studio-board-title"><h1>{entry?'Your starting point':'Shared canvas'}</h1>{entry?<button type="button" onClick={inspectEntry} className="studio-first-source" title={'Inspect '+entry.id+':'+entry.line}>
        <span>Source</span><code>{entry.id}:{entry.line}</code><ArrowUpRight aria-hidden="true"/>
      </button>:<p>Draw around a file to ask about it.</p>}</div>
    <div className="studio-board-meta">
      {focus?<button type="button" className="native-focus" onClick={inspect} aria-label={'Inspect selected source '+focus.id+':'+focus.line} title={focus.id+':'+focus.line}>
        <FileCode2/><span>{focus.id.split('/').at(-1)}:{focus.line}</span>
      </button>:<span className="studio-indexed" title={'Indexed files in '+repo.name}><Check/>{repo.nodes.length.toLocaleString()} {repo.nodes.length===1?'file':'files'} indexed</span>}
      <button type="button" className="studio-expand" aria-pressed={canvasExpanded} onClick={toggleCanvas} aria-label={canvasExpanded?'Restore split view':'Enlarge canvas'} title={canvasExpanded?'Restore split view':'Enlarge canvas'}>{canvasExpanded?<Minimize2/>:<Maximize2/>}</button>
    </div>
  </header>
}


function Shelf({tools}){
  const [expanded,toggle]=useState(false)
  return <div className="studio-tool-shelf" data-expanded={expanded||undefined}>
    {tools}
    <button type="button" className="studio-tool-more" aria-label={expanded?'Fewer drawing tools':'More drawing tools'} title={expanded?'Fewer drawing tools':'More drawing tools'} aria-expanded={expanded} onClick={()=>toggle(x=>!x)}><MoreHorizontal aria-hidden="true"/></button>
  </div>
}
export const studioTools=tools=><Shelf tools={tools}/>
