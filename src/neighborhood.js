// Use deterministic coordinates within each layout. Switching to the compact
// layout is disabled on annotated boards. Live layers fingerprint node bounds.
const leaf=id=>id.split('/').at(-1)

export function neighborhoodLayout(p,pivot,compact=false) {
  const impact=['impact','compare'].includes(p.presentation.view)&&!p.presentation.proposal
  if(impact)pivot=p.presentation.anchor
  if((!impact&&p.presentation.view!=='architecture')||!pivot||p.nodes.length<4)return null
  const incoming=[], outgoing=[], direct=new Map(), cross=[]
  for(const e of p.edges) {
    const id=e.source===pivot?e.target:e.target===pivot?e.source:null
    if(!id||id===pivot||direct.has(id)){cross.push(e);continue}
    direct.set(id,e)
  }
  // Use the general layout for agent paths that reach beyond one hop.
  if(direct.size!==p.nodes.length-1)return null
  for(const n of p.nodes){
    if(n.id===pivot)continue
    const edge=direct.get(n.id)
    ;(edge.source===pivot?outgoing:incoming).push(n)
  }
  // Fan a large, one-way set of dependents across both sides. The edge's
  // own direction determines its arrowhead, even on the right-hand side.
  const split=incoming.length>6&&!outgoing.length
  if(impact&&!split)return null
  if(split)outgoing.push(...incoming.splice(Math.ceil(incoming.length/2)))
  if(Math.max(incoming.length,outgoing.length)>8)return null
  const both=incoming.length>0&&outgoing.length>0
  const card=232,gutter=121,margin=36,row=split?83:92
  const portrait=compact&&both
  const count=Math.max(incoming.length,outgoing.length)
  const width=portrait?568:2*margin+card+(both?2:1)*(card+gutter)
  const height=portrait?count*87+173:Math.max(360,count*row+60)
  const mid=height/2+14
  const hubX=incoming.length?margin+card+gutter:margin
  const box=(n,x,y,kind)=>({...n,x,y,width:card,height:kind==='hub'?86:68,name:leaf(n.id),kind,
    group:p.groups.get(n.id),color:kind==='hub'?['#ffbc83','#ffe2ae']:kind==='in'||split?['#473951','#d8bdeb']:['#51393d','#ffbb8f']})
  const hub=box(p.nodes.find(n=>n.id===pivot),portrait?(width-card)/2:hubX,portrait?18:mid-43,'hub')
  const nodes=[hub],links=[],groups=[]
  function column(items,left) {
    if(!items.length)return
    const heading=split?'Dependents '+(left?'1–'+incoming.length:incoming.length+1+'–'+(incoming.length+outgoing.length)):left?'Incoming':'Outgoing'
    const inward=left||split
    if(portrait){
      // Both directions share the hub above the two file lists. Keep separate
      // tracks in the centre gutter so a wire still has its own click target.
      const x=left?22:width-card-22
      groups.push({id:left?'in':'out',heading:true,name:heading,labelX:x+card/2,y:119,labelChars:24})
      items.forEach((item,i)=>{
        const y=193+i*87
        nodes.push(box(item,x,y-34,left?'in':'out'))
        const track=width/2+(left?-1:1)*(4+(items.length-i-1)*3.3)
        const route=[{x:track,y:104},{x:track,y},{x:left?x+card:x,y}]
        if(inward)route.reverse()
        links.push({...direct.get(item.id),id:'direct'+links.length,offset:{x:0,y:0},labels:[],rail:inward?'in':'out',
          sections:[{startPoint:route[0],bendPoints:[route[1]],endPoint:route[2]}]})
      })
      return
    }
    const x=left?margin:width-margin-card
    const count=items.length
    const cy=mid-(count-1)*row/2
    groups.push({id:left?'in':'out',heading:true,name:heading,labelX:x+card/2,y:cy-74,labelChars:24})
    items.forEach((item,i)=>{
      const y=cy+i*row
      const n=box(item,x,y-34,left?'in':'out')
      nodes.push(n)
      const e=direct.get(item.id)
      const offset=i-(count-1)/2
      const entry={x:left?hubX:hubX+card,y:mid+offset*10}
      const end={x:left?x+card:x,y}
      const bend=entry.x+(left?-1:1)*(gutter*.64-15*Math.abs(offset))
      const route=[entry,{x:bend,y:entry.y},{x:bend,y},end]
      if(inward)route.reverse()
      links.push({...e,id:'direct'+links.length,offset:{x:0,y:0},labels:[],rail:inward?'in':'out',
        sections:[{startPoint:route[0],bendPoints:route.slice(1,3),endPoint:route[3]}]})
    })
  }
  if(impact&&!portrait)groups.push({id:'anchor',name:'Change site',heading:true,labelX:hubX+card/2,y:mid-90,labelChars:24})
  column(incoming,true)
  column(outgoing,false)
  // Secondary references can be revealed without rearranging the files.
  const byId=new Map(nodes.map(n=>[n.id,n]))
  cross.forEach((e,i)=>{
    const from=byId.get(e.source),to=byId.get(e.target)
    const outer=n=>n.kind==='in'?-1:1
    const port=(n,dy)=>({x:n.x+(outer(n)>0?n.width:0),y:n.y+n.height/2+dy})
    const a=port(from,9),b=port(to,-9)
    const shift=(point,n)=>({...point,x:point.x+outer(n)*(portrait?7+(i%4)*3:11+(i%5)*4)})
    const m=shift(a,from),k=shift(b,to)
    const bridge=outer(from)===outer(to)?[]:[{x:m.x,y:9+i%5*3},{x:k.x,y:9+i%5*3}]
    links.push({...e,id:'cross'+i,offset:{x:0,y:0},labels:[],secondary:true,
      sections:[{startPoint:a,bendPoints:[m,...bridge,k],endPoint:b}]})
  })
  return {nodes,links,groups,width,height}
}
