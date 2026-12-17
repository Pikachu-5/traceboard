import React,{useState,useEffect,useRef} from 'react'
import {Maximize,Plus,Minus,Pencil,Undo2,Download,MousePointer2} from 'lucide-react'
import {layout} from './layout.js'
import {download} from './evidence.js'
import Sketch from './Sketch.jsx'

function route(section){
  const pts=[section.startPoint,...section.bendPoints||[],section.endPoint]
  let d='M'+pts[0].x+' '+pts[0].y
  function toward(p,q){
    const k=Math.min(.45,7/Math.hypot(p.x-q.x,p.y-q.y))
    return (p.x+(q.x-p.x)*k)+' '+(p.y+(q.y-p.y)*k)
  }
  for(let i=1;i<pts.length-1;i++){
    const p=pts[i]
    d+=' L'+toward(p,pts[i-1])+' Q'+p.x+' '+p.y+' '+toward(p,pts[i+1])
  }
  return d+' L'+pts.at(-1).x+' '+pts.at(-1).y
}
function Link({edge:e,focus,open}){
  const active=e.source===focus||e.target===focus
  const l=e.labels[0]
  return <g transform={'translate('+e.offset.x+' '+e.offset.y+')'} onClick={()=>open(e.anchor||e.source,e.line)} cursor="pointer" role="button" aria-label={e.source+' to '+e.target}>
    <title>{e.source} · L{e.line} → {e.target}</title>
    {e.sections?.map(s=><g key={s.id}>
      <path d={route(s)} fill="none" stroke="transparent" strokeWidth="16"/>
      <path d={route(s)} fill="none" stroke={active?'#6a2dd1':'#38303f'} strokeWidth={active?3:1.7} strokeDasharray={e.kind==='inferred'?'6 4':undefined} markerEnd="url(#arrow)"/>
    </g>)}
    {Number.isFinite(l?.x)&&<g transform={'translate('+l.x+' '+l.y+')'}>
      <rect width={l.width} height={l.height} rx="4" fill="#fbf8ff"/>
      <text x={l.width/2} y="13" fontSize="12" fontWeight="500">{e.text}</text>
    </g>}
  </g>
}
function Box({node:n,focus,open,expand}){
  const [fill,stroke]=n.color
  const active=n.id===focus
  return <g transform={'translate('+n.x+' '+n.y+')'} role="button" tabIndex={0} aria-label={n.id}
    onClick={()=>n.count?expand(n.id):open(n.id)} onKeyDown={e=>{if(e.key==='Enter')n.count?expand(n.id):open(n.id)}} cursor="pointer" className="box">
    <title>{n.id}</title>
    <rect x="1" y="2" width={n.width} height={n.height} rx="4" fill={stroke}/>
    <rect width={n.width} height={n.height} rx="4" fill={fill} stroke={active?'#6621cd':stroke} strokeWidth={active?4:1.7}/>
    <text x={n.width/2} y="24" fontWeight="650" fontSize="15">{n.name.length>26?n.name.slice(0,21)+'…'+n.name.slice(-4):n.name}</text>
    <text x={n.width/2} y="42" fontSize="12" fill="#41384d">{n.count?n.count+(n.count===1?' file · ':' files · '):n.symbols.length?n.symbols.length+(n.symbols.length===1?' symbol · ':' symbols · '):''}{n.lines} {n.lines===1?'line':'lines'}</text>
  </g>
}
export default function Diagram({repo,focus,open,post}){
  const [graph,setGraph]=useState(null),[error,setError]=useState(false)
  const [layers,setLayers]=useState({}),[pen,draw]=useState(false)
  const layer=graph?.layer||'initial',ink=layers[layer]||[]
  function setInk(next){setLayers(prev=>({...prev,[layer]:typeof next==='function'?next(prev[layer]||[]):next}))}
  const touches=useRef(new Map()),ref=useRef(),drag=useRef(),moved=useRef(false)
  const [view,set]=useState({x:0,y:0,k:1})
  function fit(){set({x:0,y:0,k:1})}
  const [pivot,setPivot]=useState(null),[scope,setScope]=useState(null)
  function expand(name){setScope(name);setPivot(null);open(null)}
  useEffect(()=>{if(focus&&graph&&!graph.nodes.some(n=>!n.count&&n.id===focus)){setPivot(focus);setScope(null)}},[graph,focus])
  useEffect(()=>{
    let live=true
    layout(repo,pivot,scope).then(g=>{if(live){setGraph({...g,layer:JSON.stringify([pivot,scope])});fit()}}).catch(()=>{if(live)setError(true)})
    return ()=>{live=false}
  },[repo,pivot,scope])
  if(!graph)return <p className="waiting">{error?'Layout unavailable. Open Explorer to browse files.':'Arranging dependencies…'}</p>
  const {width:w,height:h,nodes,links,groups}=graph
  function point(e){
    return new DOMPoint(e.clientX,e.clientY).matrixTransform(ref.current.getScreenCTM().inverse())
  }
  function zoom(amount,p={x:view.x+w/view.k/2,y:view.y+h/view.k/2}){
    const k=Math.max(.35,Math.min(8,view.k*amount))
    set({x:p.x-(p.x-view.x)*view.k/k,y:p.y-(p.y-view.y)*view.k/k,k})
  }
  function down(e){
    if(e.pointerType==='touch'){
      touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
      if(touches.current.size>1){drag.current=null;moved.current=true;return}
    }
    const p=point(e)
    moved.current=false
    drag.current={p,view,clientX:e.clientX,clientY:e.clientY,scale:ref.current.getScreenCTM().a}
    if(pen){ref.current.setPointerCapture(e.pointerId);setInk([...ink,p.x+','+p.y])}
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
    if(!drag.current||!e.buttons)return
    const d=drag.current,dx=e.clientX-d.clientX,dy=e.clientY-d.clientY
    if(Math.hypot(dx,dy)<3&&!moved.current)return
    moved.current=true
    ref.current.setPointerCapture(e.pointerId)
    if(pen){
      const p=point(e)
      setInk(old=>[...old.slice(0,-1),old.at(-1)+' '+p.x+','+p.y])
    }else set({...d.view,x:d.view.x-dx/d.scale,y:d.view.y-dy/d.scale})
  }
  function up(e){
    touches.current.delete(e.pointerId)
    drag.current=null
  }
  function exportSvg(){
    const copy=ref.current.cloneNode(true)
    copy.setAttribute('viewBox','0 0 '+w+' '+h)
    copy.setAttribute('width',w);copy.setAttribute('height',h)
    copy.removeAttribute('class')
    download('traceboard-'+repo.revision+'.svg',new XMLSerializer().serializeToString(copy))
  }
  return <>
    <svg className="diagram" ref={ref} viewBox={[view.x,view.y,w/view.k,h/view.k].join(' ')}
      fontFamily="Segoe UI, sans-serif" textAnchor="middle" fill="#272033" style={{background:'#f1e8ff',cursor:pen?'crosshair':'grab',touchAction:'none'}}
      onWheel={e=>zoom(Math.exp(-e.deltaY*.0015),point(e))} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onClickCapture={e=>{if((moved.current&&e.detail!==0)||pen)e.stopPropagation();else if(e.target===ref.current)open(null)}}>
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10z" fill="#38303f"/></marker></defs>
      {groups.map(g=><g key={g.id} pointerEvents="none">
        <rect x={g.x} y={g.y} width={g.width} height={g.height} rx="8" fill="#fffdfb" fillOpacity=".83" stroke="#ded4ea"/>
        <text x={g.x+g.width/2} y={g.y+25} fontWeight="600" fontSize="15">{g.name}</text>
      </g>)}
      {links.map(e=><Link key={e.id} edge={e} focus={focus} open={open}/>)}
      {nodes.map(n=><Box key={n.id} node={n} focus={focus} open={open} expand={expand}/>)}
      {ink.map((p,i)=><polyline key={i} points={p} stroke="#e55133" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" pointerEvents="none"/>)}
    </svg>
    <div className="tools">
      <button className={pen?'':'purple'} title="Pan and inspect" onClick={()=>draw(false)}><MousePointer2/></button>
      <button className={pen?'purple':''} title="Draw" onClick={()=>draw(true)}><Pencil/></button>
      <button title="Undo stroke" disabled={!ink.length} onClick={()=>setInk(ink.slice(0,-1))}><Undo2/></button>
      <button title="Zoom out" onClick={()=>zoom(.8)}><Minus/></button><button title="Fit diagram" onClick={fit}><Maximize/>{Math.round(view.k*100)}%</button><button title="Zoom in" onClick={()=>zoom(1.25)}><Plus/></button>
      <button title="Export SVG" onClick={exportSvg}><Download/>Export</button>
    </div>
    <div className="count">
      {(scope||pivot)&&<button onClick={()=>expand(null)}>← Overview</button>}
      {focus&&pivot!==focus&&<button onClick={()=>{setScope(null);setPivot(focus)}}>Nearby files</button>}
      {nodes[0].count?nodes.length+' folders · '+repo.nodes.length+' files · Click a group to explore':nodes.length+' / '+repo.nodes.length+' files · '+links.length+' connections'}
      {links.some(e=>e.kind==='inferred')?' · Dashed links inferred':''}
    </div>
    {repo.enabled&&ink.length>0&&<Sketch key={ink.length} {...{ink,post,open}} nodes={nodes.map(n=>({...n,position:n}))}/>}
  </>
}
