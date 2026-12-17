import {layerName} from './workspace.js'

export const emptyCanvas = () => ({layer:layerName(),marks:[],pins:[]})
export const initBoard = canvas => ({past:[],canvas:canvas||emptyCanvas(),future:[]})
export const clamp = n => Math.round(Math.max(-50000, Math.min(50000, n))*10)/10
export const center = n => [n.x+n.width/2,n.y+n.height/2]
export const initialCamera = (view='architecture') => ({view,x:0,y:0,k:1})
export const onLayer = (canvas,item) => item.layer===canvas.layer &&
  (item.view||'architecture')===(canvas.camera?.view||'architecture')

// Reversing ink/pins on the visible layer must not also undo a pan, zoom
// or fit. Cross-layer history still opens the layer containing the edit.
function replayCanvas(current,saved) {
  return onLayer(current,{layer:saved.layer,view:saved.camera?.view})
    ? {...current,marks:saved.marks,pins:saved.pins} : saved
}

export function boardReducer(state, action) {
  const {canvas,past,future}=state
  if (action.type==='restore') return {...initBoard(action.canvas),restored:(state.restored||0)+1}
  // Moving a camera or changing views never enters the human undo stack.
  if (action.type==='layer') return {...state,canvas:{...canvas,layer:action.layer,
    camera:action.camera||initialCamera(canvas.camera?.view)}}
  if (action.type==='camera') return {...state,canvas:{...canvas,camera:action.camera}}
  const position={layer:canvas.layer,...(canvas.camera?.view&&canvas.camera.view!=='architecture'
    ? {view:canvas.camera.view} : {})}
  if (action.type==='undo') {
    if (!past.length) return state
    return {...state,past:past.slice(0,-1),canvas:replayCanvas(canvas,past.at(-1)),future:[canvas,...future]}
  }
  if (action.type==='redo') {
    if (!future.length) return state
    return {...state,past:[...past,canvas],canvas:replayCanvas(canvas,future[0]),future:future.slice(1)}
  }
  let next
  if (action.type==='mark') {
    if (canvas.marks.length>=100) return state
    next={...canvas,marks:[...canvas.marks,{...action.mark,...position}]}
  } else if (action.type==='pin') {
    const remaining=canvas.pins.filter(p=>!onLayer(canvas,p)||p.id!==action.id)
    if (remaining.length>=64) return state
    const pins=[...remaining,{...position,id:action.id,x:clamp(action.x),y:clamp(action.y)}]
    // Anchored ink follows the box in the same transaction, including during undo/redo.
    const marks=canvas.marks.map(mark=>mark.anchor===action.id && onLayer(canvas,mark)
      ? {...mark,points:mark.points.map(([x,y])=>[clamp(x+action.dx),clamp(y+action.dy)])} : mark)
    next={...canvas,pins,marks}
  } else if (action.type==='reset') {
    const outside = item=>!onLayer(canvas,item)
    next={...canvas,pins:canvas.pins.filter(outside),marks:canvas.marks.filter(outside)}
  } else return state
  return {...state,past:[...past.slice(-49),canvas],canvas:next,future:[]}
}

function contains(poly,[x,y]) {
  let inside=false
  for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const [ax,ay]=poly[i],[bx,by]=poly[j]
    if ((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) inside=!inside
  }
  return inside
}

function near([x,y],[ax,ay],[bx,by],radius) {
  const dx=bx-ax,dy=by-ay
  const k=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(x-ax-k*dx,y-ay-k*dy)<=radius
}

export const boxAt = (nodes, [x,y]) => nodes.find(n=>n.x<=x&&n.x+n.width>=x&&n.y<=y&&n.y+n.height>=y)
export function corners(points) {
  const [x1,y1]=points[0], [x2,y2]=points.at(-1)
  return [[x1,y1],[x2,y1],[x2,y2],[x1,y2]]
}

export function recognizeSelection(nodes, links, points, type) {
  const poly = type==='box'?corners(points):points
  const loop = type==='box'||type==='lasso'||(
    points.length>=6 && Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])<64)
  const found = new Set()
  const add = n=>{if(n&&!n.count)found.add(n.id)}
  if (loop) {
    for (const n of nodes) if (contains(poly,center(n))) add(n)
  }
  if (!found.size && (type==='arrow'||type==='pen'||type==='label')) {
    add(boxAt(nodes,poly[0]))
    add(boxAt(nodes,poly.at(-1)))
  }
  // If the user circles a wire rather than either endpoint, capture its cited source.
  const choices=[]
  if (!found.size && loop) {
    const avg=poly.reduce(([x,y],p)=>[x+p[0]/poly.length,y+p[1]/poly.length],[0,0])
    const radius=Math.max(8,Math.min(50,Math.hypot(...poly[0].map((p,i)=>p-avg[i]))/2))
    for (const e of links) {
      if (e.count) continue
      const hit = e.sections?.some(s=>{
        const pts=[s.startPoint,...s.bendPoints||[],s.endPoint].map(p=>[p.x+e.offset.x,p.y+e.offset.y])
        return pts.some((p,i)=>contains(poly,p)||(i>0&&near(avg,pts[i-1],p,radius)))
      })
      if (hit) {
        choices.push(e)
        found.add(e.source);found.add(e.target)
      }
    }
  }
  // Overlapping routes must be disambiguated before a question gets a target.
  return {targets:[...found].slice(0,12),edge:choices.length===1?choices[0]:null,choices,truncated:found.size>12}
}

// ELK routes remain authoritative for untouched nodes. A manual placement only
// re-routes incident links, with endpoints clipped to the actual rectangles.
function port(a,b) {
  const [x,y]=center(a), [tx,ty]=center(b),dx=tx-x,dy=ty-y
  const r=Math.max(Math.abs(dx)/(a.width/2),Math.abs(dy)/(a.height/2))||1
  return {x:x+dx/r,y:y+dy/r}
}
export function place(graph,pins) {
  if (!pins.length) return graph
  const positions=new Map(pins.map(p=>[p.id,p]))
  const nodes=graph.nodes.map(n=>{
    const p=positions.get(n.id)
    return p&&!n.count?{...n,x:p.x,y:p.y,pinned:true}:n
  })
  const byId=new Map(nodes.map(n=>[n.id,n]))
  const links=graph.links.map(e=>{
    const source=byId.get(e.source), target=byId.get(e.target)
    if (!source?.pinned&&!target?.pinned) return e
    const startPoint=port(source,target), endPoint=port(target,source)
    const labels=e.labels.map(l=>({...l,x:(startPoint.x+endPoint.x-l.width)/2,y:(startPoint.y+endPoint.y-l.height)/2}))
    return {...e,labels,offset:{x:0,y:0},sections:[{id:e.id,startPoint,endPoint}]}
  })
  return {...graph,nodes,links}
}

export function frame(graph,marks) {
  let left=0,top=0,right=graph.width,bottom=graph.height
  const include=(x,y)=>{
    left=Math.min(left,x-15);right=Math.max(right,x+15)
    top=Math.min(top,y-15);bottom=Math.max(bottom,y+15)
  }
  for (const n of graph.nodes) {include(n.x,n.y);include(n.x+n.width,n.y+n.height)}
  for (const mark of marks) for (const [x,y] of mark.points) {
    include(x,y)
    if (mark.text) {include(x+mark.text.length*4.5,y);include(x-mark.text.length*4.5,y)}
  }
  return {x:left,y:top,width:right-left,height:bottom-top}
}
