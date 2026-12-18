import React from 'react'
import {BookOpen,ChevronDown,CircleHelp,FileCode2,FolderOpen,GitBranch,SlidersHorizontal} from 'lucide-react'
import {BoardBrand} from './BoardBrand.jsx'
import {WatchBadge} from './SourcePickers.jsx'
import './native-workspace.css'

export function NativeHeader({repo,busy,covered,post,openDialog,openHelp,browse,onTools,onNotebook,left,notebook}) {
  return <header className="native-top top">
    <BoardBrand/>
    <span className="native-divider" aria-hidden="true"/>
    <button className="native-repo" onClick={openDialog} disabled={!!busy} aria-label="Open repo" title={'Open repository: '+repo.name}>
      <GitBranch aria-hidden="true"/><span>{repo.name}</span><ChevronDown aria-hidden="true"/>
    </button>
    {repo.hosted&&repo.capabilities?.githubSync&&<WatchBadge {...{repo,post,covered}}/>}
    <div className="spacer"/>
    <button onClick={()=>browse(!left)} aria-pressed={left} title="Browse files (Ctrl+K)" aria-label="Browse files"><FolderOpen/><span>Files</span></button>
    <button onClick={onNotebook} aria-pressed={notebook} title="Project notebook" aria-label="Project notebook"><BookOpen/><span>Notebook</span></button>
    <button className="native-tools" onClick={onTools} aria-label="Explore repo" title="Explore repo: advanced tools"><SlidersHorizontal/><span>Tools</span></button>
    <button onClick={openHelp} className="welcome-help" data-welcome-help aria-label="Help: quick tour" title="Help: quick tour"><CircleHelp/></button>
  </header>
}

export function CanvasHeading({repo,focus,inspect}) {
  return <header className="native-board-heading"><h1>Shared canvas</h1>
    <span title={'Indexed files in '+repo.name}>{repo.nodes.length.toLocaleString()} {repo.nodes.length===1?'file':'files'}</span>
    {focus&&<button className="native-focus" type="button" onClick={inspect} aria-label={'Inspect selected source '+focus.id+':'+focus.line} title={focus.id+':'+focus.line}>
      <FileCode2 aria-hidden="true"/><span>{focus.id.split('/').at(-1)}:{focus.line}</span>
    </button>}
  </header>
}
