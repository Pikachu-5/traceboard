import React,{useState,useEffect,useMemo,useRef} from 'react'
import {createPortal,flushSync} from 'react-dom'
import {ArrowUpRight,CornerUpLeft,Download,Hand,Lasso,Maximize,Minus,MousePointer2,Pencil,Plus,Redo2,Square,Trash2,Type,Undo2,WandSparkles,Waypoints} from 'lucide-react'
import RepoViews from './RepoViews.jsx'
import {HeatOverlay,InsightPanel,InsightToggle,useInsights} from './Insights.jsx'
import {layoutView} from './repoViews.js'
import {frameTargets} from './canvasActions.js'
import {useBoardCamera,useCanvasTour,useTourTiming} from './useCanvasTour.js'
import {CanvasGuide,GuideOverlay,traceIndex} from './CanvasGuide.jsx'
import {download} from './evidence.js'
import {clamp,boxAt,center,place,recognizeSelection,frame,initialCamera,onLayer} from './board.js'
import {layerName,leaf,supports} from './workspace.js'
import Sketch from './Sketch.jsx'
import {useLiveBoard,LiveJoin,LiveOverlay,LiveStatus} from './LiveBoard.jsx'

function route(section) {
  const pts=[section.startPoint,...section.bendPoints||[],section.endPoint]
  let d='M'+pts[0].x+' '+pts[0].y
  function toward(p,q) {
    const k=Math.min(.48,16/(Math.hypot(p.x-q.x,p.y-q.y)||1))
    return (p.x+(q.x-p.x)*k)+' '+(p.y+(q.y-p.y)*k)
  }
  for(let i=1;i<pts.length-1;i++) {
    const p=pts[i]
    d+=' L'+toward(p,pts[i-1])+' Q'+p.x+' '+p.y+' '+toward(p,pts[i+1])
  }
  return d+' L'+pts.at(-1).x+' '+pts.at(-1).y
}

function activate(event,action) {
  if(event.key==='Enter'||event.key===' ') {
    event.preventDefault();event.stopPropagation();action()
  }
}

function Link({edge:e,focus,select,steps,proposal,overlay}) {
  const proposed=proposal?.id===e.source&&proposal?.targetId===e.target
  const active=e.source===focus||e.target===focus
  const index=overlay?traceIndex(overlay.trace,e):-1
  const traced=overlay?index>=0:steps.has(e.source)&&steps.has(e.target)
  const dim=overlay&&(overlay.dim.includes(e.source)||overlay.dim.includes(e.target))
  const shade=proposed?(proposal.operation==='remove'?'#ff867d':'#97e0bc'):traced?'#fff2b6':active?'#ffdfab':
    e.rail==='in'?'#c2a3db':e.rail==='out'?'#ffb187':e.secondary?'#df9a9e':'#c7adc0'
  const l=e.labels[0],action=()=>select(e)
  const label=proposed?(proposal.operation==='remove'?'Remove?':'Insert step?'):e.text
  const width=proposed?86:l?.width
  return <g transform={'translate('+e.offset.x+' '+e.offset.y+')'} onClick={action} onKeyDown={ev=>activate(ev,action)}
    role="button" className={'wire'+(index>=0?' ai-trace':'')+(dim?' ai-dim':'')} tabIndex={0} aria-label={e.source+' to '+e.target}>
    <title>{e.anchor||e.source}:{e.line} to {e.targetId||e.target}{proposed?'. Proposal only: '+(proposal.alternative||proposal.title):''}</title>
    {e.sections?.map((s,i)=><g key={s.id||i}>
      <path d={route(s)} fill="none" stroke="transparent" strokeWidth="17"/>
      <path d={route(s)} fill="none" stroke={shade} strokeWidth={proposed||traced?3.5:active?3:e.rail?2.1:1.7}
        strokeDasharray={proposed?'9 4':e.kind==='inferred'?'6 4':undefined} markerEnd={e.rail?'url(#rail-'+e.rail+')':'url(#arrow)'}/>
      {index>=0&&!proposed&&<path key={overlay.trace.join('|')} className="trace-ink" pathLength="1"
        d={route(s)} stroke={shade} strokeWidth="4" fill="none" pointerEvents="none"
        style={{animationDelay:index*150+'ms'}}/>}
    </g>)}
    {Number.isFinite(l?.x)&&<g transform={'translate('+(l.x+(l.width-width)/2)+' '+l.y+')'}>
      <rect width={width} height={l.height} rx="4" fill={proposed?'#4f3e2e':'#2a2138'}/>
      <text x={width/2} y="13" fontSize="12" fontWeight="600" fill={shade}>{label}</text>
    </g>}
  </g>
}

