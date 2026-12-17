import React,{useState,useEffect,useMemo,useRef} from 'react'
import {ArrowUpRight,CornerUpLeft,Download,Hand,Lasso,Maximize,Minus,MousePointer2,Pencil,Plus,Redo2,Square,Trash2,Type,Undo2,WandSparkles,Waypoints} from 'lucide-react'
import {layout} from './layout.js'
import {download} from './evidence.js'
import {clamp,boxAt,place,recognizeSelection,frame} from './board.js'
import {layerName,leaf,supports} from './workspace.js'
import Sketch from './Sketch.jsx'

function route(section) {
  const pts=[section.startPoint,...section.bendPoints||[],section.endPoint]
  let d='M'+pts[0].x+' '+pts[0].y
  function toward(p,q) {
    const k=Math.min(.45,7/(Math.hypot(p.x-q.x,p.y-q.y)||1))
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

function Link({edge:e,focus,select,steps,proposal}) {
  const proposed=proposal?.id===e.source&&proposal?.targetId===e.target
  const active=e.source===focus||e.target===focus
  const traced=steps.has(e.source)&&steps.has(e.target)
  const shade=proposed?(proposal.operation==='remove'?'#ae3343':'#146c53'):traced?'#5929c9':active?'#6a2dd1':'#38303f'
  const l=e.labels[0],action=()=>select(e)
  const label=proposed?(proposal.operation==='remove'?'Remove?':'Insert step?'):e.text
  const width=proposed?86:l?.width
  return <g transform={'translate('+e.offset.x+' '+e.offset.y+')'} onClick={action} onKeyDown={ev=>activate(ev,action)}
    role="button" className="wire" tabIndex={0} aria-label={e.source+' to '+e.target}>
    <title>{e.anchor||e.source} · L{e.line} → {e.targetId||e.target}{proposed?' · Proposal only: '+(proposal.alternative||proposal.title):''}</title>
    {e.sections?.map((s,i)=><g key={s.id||i}>
      <path d={route(s)} fill="none" stroke="transparent" strokeWidth="17"/>
      <path d={route(s)} fill="none" stroke={shade} strokeWidth={proposed||traced?3.5:active?3:1.7}
        strokeDasharray={proposed?'9 4':e.kind==='inferred'?'6 4':undefined} markerEnd="url(#arrow)"/>
    </g>)}
    {Number.isFinite(l?.x)&&<g transform={'translate('+(l.x+(l.width-width)/2)+' '+l.y+')'}>
      <rect width={width} height={l.height} rx="4" fill={proposed?'#fff0bf':'#fbf8ff'}/>
      <text x={width/2} y="13" fontSize="12" fontWeight="600" fill={shade}>{label}</text>
    </g>}
  </g>
}

function Box({node:n,focus,open,expand,selected,step,proposed}) {
  const [fill,stroke]=n.color
  const active=n.id===focus&&!n.count
  const action=()=>n.count?expand(n.id):open(n.id)
  const outline=proposed?'#146c53':active||selected||step?'#6621cd':stroke
  return <g transform={'translate('+n.x+' '+n.y+')'} role="button" tabIndex={0} aria-label={n.id} onClick={action}
    onKeyDown={ev=>activate(ev,action)} className="box">
    <title>{n.id}{n.role?' · '+n.role:''}{n.pinned?' · Manually positioned':''}</title>
    <rect x="1" y="2" width={n.width} height={n.height} rx="5" fill={stroke}/>
    <rect width={n.width} height={n.height} rx="5" fill={fill} stroke={outline} strokeWidth={active||selected||step||proposed?3.5:1.7}/>
    <text x={n.width/2} y="24" fontWeight="650" fontSize="15">{n.name.length>26?n.name.slice(0,20)+'…'+n.name.slice(-5):n.name}</text>
    <text x={n.width/2} y="42" fontSize="12" fill="#41384d">
      {n.count?n.count+(n.count===1?' file · ':' files · '):n.symbols.length?n.symbols.length+(n.symbols.length===1?' symbol · ':' symbols · '):''}
      {n.lines.toLocaleString('en-US')} {n.lines===1?'line':'lines'}
    </text>
    {(step||proposed)&&<g className="step-pin">
      <circle cx={n.width-4} cy="1" r="12" fill={outline} stroke="white" strokeWidth="2"/>
      <text x={n.width-4} y="5" fontSize="13" fontWeight="700" fill="white">{step||'?'}</text>
    </g>}
    {n.pinned&&<circle cx="9" cy="9" r="3" fill={outline}/>}
  </g>
}

function Mark({mark:m}) {
  const [x,y]=m.points[0],[tx,ty]=m.points.at(-1),lasso=m.type==='lasso'
  const attrs={stroke:lasso?'#6033c2':'#c14620',strokeWidth:3.5,strokeLinecap:'round',strokeLinejoin:'round',fill:'none',pointerEvents:'none'}
  if (m.type==='label')return <text x={x} y={y} fill="#812712" fontSize="17" stroke="#fff8f0" strokeWidth="5" paintOrder="stroke" fontWeight="650" pointerEvents="none">{m.text}</text>
  if (m.type==='box')return <rect {...attrs} x={Math.min(x,tx)} y={Math.min(y,ty)} width={Math.abs(tx-x)} height={Math.abs(ty-y)} rx="6"/>
  return <polyline {...attrs} points={m.points.join(' ')} strokeDasharray={lasso?'6 5':undefined} markerEnd={m.type==='arrow'?'url(#inkarrow)':undefined}/>
}

const toolset=[
  ['inspect','Select or move files',MousePointer2],['hand','Pan',Hand],['lasso','Lasso files or a connection',Lasso],
  ['pen','Draw',Pencil],['box','Draw box',Square],['arrow','Draw arrow',ArrowUpRight],['label','Add text',Type]
]

export default function Diagram({repo,cursor,open,post,chooseEdge,board,dispatch,setSelection,selection,steps,proposal,plan}) {
  const [raw,setRaw]=useState(null),[error,setError]=useState('')
  const [tool,choose]=useState('inspect'),[pending,preview]=useState(null),[pin,movePin]=useState(null)
  const [label,setLabel]=useState(''),[sketch,showSketch]=useState(false),[hint,setHint]=useState('')
  const focus=cursor.id,{canvas}=board,layer=canvas.layer
  const [pivot,scope]=useMemo(()=>JSON.parse(layer),[layer])
  const pins=useMemo(()=>canvas.pins.filter(p=>p.layer===layer),[canvas.pins,layer])
  const ink=useMemo(()=>canvas.marks.filter(m=>m.layer===layer),[canvas.marks,layer])
  const graph=useMemo(()=>raw&&place(raw,pin?[...pins,pin]:pins),[raw,pins,pin])
  const numbers=useMemo(()=>{
    const ids=new Map()
    steps?.forEach((s,i)=>{if(!ids.has(s.id))ids.set(s.id,i+1)})
    return ids
  },[steps])
  const ref=useRef(),drag=useRef(null),moved=useRef(false),touches=useRef(new Map())
  const [view,set]=useState({x:0,y:0,k:1})
  const go=(id=null,folder=null)=>dispatch({type:'layer',layer:layerName(id,folder)})
  function resetGesture(){drag.current=null;preview(null);movePin(null);touches.current.clear()}
  function expand(folder){go(null,folder);setSelection([])}
  function fit(){
    const box=frame(graph,ink)
    const k=Math.min(graph.width/box.width,graph.height/box.height)
    set({x:box.x+(box.width-graph.width/k)/2,y:box.y+(box.height-graph.height/k)/2,k})
  }
  useEffect(()=>{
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
  },[cursor])
  useEffect(()=>{
    let live=true
    resetGesture();setError('');setHint('');showSketch(false)
    layout(repo,pivot,scope).then(next=>{
      if(live){setRaw({...next,layer});set({x:0,y:0,k:1})}
    }).catch(()=>{if(live)setError('Layout unavailable. Use Explorer to select another file.')})
    return ()=>{live=false}
  },[repo,layer])
  useEffect(()=>{
    if(!hint)return
    const timer=setTimeout(()=>setHint(''),2800)
    return ()=>clearTimeout(timer)
  },[hint])
  useEffect(()=>{
    function keys(e){
      if(e.target.closest?.('input, textarea, select, dialog, [contenteditable]')||document.querySelector('dialog[open]'))return
      if (e.target.closest?.('.inspector,.tree'))return
      if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z') {
        e.preventDefault();dispatch({type:e.shiftKey?'redo':'undo'})
      }
      if(e.key==='Escape'){resetGesture();choose('inspect');showSketch(false)}
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  },[dispatch])
  if(error)return <div className="waiting"><p role="alert">{error}</p><button onClick={()=>go()}>Overview</button></div>
  if(!graph||graph.layer!==layer)return <p className="waiting" role="status">Arranging dependencies…</p>
  const {width:w,height:h,nodes,links,groups}=graph
  const grouped=!!nodes[0]?.count
  function point(e) {
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(ref.current.getScreenCTM().inverse())
    return [clamp(p.x),clamp(p.y)]
  }
  function zoom(amount,p=[view.x+w/view.k/2,view.y+h/view.k/2]) {
    const k=Math.max(.2,Math.min(16,view.k*amount))
    set({x:p[0]-(p[0]-view.x)*view.k/k,y:p[1]-(p[1]-view.y)*view.k/k,k})
  }
  function down(e){
    if(e.button!==0&&e.button!==1)return
    if(e.pointerType==='touch'){
      touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
      if(touches.current.size>1){drag.current=null;preview(null);movePin(null);moved.current=true;return}
    }
    const p=point(e)
    moved.current=false
    const node=boxAt(nodes,p)
    const mode=e.button===1?'hand':tool==='inspect'?node&&!node.count?'move':'hand':tool
    drag.current={mode,p,node,view,clientX:e.clientX,clientY:e.clientY,scale:ref.current.getScreenCTM().a,points:[p],pointer:e.pointerId}
    if(!['move','hand'].includes(mode)) {
      ref.current.setPointerCapture(e.pointerId)
      preview({type:mode,points:[p],text:label})
    }
  }
  function move(e){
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
    const {targets,edge,truncated}=recognizeSelection(nodes,links,d.points,d.mode)
    if(d.mode!=='lasso'){
      if(canvas.marks.length>=100){setHint('100 annotations reached. Reset a layer to free space.');return}
      const mark={type:d.mode,points:d.points}
      if(targets.length===1)mark.anchor=targets[0]
      if(d.mode==='label'){mark.text=label.trim();choose('inspect');setLabel('')}
      dispatch({type:'mark',mark})
    }
    if(targets.length){
      setSelection(targets,edge)
      setHint(truncated?'First 12 files selected. Narrow the lasso to refine.':edge?'Connection selected. Ask a question below.':targets.length+' selected. Ask a question below.')
    }else if(d.mode==='lasso') setHint(grouped?'Open a folder before selecting files.':'Circle the center of a file or a link.')
  }
  function exportSvg(){
    const copy=ref.current.cloneNode(true)
    const {x,y,width,height}=frame(graph,ink)
    copy.setAttribute('viewBox',[x,y,width,height].join(' '))
    copy.setAttribute('width',String(Math.ceil(width)));copy.setAttribute('height',String(Math.ceil(height)))
    copy.removeAttribute('class')
    copy.removeAttribute('tabindex')
    copy.querySelectorAll('[tabindex]').forEach(n=>n.removeAttribute('tabindex'))
    download('traceboard-'+repo.revision+'.svg',new XMLSerializer().serializeToString(copy))
  }
  function keymap(e){
    const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
    if(e.key in offsets) {
      e.preventDefault()
      const [dx,dy]=offsets[e.key]
      if(e.shiftKey){
        const id=e.target.closest?.('.box')?.getAttribute('aria-label')
        const node=nodes.find(n=>n.id===id&&!n.count)
        if(node){
          dispatch({type:'pin',id,x:node.x+dx*8,y:node.y+dy*8,dx:dx*8,dy:dy*8})
          return
        }
      }
      set({...view,x:view.x+dx*w/view.k*.08,y:view.y+dy*h/view.k*.08})
    }
    if(e.key==='+'||e.key==='=')zoom(1.25)
    if(e.key==='-')zoom(.8)
    if(e.key==='0')fit()
  }
  const linkHint=links.some(e=>e.kind==='inferred')
  return <>
    <div className="map-head">
      <div className="tools" role="group" aria-label="Drawing tools">
        {toolset.map(([name,title,Icon])=><button key={name} title={title} aria-label={title} aria-pressed={tool===name} onClick={()=>{choose(name);showSketch(false)}}><Icon/></button>)}
        <i/>
        <button title="Undo" aria-label="Undo" disabled={!board.past.length} onClick={()=>dispatch({type:'undo'})}><Undo2/></button>
        <button title="Redo" aria-label="Redo" disabled={!board.future.length} onClick={()=>dispatch({type:'redo'})}><Redo2/></button>
        <button title="Clear drawings and positions on this layer" aria-label="Reset layer" disabled={!ink.length&&!pins.length} onClick={()=>dispatch({type:'reset'})}><Trash2/></button>
        <button title="Export visible layer as SVG" aria-label="Export SVG" onClick={exportSvg}><Download/></button>
      </div>
      <div className="map-actions">
        {(scope||pivot)&&<button onClick={()=>expand(null)}><CornerUpLeft/>Overview</button>}
        {focus&&pivot!==focus&&<button onClick={()=>go(focus)}><Waypoints/>Nearby files</button>}
        {ink.length>0&&!grouped&&supports(repo,'sketch')&&<button onClick={()=>showSketch(!sketch)}><WandSparkles/>Interpret ink</button>}
      </div>
    </div>
    {tool==='label'&&<input autoFocus className="label-entry" aria-label="Map label" maxLength={100} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Type a label, then click the map"/>}
    {sketch&&<Sketch {...{repo,graph,post,open}} marks={ink} close={()=>showSketch(false)}/>}
    <svg className={'diagram '+tool} ref={ref} viewBox={[view.x,view.y,w/view.k,h/view.k].join(' ')} tabIndex={0} role="group"
      aria-label="Repository map. Use arrows to pan, plus or minus to zoom, zero to fit. Shift and arrows move a focused file." onKeyDown={keymap}
      fontFamily="Segoe UI, sans-serif" textAnchor="middle" fill="#272033" style={{background:'#f1e8ff',touchAction:'none'}}
      onWheel={e=>zoom(Math.exp(-e.deltaY*.0015),point(e))} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onClickCapture={e=>{
        if(e.detail!==0&&(moved.current||!['inspect','hand'].includes(tool)))e.stopPropagation()
        else if(e.target===ref.current)setSelection([])
      }}>
      <defs>{[['arrow','#38303f'],['inkarrow','#c14620']].map(([id,color])=>
        <marker key={id} id={id} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10z" fill={color}/>
        </marker>)}</defs>
      {groups.map(g=><g key={g.id} pointerEvents="none">
        <rect x={g.x} y={g.y} width={g.width} height={g.height} rx="9" fill="#fffdfb" fillOpacity=".85" stroke="#ded4ea"/>
        <title>{g.name}</title>
        <text x={g.labelX} y={g.y+25} fontWeight="600" fontSize="15">
          {g.name.length>g.labelChars?g.name.slice(0,g.labelChars-1)+'…':g.name}
        </text>
      </g>)}
      {links.map(e=><Link key={e.id} edge={e} focus={focus} steps={numbers} select={chooseEdge} proposal={proposal}/>)}
      {nodes.map(n=><Box key={n.id} node={n} focus={focus} open={open} expand={expand}
        selected={selection.includes(n.id)} step={numbers.get(n.id)} proposed={proposal?.id===n.id}/>)}
      {ink.map((m,i)=><Mark key={i} mark={m}/>)}
      {pending&&<Mark mark={pending}/>}
    </svg>
    {hint&&<div className="hint" role="status">{hint}</div>}
    <div className="map-bottom">
      <div className="scope">
        <span title={pivot||scope||repo.name}>{pivot?'Near '+leaf(pivot):scope||'Overview'}</span>
        <small>{nodes.length}{graph.total>nodes.length?' of '+graph.total:''} {grouped?'folders':'files'} · {links.length} links{linkHint?' · Dashed = inferred':''}</small>
      </div>
      {proposal&&<button className="proposal-tag" title={proposal.alternative||proposal.title} onClick={plan}>
        {proposal.operation==='remove'?'Remove link':proposal.operation==='insert'?'Insert step':'Proposed edit'} · {leaf(proposal.id)}
      </button>}
      <div className="tools zoom">
        <button title="Zoom out" aria-label="Zoom out" onClick={()=>zoom(.8)}><Minus/></button>
        <button title="Fit diagram" aria-label="Fit diagram" onClick={fit}><Maximize/>{Math.round(view.k*100)}%</button>
        <button title="Zoom in" aria-label="Zoom in" onClick={()=>zoom(1.25)}><Plus/></button>
      </div>
    </div>
  </>
}
