import React,{useState} from 'react'
import {ArrowUpRight,ChevronDown,CircleHelp,Maximize2,Minimize2,RefreshCw,SlidersHorizontal} from 'lucide-react'
import WarmTooltip from './micro/WarmTooltip.jsx'
import {WinterSettings} from './Winter.jsx'
import {BoardBrand} from './BoardBrand.jsx'
import {WatchBadge} from './SourcePickers.jsx'
import {Glyph} from './art/Icons.jsx'
import './native-workspace.css'

export function NativeHeader({repo,busy,covered,post,openDialog,openHelp,browse,onHandoff,left,refresh}) {
  const judge=repo.capabilities?.judgeGuest===true
  return <header className="native-top top" aria-label="Workspace">
    <WarmTooltip/><BoardBrand/><span className="native-divider" aria-hidden="true">/</span>
    <button className="native-repo" onClick={openDialog} disabled={!!busy} aria-label={judge?'Judge workspace options':'Open repo'} title={judge?'Judge workspace options':'Switch repository: '+repo.name}>
      <Glyph name="repository"/><span>{repo.name}</span><ChevronDown aria-hidden="true"/>
    </button>
    {repo.hosted&&repo.capabilities?.githubSync&&<WatchBadge {...{repo,post,covered}}/>}
    <button className="studio-files" onClick={()=>browse(!left)} aria-pressed={left} title="Browse files (Ctrl+K)" aria-label="Browse files">
      <Glyph name="folder"/><span>Files</span><kbd>Ctrl K</kbd>
    </button>
    <div className="spacer"/>
    {!judge&&<button disabled={busy||covered} title="Re-index source" aria-label="Re-index source" onClick={refresh}><RefreshCw/></button>}
    <WinterSettings/>
    {!judge&&<button title="Quick tour" data-welcome-help aria-label="Help: quick tour" onClick={openHelp}><CircleHelp/></button>}
    <button className="studio-handoff" onClick={onHandoff} aria-haspopup="dialog" aria-label="Handoff" title="Generate a handoff for the next engineer"><Glyph name="handoff"/><span>Handoff</span></button>
  </header>
}

export function CanvasHeading({focus,inspect,entry,inspectEntry,canvasExpanded,toggleCanvas}) {
  return <header className="native-board-heading">
    <div className="studio-board-title"><h1>Repository map</h1>{entry?<button type="button" onClick={inspectEntry} className="studio-first-source" title={'Inspect '+entry.id+':'+entry.line}>
        <Glyph name="start"/><span>Start at</span><code>{entry.id}:{entry.line}</code><ArrowUpRight aria-hidden="true"/>
      </button>:null}</div>
    <div className="studio-board-meta">
      {focus?<button type="button" className="native-focus" onClick={inspect} aria-label={'Inspect selected source '+focus.id+':'+focus.line} title={focus.id+':'+focus.line}>
        <Glyph name="source"/><span>{focus.id.split('/').at(-1)}:{focus.line}</span>
      </button>:null}
      <button type="button" className="studio-expand" aria-pressed={canvasExpanded} onClick={toggleCanvas} aria-label={canvasExpanded?'Restore split view':'Enlarge canvas'} title={canvasExpanded?'Restore split view':'Enlarge canvas'}>{canvasExpanded?<Minimize2/>:<Maximize2/>}</button>
    </div>
  </header>
}


function Shelf({tools}){
  const [expanded,toggle]=useState(false)
  return <div className="studio-tool-shelf" data-expanded={expanded||undefined}>
    {tools}
    <button type="button" className="studio-tool-more" aria-label={expanded?'Fewer drawing tools':'More drawing tools'} title={expanded?'Fewer drawing tools':'More drawing tools'} aria-expanded={expanded} onClick={()=>toggle(x=>!x)}><SlidersHorizontal aria-hidden="true"/></button>
  </div>
}
export const studioTools=tools=><Shelf tools={tools}/>