function Box({node:n,focus,open,expand,selected,step,proposed,overlay}) {
  const [,stroke]=n.color
  const hub=n.kind==='hub'
  const icon=n.count?'M1 4h7l2 2h9v11H1Z':n.role==='test'||n.group==='Tests'
    ?'M7 2h6M8 2v6L3 16q-1 2 2 2h10q3 0 2-2l-5-8V2M6 12h8'
    :'M7 5 2 10l5 5m6-10 5 5-5 5M12 3 8 17'
  const limit=Math.max(10,Math.floor((n.width-64)/7.45))
  const suffix=n.name.match(/(?:\.(?:test|spec))?\.[a-z0-9]{1,5}$/i)?.[0]||''
  const end=suffix.length+4<limit?suffix:''
  const title=n.name.length>limit?n.name.slice(0,limit-end.length-1).replace(/\.$/,'').toWellFormed()+'…'+end:n.name
  const fitTitle=title.length*(hub?9.8:8.8)>n.width-66||/[MW@]{4}/.test(title)
  const current=overlay?.focus===n.id&&!n.count
  const emphasis=overlay?.highlight.includes(n.id)
  const dim=overlay?.dim.includes(n.id)
  const active=(n.id===focus&&!n.count&&!overlay?.focus)||current||emphasis
  const action=()=>n.count?expand(n.id):open(n.id)
  const outline=proposed?'#97e0bc':active||selected||step?'#ffe2b0':hub?'#e8a277':'#806e82'
  const details=n.count?n.count+(n.count===1?' file':' files'):n.lines.toLocaleString('en-US')+(n.lines===1?' line':' lines')
  const metadata=n.count||hub||active||selected
  const directory=n.id.split('/').slice(0,-1).join('/')
  const hubDetail=hub&&directory?directory:details
  return <g transform={'translate('+n.x+' '+n.y+')'} role="button" tabIndex={0} aria-label={n.id} onClick={action}
    aria-keyshortcuts={n.count?undefined:'B A Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown'}
    onKeyDown={ev=>activate(ev,action)} className={'box'+(current?' ai-focus':'')+(emphasis?' ai-highlight':'')+(dim?' ai-dim':'')}>
    <title>{n.id}{n.role?' ('+n.role+')':''}{'. '+details}{n.symbols?.length?', '+n.symbols.length+(n.symbols.length===1?' symbol':' symbols'):''}{n.pinned?'. Manually positioned':''}</title>
    <rect y="2" width={n.width} height={n.height} rx="9" fill="#16111c" opacity=".32"/>
    <rect width={n.width} height={n.height} rx="9" fill={hub?'#413139':active||selected?'#493641':'#2c2635'} stroke={outline} strokeWidth={active||selected||step||proposed?3:hub?2:1.25}/>
    {hub&&<path d={'M2 13V'+(n.height-13)} stroke="#ffbc8b" strokeWidth="4" strokeLinecap="round"/>}
    <g transform={'translate(17 '+(n.height/2-10)+')'}>
      <path d={icon} stroke={hub?'#ffbc8b':stroke} fill="none" strokeLinejoin="round" strokeLinecap="round" strokeWidth="1.8"/>
    </g>
    <g textAnchor="start">
      <text x="47" y={n.height/2+(metadata?-3:5)} fontWeight={hub?710:620} fontSize={hub?18:16} textLength={fitTitle?n.width-61:undefined} lengthAdjust="spacingAndGlyphs" fill="#fff5ea">{title}</text>
      {!!metadata&&<text x="47" y={n.height/2+17} fontSize="13" fill={hub?'#ffcfab':'#d2c9d3'}>{hubDetail.length>26?'…'+hubDetail.slice(-25):hubDetail}</text>}
    </g>
    {(step||proposed)&&<g className="step-pin">
      <rect x={n.width-16} y="-11" width="24" height="24" rx="6" fill={outline} stroke="white" strokeWidth="2"/>
      <text x={n.width-4} y="5" fontSize="13" fontWeight="700" fill="#21192b">{step||'?'}</text>
    </g>}
    {current&&<rect x="-5" y="-5" width={n.width+10} height={n.height+10} rx="9" fill="none"
      stroke="#ffc497" strokeWidth="2" pointerEvents="none"/>}
    {n.pinned&&<path d="M6 6h9l-9 9Z" fill={outline}/>}
  </g>
}

