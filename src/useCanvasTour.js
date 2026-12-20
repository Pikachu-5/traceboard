import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {lessonCues,narrate} from './lesson.js'
import {frameMentorInk,layoutMentorInk,planMentorCue} from './mentorInkLayout.js'
import {initialCamera} from './board.js'
import {layerName} from './workspace.js'
import {actionTargets,blankOverlay,frameTargets,projectAction,validateActionPlan} from './canvasActions.js'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const delay = action => !action?0:Math.max(action.type==='trace'?500+Math.min(8,action.ids.length)*165:730,
  Math.min(4200,(action.text?.length||0)*35))

// Keep animation work off React's render path: only the final (or interrupted)
// camera is checkpointed. A pointer-down always takes control immediately.
export function useBoardCamera(svg,raw,pose,dispatch) {
  const motion=useRef(null)
  const set=next=>dispatch({type:'camera',camera:{view:pose.view,
    x:Math.max(-200000,Math.min(200000,next.x)),y:Math.max(-200000,Math.min(200000,next.y)),
    k:Math.max(.001,Math.min(16,next.k))}})
  function freeze(commit=true) {
    const moving=motion.current
    if (!moving) return pose
    cancelAnimationFrame(moving.frame)
    motion.current=null
    if (commit) set(moving.pose)
    return moving.pose
  }
  useLayoutEffect(()=>()=>freeze(false),[raw])
  function fly(next) {
    const from=freeze(false),el=svg.current
    if (!el||!raw||reduced()||document.hidden) {set(next);return}
    const start=performance.now()
    const current=motion.current={pose:from}
    const tick=now=>{
      if (motion.current!==current) return
      const t=Math.max(0,Math.min(1,(now-start)/360))
      // Interpolate the visible rectangle (not its reciprocal zoom), so the
      // focal point never drifts off the screen in the middle of a zoom.
      const f=1-(1-t)**3
      const x=from.x+(next.x-from.x)*f,y=from.y+(next.y-from.y)*f
      const k=1/((1-f)/from.k+f/next.k)
      current.pose={x,y,k,view:pose.view}
      el.setAttribute('viewBox',[x,y,raw.width/k,raw.height/k].join(' '))
      if (t<1) current.frame=requestAnimationFrame(tick)
      else {motion.current=null;set(next)}
    }
    current.frame=requestAnimationFrame(tick)
  }
  return {set,fly,freeze,viewport:()=>svg.current?.getBoundingClientRect()}
}

