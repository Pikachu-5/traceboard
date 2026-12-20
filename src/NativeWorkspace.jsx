import React,{useEffect,useId,useRef,useState} from 'react'
import {ArrowUpRight,ChevronDown,CircleHelp,Maximize2,Minimize2,RefreshCw,SlidersHorizontal} from 'lucide-react'
import WarmTooltip from './micro/WarmTooltip.jsx'
import {WinterSettings} from './Winter.jsx'
import {BoardBrand} from './BoardBrand.jsx'
import {WatchBadge} from './SourcePickers.jsx'
import {Glyph} from './art/Icons.jsx'
import './native-workspace.css'

export function NativeHeader({repo,busy,covered,post,openDialog,openHelp,browse,onHandoff,left,refresh,toolsSlot,revealing=false}) {
  const judge=repo.capabilities?.judgeGuest===true
  const toolsId=useId(),menu=useRef(null),trigger=useRef(null)
  const [expanded,setExpanded]=useState(false)
  useEffect(()=>{
    const panel=menu.current
    const header=panel.parentElement
    // Listen before the native "toggle" event. Fast keyboard navigation
    // can leave a newly opened popover before that queued event is delivered.
    function leavePanel(e){
      if(!panel.matches(':popover-open'))return
      const toggle=trigger.current,from=e.target,to=e.relatedTarget
      if((from===toggle||panel.contains(from))&&to instanceof Node&&to!==toggle&&!panel.contains(to))panel.hidePopover()
    }
    header.addEventListener('focusout',leavePanel)
    return ()=>header.removeEventListener('focusout',leavePanel)
  },[])
  function leave(action){
    menu.current?.hidePopover()
    trigger.current?.focus({preventScroll:true})
    action()
  }
  return <header className="native-top top tb-arrival-content" aria-label="Workspace" inert={revealing}>
    <WarmTooltip/><BoardBrand/><i className="masthead-divider" aria-hidden="true"/>
    <button className="native-repo" onClick={openDialog} disabled={!!busy} aria-label={judge?'Judge workspace options':'Open repo'} title={judge?'Judge workspace options':'Switch repository: '+repo.name}>
      <span>{repo.name}</span><ChevronDown aria-hidden="true"/>
    </button>
    {repo.hosted&&repo.capabilities?.githubSync&&<WatchBadge {...{repo,post,covered}}/>}
    <div className="spacer"/>
    <button className="studio-files" onClick={()=>browse(!left)} aria-pressed={left} title="Browse files (Ctrl+K)" aria-label="Browse files">
      <Glyph name="folder"/><span>Files</span><kbd>Ctrl K</kbd>
    </button>
    <button type="button" ref={trigger} className="workspace-tools-trigger" data-welcome-help aria-label="Workspace tools" aria-expanded={expanded}
      aria-controls={toolsId} popoverTarget={toolsId}><SlidersHorizontal aria-hidden="true"/><span>Tools</span></button>
    <section ref={menu} id={toolsId} popover="auto" aria-label="Workspace tools" className="workspace-tool-menu"
      onToggle={event=>setExpanded(event.currentTarget.matches(':popover-open'))}>
      <div ref={toolsSlot}/>
      <section className="work-tool-group" aria-label="Workspace options">
        <h2>Workspace</h2>
        <WinterSettings inline/>
        {!judge&&<button type="button" disabled={busy||covered} onClick={()=>leave(refresh)} aria-label="Re-index source"><RefreshCw/>Re-index source</button>}
        {!judge&&<button type="button" onClick={()=>leave(openHelp)} aria-label="Help: quick tour"><CircleHelp/>Quick tour</button>}
      </section>
    </section>
    <button className="studio-handoff" onClick={onHandoff} aria-haspopup="dialog" aria-label="Handoff" title="Generate a handoff for the next engineer"><span>Handoff</span><Glyph name="handoff"/></button>
  </header>
}

export function CanvasHeading({focus,inspect,entry,inspectEntry,canvasExpanded,toggleCanvas}) {
  return <header className="native-board-heading">
    <div className="studio-board-title"><h1>Repository map</h1>{entry?<button type="button" onClick={inspectEntry} className="studio-first-source" title={'Inspect '+entry.id+':'+entry.line}>
        <Glyph name="source"/><span>Open</span><code>{entry.id}:{entry.line}</code><ArrowUpRight aria-hidden="true"/>
      </button>:null}</div>
    <div className="studio-board-meta">
      {focus?<button type="button" className="native-focus" onClick={inspect} aria-label={'Inspect selected source '+focus.id+':'+focus.line} title={focus.id+':'+focus.line}>
        <Glyph name="source"/><span>{focus.id.split('/').at(-1)}:{focus.line}</span>
      </button>:null}
      <button type="button" className="studio-expand" aria-pressed={canvasExpanded} onClick={toggleCanvas} aria-label={canvasExpanded?'Restore split view':'Enlarge canvas'} title={canvasExpanded?'Restore split view':'Enlarge canvas'}>{canvasExpanded?<Minimize2/>:<Maximize2/>}</button>
    </div>
  </header>
}
