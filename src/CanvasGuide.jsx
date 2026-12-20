import React from 'react'
import {Focus,Play,RotateCcw,SkipForward,Square,Undo2,X} from 'lucide-react'
import {MentorInk} from './MentorInk.jsx'
import {leaf} from './workspace.js'
import {center} from './board.js'

function describe(a) {
  if (!a) return 'Preparing the walkthrough'
  if (a.text) return a.text
  switch (a.type) {
    case 'switchView': return 'View: '+a.view
    case 'compare': return 'Compare the proposal with indexed source'
    case 'collapse': return 'Back to the overview'
    case 'restore': return 'Return to the previous board'
    case 'connect': return 'Proposed: '+leaf(a.source)+' → '+leaf(a.target)
    case 'openSource': return leaf(a.id)+' · line '+a.line
    case 'trace': return 'Static path: '+a.ids.map(leaf).join(' · ')
    case 'highlight': return 'Highlighting '+a.ids.map(leaf).join(', ')
    case 'dim': return 'Dimming '+a.ids.map(leaf).join(', ')
    case 'expand': return 'Dependencies near '+leaf(a.id)
    case 'circle': return 'Look at '+leaf(a.id)
    default: return 'Focus on '+leaf(a.id)
  }
}

export function CanvasGuide({tour,ready}) {
  const {guide,following,stop,resume,advance,undo,toggle,error,dismiss}=tour
  if (!guide&&!error) return null
  const last=guide&&guide.index===guide.plan.actions.length-1
  const caption=guide?.cues[guide.index]||describe(guide?.action)
  const playback=guide?.playing?'Stop':last?'Replay':'Resume'
  const Icon=guide?.playing?Square:last?RotateCcw:Play
  return <>
    {error&&<div className="guide-error" role="alert">{error}
      <button aria-label="Dismiss walkthrough error" onClick={dismiss}><X/></button>
    </div>}
    {guide&&<div className={guide.mentor?"guide mentor-guide":"guide"} role="group" aria-label="Canvas walkthrough">
      <div className="guide-summary">
        <strong aria-label="Action number">{Math.max(0,guide.index+1)} / {guide.plan.actions.length}</strong>
        <span key={guide.index} className="guide-caption" role="status" aria-atomic="true" title={caption}>{caption}</span>
      </div>
      <div className="guide-actions">
        <button aria-label="Follow path" aria-pressed={following} onClick={toggle}
          title={following?'Pause automatic camera movement':'Return to the current step'}>
          <Focus/>{following?'Follow path':'Free view'}
        </button>
        <button aria-label={playback+' walkthrough'} title={playback+' walkthrough'+(guide.playing?' (Esc)':'')}
          onClick={()=>guide.playing?stop():resume()}><Icon/>{playback}</button>
        <button aria-label="Next action" title="Next action" disabled={!ready||last}
          onClick={()=>advance(true)}><SkipForward/></button>
        <button aria-label="Undo canvas turn" title="Undo canvas turn and restore the previous view" onClick={undo}>
          <Undo2/><span>Undo turn</span>
        </button>
      </div>
    </div>}
  </>
}

export function traceIndex(ids,link) {
  const from=link.anchor||link.source,to=link.targetId||link.target
  const i=ids.indexOf(from),j=ids.indexOf(to)
  return i!==-1&&j!==-1&&Math.abs(i-j)===1?Math.min(i,j):-1
}

// Route a proposed wire beside the indexed boxes. Try both sides and
// penalize any path through another box, especially a label collision.
function connection(a,b,nodes) {
  const [x,y]=center(a),[u,v]=center(b)
  const vertical=Math.abs(v-y)>Math.abs(u-x)
  const orient=([s,t])=>vertical?[s,t]:[t,s]
  const [x1,y1]=orient([x,y]),[x2,y2]=orient([u,v])
  const half=n=>(vertical?n.width:n.height)/2+6
  const candidates=[-1,1].flatMap(side=>[0,48,92].map(extra=>{
    const start=x1+side*half(a),end=x2+side*half(b)
    const lane=(side===1?Math.max(start,end):Math.min(start,end))+side*((vertical?56:32)+extra)
    const points=[[start,y1],[lane,y1],[lane,y2],[end,y2]].map(orient)
    const [cx,cy]=orient([lane,(y1+y2)/2])
    let score=extra
    for (const n of nodes) {
      const overlaps=(left,top,right,bottom)=>left<n.x+n.width&&right>n.x&&top<n.y+n.height&&bottom>n.y
      if (overlaps(cx-48,cy-17,cx+48,cy+17)) score+=1000
      if (n===a||n===b) continue
      for (let i=1;i<points.length;i++) {
        const [ax,ay]=points[i-1], [bx,by]=points[i]
        if (overlaps(Math.min(ax,bx)-6,Math.min(ay,by)-6,Math.max(ax,bx)+6,Math.max(ay,by)+6)) score+=125
      }
    }
    return {score,path:'M'+points.join(' L'),x:cx,y:cy}
  }))
  return candidates.sort((a,b)=>a.score-b.score)[0]
}

// All SVG decorations are non-interactive and labelled. Indexed nodes remain
// the hit targets, even when a proposed link overlaps a real import.
export function GuideOverlay({overlay,nodes}) {
  if (!overlay) return null
  const lookup=new Map()
  for (const n of nodes) {
    if (!n.count) lookup.set(n.id,n)
    else for (const id of n.members||[]) lookup.set(id,n)
  }
  return <g className="guide-overlay" pointerEvents="none">
    {overlay.connections.map(({source,target,text})=>{
      const a=lookup.get(source),b=lookup.get(target)
      if (!a||!b||a===b) return null
      const {path,x,y}=connection(a,b,nodes)
      return <g className="ai-proposal" key={JSON.stringify([source,target])}>
        <title>Proposal only: {text||source+' → '+target}</title>
        <path d={path} stroke="#fcfffc" strokeWidth="6" strokeLinejoin="round" fill="none"/>
        <path d={path} stroke="#11624d" strokeDasharray="8 5" strokeWidth="3" strokeLinejoin="round" fill="none" markerEnd="url(#proposed-arrow)"/>
        <rect x={x-41} y={y-11} rx="6" width="82" height="22" fill="#d6f7e8" stroke="#11624d" strokeDasharray="4 2"/>
        <text x={x} y={y+4} fontSize="12" fontWeight="650" fill="#104d3d">Proposed</text>
      </g>
    })}
    {overlay.circles.map(id=>{
      const n=lookup.get(id)
      return n&&<ellipse className="ai-circle" key={id} cx={n.x+n.width/2} cy={n.y+n.height/2}
        rx={n.width*.54+8} ry={n.height/2+11} stroke="#ffbe88" strokeWidth="3" fill="none" pathLength="1"/>
    })}
    <MentorInk nodes={nodes} overlay={overlay}/>
    {overlay.notes.filter(note=>!overlay.writings?.some(w=>w.id===note.id)).map(({id,text})=>{
      const n=lookup.get(id)
      if (!n) return null
      const width=n.width+12,limit=Math.max(9,Math.floor((width-12)/6.1))
      const short=text.length>limit?text.slice(0,limit-1).toWellFormed()+'…':text
      return <g key={id} className="ai-note" transform={'translate('+(n.x-6)+' '+(n.y+n.height+6)+')'}>
        <title>{id}: {text}</title>
        <rect width={width} height="21" rx="4" fill="#493a50" stroke="#ae91b4"/>
        <text x={width/2} y="14.5" fontSize="12" fontWeight="600" fill="#fff3df">{short}</text>
      </g>
    })}
  </g>
}
