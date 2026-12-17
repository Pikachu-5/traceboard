// Keep the layout engine out of the critical sign-in and import bundle.
let engine
const overviewLimit=24
const colors=[
 ['#d5ecff','#4575a0'],['#ffedb9','#ad7931'],['#d2f4e7','#398372'],['#ffdcdf','#a55563'],['#e6ddff','#7656a7'],['#ffe2c9','#ad6738']
]
export function overview(repo){
  const groups=new Map(),mapped=new Map()
  for(const n of repo.nodes){
    const parts=n.id.split('/')
    const folder=parts.length>1?parts[0]:'Repository root'
    if(!groups.has(folder))groups.set(folder,{id:folder,count:0,lines:0,symbols:[],first:n.id,members:[]})
    const g=groups.get(folder)
    g.count++;g.lines+=n.lines;g.members.push(n.id);mapped.set(n.id,folder)
  }
  const links=new Map()
  for(const edge of repo.edges){
    const source=mapped.get(edge.source),target=mapped.get(edge.target)
    const key=JSON.stringify([source,target])
    if(!source||!target||source===target)continue
    if(!links.has(key))links.set(key,{source,target,kind:edge.kind,line:edge.line,anchor:edge.source,targetId:edge.target,count:0})
    links.get(key).count++
  }
  return {nodes:[...groups.values()],edges:[...links.values()]}
}
export async function layout(repo,focus,scope,projection={}){
  if(repo.nodes.length>overviewLimit&&!focus&&!scope)repo=overview(repo)
  if(scope)repo={...repo,nodes:repo.nodes.filter(n=>(n.id.includes('/')?n.id.split('/')[0]:'Repository root')===scope)}
  if(!repo.nodes.length)throw Error('Empty scope')
  const weight=new Map()
  for(const e of repo.edges) for(const id of [e.source,e.target]) weight.set(id,(weight.get(id)||0)+1)
  const ranked=repo.nodes.slice().sort((a,b)=>(weight.get(b.id)||0)-(weight.get(a.id)||0))
  const neighbours = new Set([focus])
  if (focus) {
    const incoming = [], outgoing = []
    for (const e of repo.edges) {
      if (e.source === focus) outgoing.push(e.target)
      if (e.target === focus) incoming.push(e.source)
    }
    // Give importers and dependencies room on the same canvas.
    for (let i=0; i<Math.max(incoming.length,outgoing.length); i++) {
      if (incoming[i]) neighbours.add(incoming[i])
      if (outgoing[i]) neighbours.add(outgoing[i])
    }
  }
  const chosen = new Set(focus ? [...neighbours].slice(0,10) : ranked.slice(0,scope?20:32).map(n=>n.id))
  const groups=new Map(), lookup=new Map(),children=[]
  const nodes=repo.nodes.filter(n=>chosen.has(n.id))
  const ids=new Map(nodes.map((n,i)=>[n.id,'n'+i]))
  for(const n of nodes){
    const parts=n.id.split('/'),name=parts.pop()
    const key=projection.groups?.get(n.id)||(n.count?'Project folders':parts.slice(0,2).join('/')||'Repository root')
    if(!groups.has(key)){
      const id='g'+groups.size
      const group={id,children:[],layoutOptions:{
        'elk.padding':'[top=44,left=22,bottom=22,right=22]',
        'elk.layered.nodePlacement.bk.fixedAlignment':'BALANCED',
        'elk.layered.spacing.nodeNodeBetweenLayers':'62',
        'elk.spacing.nodeNode':'24'
      }}
      lookup.set(id,{name:key})
      groups.set(key,group);children.push(group)
    }
    const group=groups.get(key)
    const id=ids.get(n.id)
    const palette={entrypoint:1,test:2,configuration:3,manifest:4,documentation:5,source:0}
    const color=projection.colors?.get(n.id)??(n.count?nodes.indexOf(n):palette[n.role]??Number(group.id.slice(1)))
    lookup.set(id,{...n,name,color:colors[color%colors.length]})
    group.children.push({id,width:Math.max(150,Math.min(name.length,26)*8.6+42),height:56})
  }
  const edges=repo.edges.filter(e=>chosen.has(e.source)&&chosen.has(e.target)&&(!focus||e.source===focus||e.target===focus)).slice(0,65).map((e,i)=>{
    const id='e'+i
    const text=projection.labels?.get(e)||(e.count?e.count+(e.count===1?' link':' links'):e.kind==='inferred'?'may import':e.kind==='reference'?'loads':e.kind==='include'?'includes':e.target.endsWith('.css')?'styles':'imports')
    lookup.set(id,{...e,text})
    return {id,sources:[ids.get(e.source)],targets:[ids.get(e.target)],labels:[{text,width:6.5*text.length+10,height:18}]}
  })
  const {default:elk}=await (engine??=import('./elk.js'))
  const graph=await elk.layout({id:'root',children,edges,layoutOptions:{
    'elk.algorithm':'layered','elk.direction':projection.direction||(focus||scope?'RIGHT':'DOWN'),'elk.hierarchyHandling':'INCLUDE_CHILDREN',
    'elk.layered.nodePlacement.bk.fixedAlignment':'BALANCED',
    'elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'26','elk.layered.spacing.nodeNodeBetweenLayers':'52',
    'elk.layered.spacing.edgeNodeBetweenLayers':'15','elk.spacing.edgeEdge':'12','elk.padding':'[top=18,left=18,bottom=18,right=18]'
  }})
  const result={nodes:[],groups:[],links:[],width:graph.width,height:graph.height,total:focus?neighbours.size:repo.nodes.length}
  const origins=new Map()
  function walk(node,x,y){
    origins.set(node.id,{x,y})
    for(const child of node.children||[]){
      const item={...child,...lookup.get(child.id),x:x+child.x,y:y+child.y}
      result[child.children?'groups':'nodes'].push(item)
      walk(child,item.x,item.y)
    }
  }
  walk(graph,0,0)
  function paths(node){
    for(const edge of node.edges||[]){
      const offset=origins.get(edge.container||node.id)
      result.links.push({...edge,...lookup.get(edge.id),offset})
    }
    node.children?.forEach(paths)
  }
  paths(graph)
  // Leave room for wires that cross a group's top padding.
  for(const g of result.groups) {
    const y=g.y+20,crossings=[]
    for(const e of result.links)for(const s of e.sections||[]){
      const pts=[s.startPoint,...s.bendPoints||[],s.endPoint]
      for(let i=1;i<pts.length;i++){
        const a=pts[i-1],b=pts[i],x=e.offset.x+a.x
        if(a.x===b.x&&x>g.x&&x<g.x+g.width&&Math.min(a.y,b.y)+e.offset.y<=y+10&&Math.max(a.y,b.y)+e.offset.y>=y-10)
          crossings.push(x)
      }
    }
    const boundaries=[g.x,...crossings.sort((a,b)=>a-b),g.x+g.width]
    let free=0
    for(let i=1;i<boundaries.length;i++) {
      const size=boundaries[i]-boundaries[i-1]
      if(size>free){free=size;g.labelX=boundaries[i-1]+size/2}
    }
    g.labelChars=Math.max(3,Math.floor((free-16)/9))
  }
  return result
}
