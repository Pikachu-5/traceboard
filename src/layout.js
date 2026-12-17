import ELK from 'elkjs/lib/elk.bundled.js'
const elk=new ELK()
const colors=[
 ['#d5ecff','#4575a0'],['#ffedb9','#ad7931'],['#d2f4e7','#398372'],['#ffdcdf','#a55563'],['#e6ddff','#7656a7'],['#ffe2c9','#ad6738']
]
export function overview(repo){
  const groups=new Map(),mapped=new Map()
  for(const n of repo.nodes){
    const parts=n.id.split('/')
    const folder=parts.length>1?parts[0]:'Repository root'
    if(!groups.has(folder))groups.set(folder,{id:folder,count:0,lines:0,symbols:[],first:n.id})
    const g=groups.get(folder)
    g.count++;g.lines+=n.lines;mapped.set(n.id,folder)
  }
  const links=new Map()
  for(const edge of repo.edges){
    const source=mapped.get(edge.source),target=mapped.get(edge.target)
    const key=JSON.stringify([source,target])
    if(source===target)continue
    if(!links.has(key))links.set(key,{source,target,kind:edge.kind,line:edge.line,anchor:edge.source,count:0})
    links.get(key).count++
  }
  return {nodes:[...groups.values()],edges:[...links.values()]}
}
export async function layout(repo,focus,scope){
  if(repo.nodes.length>32&&!focus&&!scope)repo=overview(repo)
  if(scope)repo={...repo,nodes:repo.nodes.filter(n=>(n.id.includes('/')?n.id.split('/')[0]:'Repository root')===scope)}
  if(!repo.nodes.length)throw Error('Empty scope')
  const weight=new Map()
  for(const e of repo.edges) for(const id of [e.source,e.target]) weight.set(id,(weight.get(id)||0)+1)
  const ranked=repo.nodes.slice().sort((a,b)=>(weight.get(b.id)||0)-(weight.get(a.id)||0))
  const roots=new Set([focus||ranked[0].id])
  for(let i=0;i<(focus?1:2);i++){
    const prev=new Set(roots)
    for(const e of repo.edges) if(prev.has(e.source)||prev.has(e.target)){
      roots.add(e.source);roots.add(e.target)
    }
  }
  const chosen=new Set(focus?[...roots].slice(0,8):ranked.slice(0,scope?24:32).map(n=>n.id))
  const groups=new Map(), lookup=new Map(),children=[]
  const nodes=repo.nodes.filter(n=>chosen.has(n.id))
  const ids=new Map(nodes.map((n,i)=>[n.id,'n'+i]))
  for(const n of nodes){
    const parts=n.id.split('/'),name=parts.pop()
    const key=n.count?'Top-level folders':parts.slice(0,2).join('/')||'Repository root'
    if(!groups.has(key)){
      const id='g'+groups.size
      const group={id,children:[],layoutOptions:{'elk.padding':'[top=44,left=22,bottom=22,right=22]'}}
      lookup.set(id,{name:key})
      groups.set(key,group);children.push(group)
    }
    const group=groups.get(key)
    const id=ids.get(n.id)
    lookup.set(id,{...n,name,color:colors[(n.count?nodes.indexOf(n):Number(group.id.slice(1)))%colors.length]})
    group.children.push({id,width:Math.max(150,Math.min(name.length,26)*8+38),height:56})
  }
  const edges=repo.edges.filter(e=>chosen.has(e.source)&&chosen.has(e.target)&&(!focus||e.source===focus||e.target===focus)).slice(0,65).map((e,i)=>{
    const id='e'+i
    const text=e.count?e.count+(e.count===1?' link':' links'):e.kind==='inferred'?'may import':e.kind==='reference'?'loads':e.target.endsWith('.css')?'styles':'imports'
    lookup.set(id,{...e,text})
    return {id,sources:[ids.get(e.source)],targets:[ids.get(e.target)],labels:[{text,width:6.5*text.length+10,height:18}]}
  })
  const graph=await elk.layout({id:'root',children,edges,layoutOptions:{
    'elk.algorithm':'layered','elk.direction':focus||scope?'RIGHT':'DOWN','elk.hierarchyHandling':'INCLUDE_CHILDREN',
    'elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'26','elk.layered.spacing.nodeNodeBetweenLayers':'52',
    'elk.layered.spacing.edgeNodeBetweenLayers':'15','elk.spacing.edgeEdge':'12','elk.padding':'[top=18,left=18,bottom=18,right=18]'
  }})
  const result={nodes:[],groups:[],links:[],width:graph.width,height:graph.height}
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
  return result
}