// The guide never writes to the ink or pin arrays. Its undo stack stores
// poses and visual overlays only; user edits made during a tour survive.
export function useCanvasTour({
  repo,actionPlan,lesson,speaker,canvas,restored,dispatch,controls,openSource,onCancelPlan,
  cursor,inspectorTab,onRestoreView
}) {
  const [guide,update]=useState(null),[error,warn]=useState('')
  const [following,follow]=useState(true)
  const history=useRef([]), timer=useRef(), generation=useRef(0)
  const {layer}=canvas
  const latest=useRef(null)
  function halt(commit=true) {
    generation.current++
    clearTimeout(timer.current)
    return controls.freeze(commit)
  }
  function stop(notify=true) {
    halt()
    update(g=>g?{...g,playing:false,frozen:true}:g)
    if (notify) onCancelPlan?.()
  }
  function free() {
    const current=controls.freeze()
    if (guide&&following) follow(false)
    return current
  }
  function goBack(previous) {
    if (!previous) return
    onRestoreView?.(previous.cursor)
    dispatch({type:'layer',layer:previous.layer,camera:previous.pose})
  }
  function undo(notify=true) {
    halt(false)
    const previous=history.current.pop()
    goBack(previous)
    if (!previous?.guide) follow(true)
    update(previous?.guide||null)
    warn('')
    if (notify) onCancelPlan?.()
  }
  function begin(value,replay=false) {
    let plan
    try {plan=validateActionPlan(repo,value)}
    catch (e) {stop(false);warn(e.message);return}
    if (!replay&&plan.actions.length===1&&plan.actions[0].type==='restore'&&history.current.length) {
      undo(false)
      return
    }
    const here=halt()
    warn('')
    if (!replay) {
      history.current=[...history.current.slice(-9),{
        layer,pose:here,cursor:{...cursor,tab:inspectorTab},guide:guide?{...guide,playing:false,frozen:true}:null
      }]
    }
    const targets=[...new Set(plan.actions.flatMap(actionTargets))].slice(0,12)
    if(!replay&&lesson)follow(true)
    const cues=replay?guide.cues:lessonCues(plan.actions,lesson?.steps)
    const cueSteps=replay?guide.cueSteps:lesson?.steps
    update({plan,cues,cueSteps,mentor:replay?guide.mentor:!!lesson?.mentor,index:-1,overlay:blankOverlay(),targets:following||lesson?targets:[],playing:true})
  }
  function advance(manual=false) {
    if (!guide||guide.index>=guide.plan.actions.length-1) return
    halt()
    const index=guide.index+1, action=guide.plan.actions[index]
    const {type,id,line}=action
    const ids=actionTargets(action)
    let targets=guide.targets
    let overlay=projectAction(guide.overlay,action)
    const note=planMentorCue(guide,index)
    if (note) overlay=projectAction(overlay,note)
    if (following) {
      if (ids.some(x=>!targets.includes(x))) targets=[...new Set([...ids,...targets])].slice(0,12)
      if (type==='switchView'||type==='compare') {
        const view=type==='compare'?'compare':action.view
        dispatch({type:'layer',layer:layerName(),camera:initialCamera(view)})
      } else if (type==='expand') {
        dispatch({type:'layer',layer:layerName(id)})
      } else if (type==='collapse') {
        targets=[]
        dispatch({type:'layer',layer:layerName()})
      } else if (type==='restore') {
        targets=history.current.at(-1)?.guide?.targets||[]
        goBack(history.current.at(-1))
      } else if (layer!==layerName() && ids.some(path=>!latest.current.graph?.nodes.some(n=>n.id===path))) {
        dispatch({type:'layer',layer:layerName()})
      }
      if (type==='openSource') openSource(id,line)
    }
    update({...guide,index,action,targets,overlay,playing:!manual,immediate:false,frozen:false})
  }
  function resume() {
    if (!guide) return
    if (guide.index===guide.plan.actions.length-1) begin(guide.plan,true)
    else update({...guide,playing:true,immediate:true})
  }
  function toggle() {
    if (following) free()
    else {
      follow(true)
      const action=guide?.action
      if (action?.type==='switchView'||action?.type==='compare') {
        dispatch({type:'layer',layer:layerName(),camera:initialCamera(action.view||'compare')})
      } else if (action?.type==='expand') dispatch({type:'layer',layer:layerName(action.id)})
      else if (action?.type==='collapse') dispatch({type:'layer',layer:layerName()})
      else if (action?.type==='openSource') openSource(action.id,action.line)
      if (guide) update({...guide,frozen:false,targets:[...new Set([
        ...actionTargets(guide.action),...guide.plan.actions.flatMap(actionTargets)
      ])].slice(0,12)})
    }
  }
  useLayoutEffect(()=>{
    if (actionPlan) begin(actionPlan)
    else if (guide) stop(false)
  },[actionPlan,repo.revision,repo.commit])
  useLayoutEffect(()=>{
    function clear() {
      halt()
      history.current=[]
      warn('')
      update(null)
    }
    window.addEventListener('traceboard:clear-guide',clear)
    return ()=>window.removeEventListener('traceboard:clear-guide',clear)
  })
  useLayoutEffect(()=>{
    if (!restored) return
    halt(false)
    history.current=[]
    warn('')
    update(null)
  },[restored])
  useEffect(()=>{
    function key(e) {
      if (guide?.playing&&e.key==='Escape'&&!document.querySelector('dialog[open],.workspace-tool-menu:popover-open')) stop()
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  return {guide,speaker,speechError:message=>warn(message||'Device narration unavailable. Check your installed voices or read the captions.'),following,free,toggle,undo,stop,advance,resume,error,
    dismiss:()=>warn(''),latest,timer,generation}
}

// Wait for the exact projection (possibly asynchronous ELK work) before
// moving the camera or advancing. Never let an outdated timer apply a step.
export function useTourTiming(tour,graph,ready,controls) {
  const {guide,following,timer,generation,latest}=tour
  latest.current={...tour,graph}
  useEffect(()=>{
    if (!guide?.playing||!ready) return
    const generationAtStart=generation.current
    const last=guide.index===guide.plan.actions.length-1
    const cue=guide.cues[guide.index]
    let elapsed=false,spoken=!tour.speaker||!cue||guide.immediate
    function proceed(){
      if (!elapsed||!spoken||generationAtStart!==generation.current) return
      if (last) latest.current.stop(false)
      else latest.current.advance()
    }
    const cancel=spoken?null:(tour.speaker===true?narrate:tour.speaker)(cue,()=>{spoken=true;proceed()},tour.speechError)
    const reading=cue?Math.min(8000,1000+cue.length*32):0
    timer.current=setTimeout(()=>{elapsed=true;proceed()},guide.immediate?0:Math.max(delay(guide.action),reading))
    return ()=>{clearTimeout(timer.current);cancel?.()}
  },[guide,ready,tour.speaker])
  useLayoutEffect(()=>{
    if (!guide?.action||!following||!ready||guide.immediate||guide.frozen) return
    const targets=actionTargets(guide.action)
    if (!targets.length||guide.action.type==='dim') return
    // A hub highlight introduces the surrounding files. Zoom in to trace the
    // connection, then show the whole neighborhood on the closing highlight.
    const overview=guide.action.type==='highlight'&&graph.nodes.some(n=>n.kind==='hub'&&targets.includes(n.id))
      &&!graph.nodes.some(n=>n.pinned)
    const ink=layoutMentorInk(graph.nodes,guide.overlay).filter(item=>targets.includes(item.id))
    // Frame both a real file and its explanatory ink, including at phone sizes.
    const scene=ink.length?{...graph,nodes:[...graph.nodes,...ink]}:graph
    const next=ink.length&&frameMentorInk(scene,targets,controls.viewport()) || (overview?initialCamera():frameTargets(scene,targets,guide.action.type==='connect'?245:144))
    if (next) controls.fly(next)
  },[guide?.action,following,ready,graph?.layoutKey])
}
