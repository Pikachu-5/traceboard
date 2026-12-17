import {recognizeSelection,corners} from './board.js'
import {leaf} from './workspace.js'
import {sensitive} from './investigation.js'

// Keep the review tied to the latest gesture, not the entire repository or
// all previous drawings. Numbering in the preview is the only model vocabulary.
export function sketchView(graph,marks,all=false) {
  const ink=all?marks:marks.slice(-1)
  const wanted=new Set()
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  const include=(x,y)=>{
    left=Math.min(x,left);top=Math.min(y,top);right=Math.max(x,right);bottom=Math.max(y,bottom)
  }
  for(const m of ink) {
    const {targets}=recognizeSelection(graph.nodes,graph.links,m.points,m.type)
    for(const id of targets)wanted.add(id)
    for(const [x,y] of m.points) {
      include(x,y)
      if(m.type==='label')include(x+m.text.length*10,y-20)
    }
  }
  const distance=n=>Math.hypot(Math.max(0,left-n.x-n.width,n.x-right),Math.max(0,top-n.y-n.height,n.y-bottom))
  const ranked=graph.nodes.filter(n=>!n.count).map(n=>({n,distance:distance(n)})).sort((a,b)=>
    Number(wanted.has(b.n.id))-Number(wanted.has(a.n.id)) || a.distance-b.distance)
  const nodes=ranked.filter((r,i)=>all||i<2||wanted.has(r.n.id)||r.distance<120).map(r=>r.n)
  const ids=new Set(nodes.map(n=>n.id))
  const links=graph.links.filter(e=>ids.has(e.source)&&ids.has(e.target))
  for(const n of nodes){include(n.x,n.y);include(n.x+n.width,n.y+n.height)}
  return {nodes,links,ink,wanted,bounds:{left,top,width:Math.max(1,right-left),height:Math.max(1,bottom-top)},
    unsafe:ink.some(m=>m.text&&sensitive(m.text))||nodes.some(n=>sensitive(leaf(n.id)))}
}

export function drawSketch(canvas,{nodes,links,ink,wanted,bounds},names=true) {
  const ctx=canvas.getContext('2d')
  const scale=Math.min(984/bounds.width,728/bounds.height,3)
  ctx.resetTransform();ctx.fillStyle='white';ctx.fillRect(0,0,1024,768)
  ctx.translate((1024-bounds.width*scale)/2,(768-bounds.height*scale)/2)
  ctx.scale(scale,scale);ctx.translate(-bounds.left,-bounds.top)
  ctx.strokeStyle='#606276';ctx.lineWidth=2
  for(const e of links) for(const s of e.sections||[]) {
    ctx.beginPath()
    for(const p of [s.startPoint,...s.bendPoints||[],s.endPoint])ctx.lineTo(p.x+e.offset.x,p.y+e.offset.y)
    ctx.stroke()
  }
  ctx.font='18px sans-serif';ctx.lineWidth=2
  nodes.forEach((n,i)=>{
    ctx.fillStyle=wanted.has(n.id)?'#e9e1ff':'white'
    ctx.fillRect(n.x,n.y,n.width,n.height);ctx.strokeRect(n.x,n.y,n.width,n.height)
    ctx.fillStyle='#212131';ctx.fillText(names?i+' '+leaf(n.id):String(i),n.x+8,n.y+33,n.width-16)
  })
  ctx.strokeStyle=ctx.fillStyle='#d94413';ctx.lineWidth=4
  for(const mark of ink){
    const points=mark.type==='box'?corners(mark.points):mark.points
    ctx.beginPath();points.forEach(([x,y])=>ctx.lineTo(x,y))
    if(mark.type==='box')ctx.closePath()
    if(mark.type==='label')ctx.fillText(mark.text,...points[0])
    if(mark.type==='arrow'){
      const [ax,ay]=points[0],[x,y]=points.at(-1),angle=Math.atan2(y-ay,x-ax)
      for(const d of [-0.5,0.5]){
        ctx.moveTo(x,y);ctx.lineTo(x-14*Math.cos(angle+d),y-14*Math.sin(angle+d))
      }
    }
    ctx.stroke()
  }
}