function ChooseConnection({choices,onChoose}) {
  const dialog=useRef(null)
  useEffect(()=>{
    const el=dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  function choose(edge){dialog.current.close();onChoose(edge)}
  return <dialog ref={dialog} className="modal" aria-label="Choose a connection" onCancel={()=>onChoose(null)}>
    <h2>Which connection?</h2>
    <p>The mark touches several links. Choose the one your question is about.</p>
    {choices.map((e,i)=><button key={i} onClick={()=>choose(e)}>
      {e.source}:{e.line} → {e.target} ({e.kind==='inferred'?'inferred':e.kind||'static'})
    </button>)}
    <button className="secondary" onClick={()=>choose(null)}>Cancel</button>
  </dialog>
}

function Mark({mark:m}) {
  const [x,y]=m.points[0],[tx,ty]=m.points.at(-1),lasso=m.type==='lasso'
  const attrs={stroke:lasso?'#ffc497':'#ff7756',strokeWidth:3.5,strokeLinecap:'round',strokeLinejoin:'round',fill:'none',pointerEvents:'none'}
  if (m.type==='label')return <text x={x} y={y} fill="#812712" fontSize="17" stroke="#fff8f0" strokeWidth="5" paintOrder="stroke" fontWeight="650" pointerEvents="none">{m.text}</text>
  if (m.type==='box')return <rect {...attrs} x={Math.min(x,tx)} y={Math.min(y,ty)} width={Math.abs(tx-x)} height={Math.abs(ty-y)} rx="6"/>
  return <polyline {...attrs} points={m.points.join(' ')} strokeDasharray={lasso?'6 5':undefined} markerEnd={m.type==='arrow'?'url(#inkarrow)':undefined}/>
}

// A live stroke changes at pointer frequency. Keep its preview local so it
// doesn't reconcile every repository node, wire and toolbar while drawing.
function DraftMark({handle}) {
  const [mark,setMark]=useState(null)
  React.useImperativeHandle(handle,()=>setMark,[])
  return mark?<Mark mark={mark}/>:null
}

const toolset=[
  ['inspect','Select or move files',MousePointer2],['hand','Pan',Hand],['lasso','Lasso files or a connection',Lasso],
  ['pen','Draw',Pencil],['box','Draw box',Square],['arrow','Draw arrow',ArrowUpRight],['label','Add text',Type]
]

export default function Diagram({
  shelf,insightRuns,
  repo,cursor,open,post,chooseEdge,board,dispatch,setSelection,selection,steps,proposal,plan,
  actionPlan,lesson,speaker,speakingFocus,onCancelPlan,onOpenSource=open,onSketch,onInkTarget,toolsSlot,inspectorTab,onRestoreView
}) {
  const [raw,setRaw]=useState(null),[error,setError]=useState('')
  const [tool,choose]=useState('inspect'),[pin,movePin]=useState(null)
  const draft=useRef(null)
  function preview(mark) {
    // The gesture accumulates points in place; React needs an immutable frame.
    const frame=mark?{...mark,points:mark.points.slice()}:null
    // Continuous pointer events may otherwise be deferred past this paint.
    // Only the transient Mark updates synchronously, never the stored board.
    if(frame?.points.length>1)flushSync(()=>draft.current?.(frame))
    else draft.current?.(frame)
  }
  const [choices,setChoices]=useState(null),[arrowStart,startArrow]=useState(null)
  const [label,setLabel]=useState(''),[sketch,showSketch]=useState(false),[hint,setHint]=useState('')
  const focus=cursor.id,{canvas}=board,layer=canvas.layer
  const view=canvas.camera||initialCamera(),mode=view.view
  const [pivot,scope]=useMemo(()=>JSON.parse(layer),[layer])
  const pins=useMemo(()=>canvas.pins.filter(p=>onLayer(canvas,p)),[canvas.pins,layer,mode])
  const ink=useMemo(()=>canvas.marks.filter(m=>onLayer(canvas,m)),[canvas.marks,layer,mode])
  const ref=useRef(),drag=useRef(null),moved=useRef(false),touches=useRef(new Map())
  const autoCursor=useRef(null),cameras=useRef(new Map()),cursorRestoration=useRef(board.restored)
  const controls=useBoardCamera(ref,raw,view,dispatch),{set}=controls
  const tour=useCanvasTour({
    repo,actionPlan,lesson,speaker,canvas,restored:board.restored,dispatch,controls,onCancelPlan,
    cursor,inspectorTab,
    openSource:(id,line)=>{autoCursor.current={id,line};onOpenSource(id,line)},
    onRestoreView:here=>{autoCursor.current=here;onRestoreView?.(here)}
  })
  const guide=tour.guide,overlay=guide?.overlay
  const targets=guide?.targets
  const contextual=['flow','sequence','impact','compare'].includes(mode)
  const focusId=contextual?focus:null
  const visualSteps=contextual?steps:null
  const alternative=['impact','compare'].includes(mode)?proposal:null
  // Only the proposed route changes layout. Editing prose or test choices
  // must not tear down the SVG and enqueue another ELK job per keystroke.
  const {id:site,line,operation,targetId,revision,commit}=alternative||{}
  const routeProposal=useMemo(()=>site?{id:site,line,operation,targetId,revision,commit}:null,
    [site,line,operation,targetId,revision,commit])
  const portraitQuery='(max-width:660px) and (orientation:portrait)'
  // Shared ink uses graph coordinates across devices. A hosted revision must
  // start with the same geometry on a phone and a desktop. Local unmarked
  // boards can reflow until a drawing or a walkthrough needs stable positions.
  const [compact,setCompact]=useState(()=>!repo.hosted&&matchMedia(portraitQuery).matches)
  const locked=!!(canvas.pins.length||canvas.marks.length||board.past.length||board.future.length||guide||repo.hosted)
  useEffect(()=>{
    if(locked)return
    const media=matchMedia(portraitQuery)
    function adapt(){
      if(drag.current||media.matches===compact)return
      cameras.current.clear()
      setCompact(media.matches)
      dispatch({type:'camera',camera:initialCamera(mode)})
    }
    adapt()
    media.addEventListener('change',adapt)
    return ()=>media.removeEventListener('change',adapt)
  },[locked,compact,mode,dispatch])
  const layoutKey=useMemo(()=>({repo,layer,mode,targets,focusId,visualSteps,routeProposal,compact}),
    [repo,layer,mode,targets,focusId,visualSteps,routeProposal,compact])
  const [showCross,setShowCross]=useState(false)
  const extra=raw?.links.filter(e=>e.secondary).length||0
  const graph=useMemo(()=>{
    if(!raw)return null
    const skipped=extra&&!showCross?raw.links.filter(e=>e.secondary&&
      !(targets?.includes(e.source)&&targets.includes(e.target))):[]
    const visible=skipped.length?{...raw,links:raw.links.filter(e=>!skipped.includes(e)),
      presentation:{...raw.presentation,hiddenLinks:raw.presentation.hiddenLinks+skipped.length}}:raw
    return place(visible,pin?[...pins,pin]:pins)
  },[raw,pins,pin,extra,showCross,targets])
  const insights=useInsights(repo,graph,insightRuns)
  const ready=graph?.layoutKey===layoutKey
  const live=useLiveBoard({repo,post,mode,point,view,set,cursor,open,
    overview:()=>{tour.free();dispatch({type:'layer',layer:layerName(),camera:initialCamera()})},
    graph:ready&&!pin?graph:null,
    onUse:()=>{tour.free();resetGesture();choose('inspect');showSketch(false)}})
  useTourTiming(tour,graph,ready,controls)
  useEffect(()=>{
    if(!ready||!speakingFocus||!tour.following)return
    const pose=frameTargets(graph,[speakingFocus])
    if(pose)controls.fly(pose)
    return ()=>controls.freeze(false)
  },[speakingFocus,ready,tour.following])
  const numbers=useMemo(()=>{
    const ids=new Map()
    if (overlay) overlay.trace.forEach((id,i)=>ids.set(id,i+1))
    else steps?.forEach((s,i)=>{if(!ids.has(s.id))ids.set(s.id,i+1)})
    return ids
  },[steps,overlay])
  function go(id=null,folder=null) {
    tour.free()
    const next=layerName(id,folder)
    dispatch({type:'layer',layer:next,camera:cameras.current.get(next+mode)})
  }
  function setMode(next) {
    tour.free()
    dispatch({type:'camera',camera:cameras.current.get(layer+next)||initialCamera(next)})
  }
  function resetGesture(){drag.current=null;preview(null);movePin(null);touches.current.clear()}
  function expand(folder){go(null,folder);setSelection([])}
  function extent() {
    const bounds=frame(graph,ink)
    if(!overlay) return bounds
    const box=ref.current.getBBox()
    const x=Math.min(bounds.x,box.x-12),y=Math.min(bounds.y,box.y-12)
    return {x,y,width:Math.max(bounds.x+bounds.width,box.x+box.width+12)-x,
      height:Math.max(bounds.y+bounds.height,box.y+box.height+12)-y}
  }
  function fit(){
    tour.free()
    const box=extent()
    const k=Math.min(graph.width/box.width,graph.height/box.height)
    set({x:box.x+(box.width-graph.width/k)/2,y:box.y+(box.height-graph.height/k)/2,k})
  }
  useEffect(()=>{
    if(board.restored) cameras.current.clear()
  },[board.restored])
  useEffect(()=>{
    if(canvas.camera&&ready&&!guide?.playing) cameras.current.set(layer+mode,view)
  },[canvas.camera,ready,guide?.playing])
  useEffect(()=>{
    const auto=autoCursor.current
    autoCursor.current=null
    if(cursorRestoration.current!==board.restored) {
      // The checkpoint's source cursor and camera arrive together. The old
      // graph may not contain that cursor, but must not override the saved view.
      cursorRestoration.current=board.restored
      return
    }
    if (auto&&focus===auto.id&&cursor.line===auto.line) return
    if (actionPlan&&guide?.playing&&tour.following) return
    if (focus&&focus!==pivot&&!graph?.nodes.some(n=>!n.count&&n.id===focus)) go(focus)
    else if (focus&&graph&&view.k>1.1&&ref.current) {
      const item=graph.nodes.find(n=>!n.count&&n.id===focus)
      if (item) {
        const scale=ref.current.getScreenCTM()
        const center=new DOMPoint(item.x+item.width/2,item.y+item.height/2).matrixTransform(scale)
        const box=ref.current.getBoundingClientRect()
        if(center.x<box.left||center.x>box.right||center.y<box.top||center.y>box.bottom)
          set({...view,x:item.x+item.width/2-graph.width/view.k/2,y:item.y+item.height/2-graph.height/view.k/2})
      }
    }
  },[cursor,board.restored])
  useEffect(()=>{
    let live=true
    resetGesture();setError('');setHint('');showSketch(false);setChoices(null);startArrow(null)
    layoutView(repo,pivot,scope,{view:mode,compact,proposal:routeProposal,steps:visualSteps||[],focusId,targets:targets||[]}).then(next=>{
      if(live)setRaw({...next,layer,layoutKey})
    }).catch(()=>{if(live)setError('Layout unavailable. Return to the overview or choose a different file.')})
    return ()=>{live=false}
  },[layoutKey])
  useEffect(()=>{if(!ink.length)showSketch(false)},[ink.length])
  useEffect(()=>{
    if(!hint)return
    const timer=setTimeout(()=>setHint(''),2800)
    return ()=>clearTimeout(timer)
  },[hint])
  useEffect(()=>{
    function keys(e){
      if(document.querySelector('.workspace-tool-menu:popover-open')||e.target.closest?.('input, textarea, select, dialog, [contenteditable]')||document.querySelector('dialog[open]'))return
      if (e.target.closest?.('.inspector,.tree'))return
      if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z') {
        e.preventDefault();dispatch({type:e.shiftKey?'redo':'undo'})
      }
      if(e.key==='Escape'){startArrow(null);live.reset();resetGesture();choose('inspect');showSketch(false)}
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  },[dispatch])
  const guideBar=<CanvasGuide {...{tour,ready}}/>
  const views=<RepoViews key="views" {...{repo,open,plan,proposal}} graph={ready?graph:null} runs={insightRuns} view={mode} onView={setMode}/>
  if(error)return <>{views}{guideBar}<div className="waiting"><p role="alert">{error}</p>
    <button onClick={()=>{tour.free();dispatch({type:'layer',layer:layerName(),camera:initialCamera()})}}>Overview</button>
  </div></>
  if(!ready)return <>{views}{guideBar}<p className="waiting" role="status">Arranging dependencies…</p></>
  const {width:w,height:h,nodes,links,groups}=graph
  const grouped=!!nodes[0]?.count
  function point(e) {
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(ref.current.getScreenCTM().inverse())
    return [clamp(p.x),clamp(p.y)]
  }
  function zoom(amount,p=[view.x+w/view.k/2,view.y+h/view.k/2]) {
    live.detach()
    const v=tour.free()
    const k=Math.max(.2,Math.min(16,v.k*amount))
    set({x:p[0]-(p[0]-v.x)*v.k/k,y:p[1]-(p[1]-v.y)*v.k/k,k})
  }
  function down(e){
    live.detach()
    if(live.start(e))return
    if(e.button!==0&&e.button!==1)return
    const current=tour.free()
    startArrow(null)
    if(e.pointerType==='touch'){
      touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
      if(touches.current.size>1){drag.current=null;preview(null);movePin(null);moved.current=true;return}
    }
    const p=point(e)
    moved.current=false
    const node=boxAt(nodes,p)
    const mode=e.button===1?'hand':tool==='inspect'?node&&!node.count?'move':'hand':tool
    drag.current={mode,p,node,view:current,clientX:e.clientX,clientY:e.clientY,scale:ref.current.getScreenCTM().a,points:[p],pointer:e.pointerId}
    if(!['move','hand'].includes(mode)) {
      ref.current.setPointerCapture(e.pointerId)
      preview({type:mode,points:[p],text:label})
    }
  }
  function move(e){
    if(live.move(e))return
    if(touches.current.has(e.pointerId)){
      const pair=[...touches.current.values()]
      touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
      if(pair.length===2){
        const distance=([a,b])=>Math.hypot(a.x-b.x,a.y-b.y)
        const mid=point({clientX:(pair[0].x+pair[1].x)/2,clientY:(pair[0].y+pair[1].y)/2})
        zoom(distance([...touches.current.values()])/Math.max(1,distance(pair)),mid)
        return
      }
    }
    const d=drag.current
    if(!d||d.pointer!==e.pointerId||!e.buttons)return
    const dx=e.clientX-d.clientX,dy=e.clientY-d.clientY
    if(Math.hypot(dx,dy)<3&&!moved.current)return
    moved.current=true
    ref.current.setPointerCapture(e.pointerId)
    if(d.mode==='hand')set({...d.view,x:d.view.x-dx/d.scale,y:d.view.y-dy/d.scale})
    else if(d.mode==='move'){
      d.pin={id:d.node.id,x:clamp(d.node.x+dx/d.scale),y:clamp(d.node.y+dy/d.scale)}
      movePin(d.pin)
    }else{
      const p=point(e)
      if(d.mode==='pen'||d.mode==='lasso'){
        if(d.points.length>=512)d.points=d.points.filter((_,i)=>i%2===0)
        d.points.push(p)
      }else d.points=d.mode==='label'?[p]:[d.p,p]
      preview({type:d.mode,points:d.points,text:label})
    }
  }
  function up(e) {
    if(live.up(e))return
    touches.current.delete(e.pointerId)
    const d=drag.current
    if(!d||d.pointer!==e.pointerId)return
    drag.current=null;preview(null);movePin(null)
    if(e.type==='pointercancel'||d.mode==='hand')return
    if(d.mode==='move'){
      if(!d.pin)return
      if(canvas.pins.length>=64&&!pins.some(p=>p.id===d.pin.id)){setHint('64 pins reached. Reset this layer to free pins.');return}
      dispatch({type:'pin',...d.pin,dx:d.pin.x-d.node.x,dy:d.pin.y-d.node.y})
      return
    }
    if(d.mode==='label'&&!label.trim()){setHint('Enter a label, then click the map.');return}
    if(d.mode!=='label'&&d.points.length<2)return
    const {targets,edge,truncated,choices}=recognizeSelection(nodes,links,d.points,d.mode)
    if(d.mode!=='lasso'){
      if(canvas.marks.length>=100){setHint('100 annotations reached. Reset a layer to free space.');return}
      const mark={type:d.mode,points:d.points}
      if(targets.length===1)mark.anchor=targets[0]
      if(d.mode==='label'){mark.text=label.trim();choose('inspect');setLabel('')}
      dispatch({type:'mark',mark})
    }
    if(choices.length>1){setChoices(choices);return}
    if(targets.length){
      setSelection(targets,edge)
      if(onInkTarget&&d.mode!=='label'){
        choose('inspect')
        onInkTarget(targets,edge)
        setHint(truncated?'First 12 files selected. Narrow the lasso to refine.':'')
        return
      }
      setHint(truncated?'First 12 files selected. Narrow the lasso to refine.':edge?'Connection selected. Ask a question below.':targets.length+' selected. Ask a question below.')
    }else if(d.mode==='lasso') setHint(grouped?'Open a folder before selecting files.':'Circle the center of a file or a link.')
  }
  function exportSvg(){
    const copy=ref.current.cloneNode(true)
    copy.querySelectorAll('.live-overlay').forEach(n=>n.remove())
    const {x,y,width,height}=extent()
    copy.querySelectorAll('.trace-ink, .tb-heat').forEach(n=>n.remove())
    copy.setAttribute('viewBox',[x,y,width,height].join(' '))
    copy.setAttribute('width',String(Math.ceil(width)));copy.setAttribute('height',String(Math.ceil(height)))
    // Export the readable paper colour, leaving the decorative scene behind.
    const background=document.createElementNS('http://www.w3.org/2000/svg','rect')
    for(const [name,value] of Object.entries({x,y,width,height,fill:'#21192e'}))background.setAttribute(name,String(value))
    copy.prepend(background)
    copy.removeAttribute('class')
    copy.removeAttribute('tabindex')
    copy.querySelectorAll('[tabindex]').forEach(n=>n.removeAttribute('tabindex'))
    download('traceboard-'+repo.revision+'.svg',new XMLSerializer().serializeToString(copy),repo,'diagram')
  }
  function keymap(e){
    if(e.ctrlKey||e.metaKey||e.altKey||live.tool)return
    const id=e.target.closest?.('.box')?.getAttribute('aria-label')
    const node=nodes.find(n=>n.id===id&&!n.count)
    if(arrowStart&&e.key==='Escape'){
      e.preventDefault();e.stopPropagation();startArrow(null);setHint('Arrow canceled.');return
    }
    if(node&&['a','b'].includes(e.key.toLowerCase())){
      e.preventDefault()
      if(e.repeat)return
      if(canvas.marks.length>=100){setHint('100 annotations reached. Reset a layer to free space.');return}
      tour.free()
      if(e.key.toLowerCase()==='b'){
        startArrow(null)
        const {x,y,width,height}=node
        const points=[[x-5,y-5],[x+width+5,y+height+5]].map(p=>p.map(clamp))
        dispatch({type:'mark',mark:{type:'box',points,anchor:id}})
        setSelection([id])
        onInkTarget?.([id])
      }else{
        const first=nodes.find(n=>n.id===arrowStart)
        if(!first){startArrow(id);setHint('');return}
        if(first===node){startArrow(null);setHint('Arrow canceled.');return}
        startArrow(null)
        dispatch({type:'mark',mark:{type:'arrow',points:[center(first).map(clamp),center(node).map(clamp)]}})
        setSelection([first.id,id])
        onInkTarget?.([first.id,id])
      }
      return
    }
    const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
    if(e.key in offsets) {
      e.preventDefault()
      const [dx,dy]=offsets[e.key],v=tour.free()
      if(e.shiftKey){
        if(node){
          if(canvas.pins.length>=64&&!pins.some(p=>p.id===id)){setHint('64 pins reached. Reset this layer to free pins.');return}
          dispatch({type:'pin',id,x:node.x+dx*8,y:node.y+dy*8,dx:dx*8,dy:dy*8})
          return
        }
      }
      set({...v,x:v.x+dx*w/v.k*.08,y:v.y+dy*h/v.k*.08})
    }
    if(e.key==='+'||e.key==='=')zoom(1.25)
    if(e.key==='-')zoom(.8)
    if(e.key==='0')fit()
  }
  function toolButton([name,title,Icon],primary=false){
    const caption=({inspect:'Select',pen:'Draw',hand:'Pan',lasso:'Lasso',box:'Box',arrow:'Arrow',label:'Text'})[name]
    return <button key={name} type="button" data-tool={name} data-tip={primary?title:undefined} aria-label={title} aria-pressed={tool===name}
      onClick={()=>{startArrow(null);live.reset();choose(name);showSketch(false);if(!primary)closeTools()}}><Icon aria-hidden="true"/><span>{caption}</span></button>
  }
  // Layout and camera state belong to the map, even though its secondary
  // commands share a disclosure with workspace preferences in the header.
  function closeTools(){
    toolsSlot?.closest('[popover]')?.hidePopover()
    document.querySelector('.workspace-tools-trigger')?.focus({preventScroll:true})
  }
  const primaryTools=toolset.filter(([name])=>name==='inspect'||name==='pen')
  const secondaryTools=toolset.filter(t=>!primaryTools.includes(t))
  const activeExtra=secondaryTools.find(([name])=>name===tool)
  const tools=<div className="studio-tool-shelf">
    <div className="tools" role="group" aria-label="Drawing tools">{primaryTools.map(t=>toolButton(t,true))}
      {board.past.length>0&&<button type="button" data-tip="Undo" aria-label="Undo" onClick={()=>dispatch({type:'undo'})}><Undo2/></button>}
    </div>
    {activeExtra&&<small className="active-map-tool" role="status">{activeExtra[1]}</small>}
  </div>
  const extras=<>
    <section className="work-tool-group mark-tools" aria-label="Drawing and history">
      <h2>Drawing</h2>
      {secondaryTools.map(t=>toolButton(t))}
      <button type="button" aria-label="Redo" disabled={!board.future.length} onClick={()=>dispatch({type:'redo'})}><Redo2/>Redo</button>
      <button type="button" aria-label="Reset layer" disabled={!ink.length&&!pins.length} onClick={()=>{
        if(window.confirm('Clear drawings and file positions on this layer? You can undo this change.')){dispatch({type:'reset'});closeTools()}
      }}><Trash2/>Clear layer</button>
    </section>
    <section className="work-tool-group" aria-label="Map options">
      <h2>Map</h2>
      <button type="button" aria-label="Zoom out" onClick={()=>zoom(.8)}><Minus/>Zoom out</button>
      <button type="button" aria-label="Zoom in" onClick={()=>zoom(1.25)}><Plus/>Zoom in</button>
      <span className="work-tool-actions" onClick={closeTools}><InsightToggle state={insights}/></span>
      {!!extra&&!targets?.length&&<button type="button" aria-pressed={showCross} aria-label="Cross-links" onClick={()=>setShowCross(value=>!value)}><Waypoints/>Cross-links</button>}
      {focus&&pivot!==focus&&<button type="button" aria-label="Nearby files" onClick={()=>{closeTools();go(focus)}}><Waypoints/>Nearby files</button>}
      <button type="button" aria-label="Export SVG" onClick={()=>{closeTools();exportSvg()}}><Download/>Export SVG</button>
    </section>
  </>
  const linkHint=links.some(e=>e.kind==='inferred')
  const mapCount=nodes.length+(graph.total>nodes.length?' of '+graph.total:'')+' '+(grouped?'folders':'files')+' and '+links.length+' '+(links.length===1?'link':'links')+(linkHint?'. Dashed links are inferred.':'')
  return <>
    {toolsSlot&&createPortal(extras,toolsSlot)}
    <InsightPanel state={insights} {...{repo,open,shelf}} runs={insightRuns}/>
    <LiveStatus live={live}/>
    {views}
    {guideBar}
    {tool==='label'&&<input autoFocus className="label-entry" aria-label="Map label" maxLength={100} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Type a label, then click the map"/>}
    {sketch&&ink.length>0&&<Sketch {...{repo,graph,post,open,onSketch}} marks={ink} close={()=>showSketch(false)}/>}
    <svg className={'diagram '+(live.tool?'shared-ink':tool)} ref={ref} viewBox={[view.x,view.y,w/view.k,h/view.k].join(' ')} tabIndex={0} role="group"
      aria-label="Repository map. Use arrows to pan, plus or minus to zoom, zero to fit. Shift and arrows move a focused file. B draws a box. Press A on each endpoint to draw an arrow." onKeyDown={keymap}
      fontFamily="DM Sans, Segoe UI, sans-serif" textAnchor="middle" fill="#fff3df" style={{touchAction:'none'}}
      onWheel={e=>zoom(Math.exp(-e.deltaY*.0015),point(e))} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerLeave={live.leave} onLostPointerCapture={live.cancel}
      onClickCapture={e=>{
        if(live.tool && e.detail!==0){e.stopPropagation();return}
        if(e.detail!==0&&(moved.current||!['inspect','hand'].includes(tool)))e.stopPropagation()
        else if(e.target===ref.current||onInkTarget&&!e.target.closest('[role=button]'))setSelection([])
      }}>
      <defs>{[['arrow','#c7adc0'],['rail-in','#c2a3db'],['rail-out','#ffb187'],['inkarrow','#ff7756'],['proposed-arrow','#91dfc4']].map(([id,color])=>
        <marker key={id} id={id} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10z" fill={color}/>
        </marker>)}</defs>
      {groups.map(g=><g key={g.id} pointerEvents="none">
        {!g.heading&&<rect x={g.x} y={g.y} width={g.width} height={g.height} rx="14" fill="#241d32" fillOpacity=".85" stroke="#977c94" strokeWidth="1.25"/>}
        <title>{g.name}</title>
        <text x={g.labelX} y={g.y+25} fontWeight="620" fontSize="15" fill="#ddd0dd" stroke="#261e2c" strokeWidth="3" paintOrder="stroke">
          {g.name.length>g.labelChars?g.name.slice(0,g.labelChars-1)+'…':g.name}
        </text>
      </g>)}
      {links.map(e=><Link key={e.id} edge={e} focus={focus} steps={numbers} select={chooseEdge} proposal={proposal} overlay={overlay}/>)}
      {nodes.map(n=><Box key={n.id} node={n} focus={focus} open={open} expand={expand}
        selected={speakingFocus===n.id||selection.includes(n.id)} step={numbers.get(n.id)} proposed={proposal?.id===n.id} overlay={overlay}/>)}
      <HeatOverlay state={insights}/>
      <GuideOverlay {...{nodes,overlay}}/>
      {ink.map((m,i)=><Mark key={i} mark={m}/>)}
      <DraftMark handle={draft}/>
      <LiveOverlay live={live} scale={view.k}/>
    </svg>
    {choices&&<ChooseConnection choices={choices} onChoose={edge=>{
      setChoices(null)
      if(edge){const ids=[edge.source,edge.target];setSelection(ids,edge);onInkTarget?.(ids,edge)}
    }}/>}
    {(arrowStart||hint)&&<div className="hint" role="status">{arrowStart?'Arrow from '+leaf(arrowStart)+'. Tab to another file and press A, or Escape to cancel.':hint}</div>}
    <div className="board-footer"><div className="map-head">{tools}</div><div className="map-bottom">
      <div className="scope" title={mapCount}>
        <span title={pivot||scope||repo.name}>{pivot?focus||guide?'Near '+leaf(pivot):'Neighborhood':scope||'Overview'}</span>
        <small>{mapCount}</small>
      </div>
      <div className="map-actions">
        <LiveJoin live={live}/>
        {(scope||pivot)&&<button aria-label="Overview" data-tip="Return to the repository overview" onClick={()=>expand(null)}><CornerUpLeft/>Overview</button>}

        {ink.length>0&&!grouped&&supports(repo,'sketch')&&<button onClick={()=>showSketch(!sketch)}><WandSparkles/>Interpret ink</button>}
      </div>
      {proposal&&<button className="proposal-tag" title={proposal.alternative||proposal.title} onClick={plan}>
        {proposal.operation==='remove'?'Remove link':proposal.operation==='insert'?'Insert step':'Proposed edit'}: {leaf(proposal.id)}
      </button>}
      <div className="tools zoom">
        <button data-tip="Fit diagram" aria-label="Fit diagram" onClick={fit}><Maximize/>{Math.round(view.k*100)}%</button>
      </div>
    </div></div>
  </>
}
