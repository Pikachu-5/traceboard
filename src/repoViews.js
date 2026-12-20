import {neighborhoodLayout} from './neighborhood.js'
import {layout} from './layout.js'
import {repositoryProfile,repositoryGroups} from './repositoryProfile.js'
import {canvasViews} from './canvasActions.js'
export {repositoryProfile}

// A projection never mutates the snapshot or promotes a predicted link to
// static evidence. All modes share the same file IDs, source lines and pins.
const unique = list => [...new Set(list)]
const leaf = id => id.split('/').at(-1)
const folder = id => id.includes('/') ? id.split('/')[0] : 'Repository root'
const get = (map,id) => map.get(id)||[]
const noun = (n,word) => n+' '+word+(n===1?'':'s')
const relation = e => e.kind==='inferred'?'possible reference':e.kind==='include'?'include':e.kind==='reference'?'reference':'import'
const brief = e => e.kind==='inferred'?'hint':e.kind==='reference'?'ref':e.kind==='include'?'include':'import'

function indexOf(repo,scope) {
  const nodes = scope ? repo.nodes.filter(n=>folder(n.id)===scope) : repo.nodes
  const byId = new Map(nodes.map(n=>[n.id,n]))
  const edges = repo.edges.filter(e=>byId.has(e.source)&&byId.has(e.target))
  const incoming = new Map(), outgoing = new Map()
  for (const e of edges) {
    if (!incoming.has(e.target)) incoming.set(e.target,[])
    if (!outgoing.has(e.source)) outgoing.set(e.source,[])
    incoming.get(e.target).push(e)
    outgoing.get(e.source).push(e)
  }
  const weight = ({id,role}) => Math.min(8,get(outgoing,id).length)*3+Math.min(10,get(incoming,id).length)
    +(role==='entrypoint'?10:role==='source'?2:role==='test'?-5:-2)
  const ranked = nodes.slice().sort((a,b)=>weight(b)-weight(a))
  return {nodes,byId,edges,incoming,outgoing,ranked}
}

function entrypoint(idx,groups) {
  const connected = idx.ranked.filter(n=>n.role!=='test'&&get(idx.outgoing,n.id).length)
  const entry = connected.find(n=>n.role==='entrypoint' ||
    /^(Training|Routes|Controllers|Game loop|Application|Queries)$/.test(groups.get(n.id)))
  return (entry||connected[0]||idx.ranked.find(n=>get(idx.outgoing,n.id).length)||idx.ranked[0]).id
}

function neighborhood(idx,anchor) {
  const callers = get(idx.incoming,anchor), dependencies = get(idx.outgoing,anchor)
  const ids = [anchor]
  // A large set of consumers must not displace all of the dependencies.
  for (let i=0;i<Math.max(callers.length,dependencies.length);i++) {
    if (callers[i]) ids.push(callers[i].source)
    if (dependencies[i]) ids.push(dependencies[i].target)
  }
  return unique(ids)
}

function impactOf(idx,anchor) {
  const groups = new Map([[anchor,'Change site']])
  const colors = new Map([[anchor,1]])
  const references = []
  let frontier = [anchor]
  for (let hop=1;hop<=2;hop++) {
    const next = []
    for (const target of frontier) for (const e of get(idx.incoming,target)) {
      if (groups.has(e.source)) continue
      groups.set(e.source,hop===1?'Direct dependents':'Indirect dependents')
      colors.set(e.source,hop===1?3:5)
      references.push({id:e.source,line:e.line,label:(hop===1?'Direct':'Two hops')+' · '+relation(e)+' to '+leaf(e.target)})
      next.push(e.source)
    }
    frontier = next
  }
  const count = groups.size-1
  for (const e of get(idx.outgoing,anchor)) if (!groups.has(e.target)) {
    groups.set(e.target,'Dependencies')
    colors.set(e.target,0)
  }
  return {groups,colors,references,count}
}

// A direct chain, not a DFS visitation order: siblings are never joined just
// because an index happened to return them in adjacent positions.
function pathFrom(idx,start) {
  let best = [start], bestWeight = -1
  const visited = new Set(best), queue = [best]
  for (let i=0;i<queue.length;i++) {
    const path = queue[i]
    if (path.length>=8) continue
    for (const e of get(idx.outgoing,path.at(-1))) {
      if (visited.has(e.target)) continue
      visited.add(e.target)
      const next = [...path,e.target]
      queue.push(next)
      const node = idx.byId.get(e.target)
      const weight = next.length*10+(node.role==='source'?2:0)+(e.kind==='inferred'?0:1)
      if (weight>bestWeight) {best=next;bestWeight=weight}
    }
  }
  if (best.length===1 && get(idx.incoming,start).length) best=[get(idx.incoming,start)[0].source,start]
  return best
}

function sourcePath(idx,anchor,targets) {
  if (targets.length<2) return pathFrom(idx,anchor)
  // A selected pair may need intermediate files. Bounded, undirected search
  // for navigation only. Every arrow still points in the indexed direction.
  const path = [targets[0]]
  for (const end of targets.slice(1)) {
    const start = path.at(-1)
    const seen = new Set([start]), queue = [[start]]
    let segment
    for (let i=0;i<queue.length&&!segment;i++) {
      const prefix = queue[i], head = prefix.at(-1)
      if (prefix.length>5) continue
      for (const e of [...get(idx.outgoing,head),...get(idx.incoming,head)]) {
        const id = e.source===head ? e.target : e.source
        if (seen.has(id)||path.includes(id)) continue
        seen.add(id)
        const next = [...prefix,id]
        if (id===end) {segment=next.slice(1);break}
        if (!targets.includes(id)) queue.push(next)
      }
    }
    if (segment&&path.length+segment.length+targets.length-targets.indexOf(end)-1<=16) path.push(...segment)
    else path.push(end) // Explicit gap; no fabricated relationship.
  }
  return path
}

function orderedLinks(idx,ids) {
  const edges = []
  for (let i=1;i<ids.length;i++) {
    const a = ids[i-1], b = ids[i]
    const edge = get(idx.outgoing,a).find(e=>e.target===b) || get(idx.outgoing,b).find(e=>e.target===a)
    if (edge) edges.push(edge)
  }
  return edges
}

function comparison(idx,proposal,repo) {
  if (!proposal || !idx.byId.has(proposal.id) ||
      (proposal.revision!=null&&proposal.revision!==repo.revision)||
      (proposal.commit!=null&&proposal.commit!==repo.commit)) return null
  const {id,line,targetId,operation='modify'} = proposal
  if (!Number.isSafeInteger(line)||line<1||line>idx.byId.get(id).lines) return null
  if (!['insert','remove','modify'].includes(operation)) return null
  const edge = get(idx.outgoing,id).find(e=>e.target===targetId)
  if (operation!=='modify'&&(!edge||edge.line!==line)) return null
  const text = value => typeof value==='string'?value.trim().slice(0,300):''
  return {id,line,operation,targetId:operation==='modify'?null:targetId,
    title:text(proposal.title),alternative:text(proposal.alternative),kind:edge?.kind}
}

export function projectView(repo,{view='architecture',pivot,scope,focusId,targets=[],proposal,steps}={}) {
  if (!canvasViews.includes(view)) throw Error('Unsupported map view.')
  const profile = repositoryProfile(repo), buckets = repositoryGroups(repo)
  const idx = indexOf(repo,scope)
  if (!idx.nodes.length) throw Error('Empty scope')
  const requested = unique((targets||[]).filter(id=>idx.byId.has(id))).slice(0,12)
  const stepIds = unique((steps||[]).map(s=>s?.id).filter(id=>idx.byId.has(id))).slice(0,12)
  const change = comparison(idx,proposal,repo)
  const anchor = [(view==='compare'||view==='impact')&&change?.id,pivot,requested[0],focusId,stepIds[0]]
    .find(id=>idx.byId.has(id)) || entrypoint(idx,buckets)
  const presentation = {view,profile,strategy:profile.strategy,title:profile.title,anchor,
    description:'',steps:[],proposal:null,omitted:0}
  let ids, edges, total = idx.nodes.length
  let groups = new Map(), colors = new Map(), labels = new Map(), direction = 'DOWN'
  const explicit = unique([pivot,...requested].filter(id=>idx.byId.has(id)))
  const related = pivot&&idx.byId.has(pivot) ? neighborhood(idx,pivot) : null
  if (view==='architecture') {
    groups = buckets
    const ranked = related || idx.ranked.map(n=>n.id)
    // Start with one real representative per subsystem, not a screenful of
    // files from the most connected framework or the largest package.
    const representatives = new Map()
    for (const id of ranked) if (!representatives.has(groups.get(id))) representatives.set(groups.get(id),id)
    const cap = related?12:14
    const initial = unique([pivot,...representatives.values(),...ranked].filter(Boolean)).slice(0,cap)
    ids = explicit.every(id=>initial.includes(id))?initial:
      unique([...explicit,...representatives.values(),...ranked]).slice(0,Math.max(cap,explicit.length))
    total = unique([...explicit,...ranked]).length
    const palette = new Map()
    for (const id of ids) {
      const group = groups.get(id)
      if (!palette.has(group)) palette.set(group,palette.size%6)
      if (profile.strategy!=='structural') colors.set(id,palette.get(group))
    }
    presentation.description = profile.strategy==='structural'?'Grouped by source location.':'Suggested groups from indexed files.'
  } else if (view==='dependencies') {
    presentation.title = 'Dependencies'
    presentation.description = 'Arrows follow source references. Dashed links are inferred.'
    if (!explicit.length && !scope && idx.nodes.length>24)
      return {legacy:true,presentation}
    const ranked = related||idx.ranked.map(n=>n.id)
    ids = unique([...explicit,...ranked]).slice(0,related?Math.max(10,explicit.length):24)
    total = unique([...explicit,...ranked]).length
    if (related) direction='RIGHT'
  } else if (view==='impact'||view==='compare') {
    const impact = impactOf(idx,anchor)
    groups = impact.groups;colors = impact.colors
    const selected = unique([anchor,change?.targetId,...explicit,...groups.keys()].filter(id=>idx.byId.has(id)))
    total = selected.length
    ids = selected.slice(0,16)
    presentation.steps = impact.references.slice(0,32)
    presentation.title = view==='impact'?'Potential impact':'Design comparison'
    presentation.description = impact.count
      ? noun(impact.count,'dependent')+' within two hops. Static evidence only.'
      : 'No dependents found in this scope. Dynamic usage may be missing.'
    if (view==='compare') {
      presentation.proposal = change
      if (!change) presentation.description = 'Choose a file and preview a change in Plan.'
      else {
        groups.set(change.id,'Existing source')
        if (change.targetId) groups.set(change.targetId,'Current target')
      }
    }
    // A shallow comparison reads as a compact stack on phones as well as
    // desktop. Keep it deterministic so saved ink survives device changes.
    direction = ids.length<=5 ? 'DOWN':'RIGHT'
  } else {
    const ordered = requested.length>1 ? requested : stepIds.length>1&&!explicit.length
      ? unique([anchor,...stepIds]).slice(0,12) : []
    ids = sourcePath(idx,anchor,ordered)
    ids = unique([...ids,...explicit])
    edges = orderedLinks(idx,ids)
    for (const [i,e] of edges.entries()) labels.set(e,(i+1)+' · '+brief(e)+' L'+e.line)
    presentation.steps = edges.map(e=>({id:e.source,line:e.line,target:e.target,label:leaf(e.source)+' → '+leaf(e.target)+' · '+relation(e)}))
    presentation.title = view==='sequence'?'Source sequence':'Source path'
    const missing = ids.length-edges.length-1
    presentation.description = !edges.length ? 'No static path here. Select a connected file.'
      : missing ? noun(missing,'gap')+' in the selected path. Only indexed links are shown.'
      : view==='sequence'?'Reading order, not runtime order.':'Static links, not a recorded run.'
    for (const [i,id] of ids.entries()) {groups.set(id,'Source path'); colors.set(id,i%6)}
    total = ids.length
    direction = ids.length<=4?'RIGHT':'DOWN'
  }
  const chosen = new Set(ids)
  if (!edges) {
    edges = idx.edges.filter(e=>chosen.has(e.source)&&chosen.has(e.target))
    if (view==='dependencies'&&related) edges=edges.filter(e=>e.source===pivot||e.target===pivot)
    if (edges.length>65) {
      const priority = new Set([anchor,...explicit])
      const score = e => Number(priority.has(e.source))+Number(priority.has(e.target))
      edges.sort((a,b)=>score(b)-score(a))
    }
  }
  presentation.omitted = Math.max(0,total-ids.length)
  for (const edge of edges) if (edge.kind==='inferred'&&/\.sql$/i.test(edge.source)&&!labels.has(edge))
    labels.set(edge,'may reference')
  presentation.hiddenLinks = Math.max(0,edges.length-65)
  return {nodes:ids.map(id=>idx.byId.get(id)),edges:edges.slice(0,65),groups,colors,labels,direction,total,presentation}
}

// Sequence is a source-navigation ladder. Each row remains the actual file
// node, not a synthetic event. Missing relationships leave an explicit gap.
function sequenceLayout(p) {
  const width=390, height=56, spacing=124
  const nodes=p.nodes.map((n,i)=>({...n,name:(i+1)+'. '+leaf(n.id),x:68,y:24+i*spacing,width:254,height,
    color:i%2 ? ['#553943','#ffbe90'] : ['#473951','#d8bdeb']}))
  const byId=new Map(nodes.map(n=>[n.id,n]))
  const links=p.edges.map((e,i)=>{
    const s=byId.get(e.source), t=byId.get(e.target), down=s.y<t.y
    const x=width/2,text=p.labels.get(e)
    const startPoint={x,y:s.y+(down?height:0)},endPoint={x,y:t.y+(down?0:height)}
    return {...e,id:'e'+i,text,offset:{x:0,y:0},sections:[{id:'s'+i,startPoint,endPoint}],
      labels:[{text,width:160,height:18,x:x-80,y:(startPoint.y+endPoint.y)/2-9}]}
  })
  return {nodes,links,groups:[],width,height:nodes.at(-1).y+height+24}
}

export async function layoutView(repo,pivot,scope,options={}) {
  const p = projectView(repo,{...options,pivot,scope})
  if (p.legacy) return {...await layout(repo,pivot,scope),presentation:p.presentation}
  if(options.compact&&p.presentation.view==='flow')p.direction='DOWN'
  const graph = p.presentation.view==='sequence' ? sequenceLayout(p) : neighborhoodLayout(p,pivot,options.compact) ?? await layout(p,null,null,p)
  return {...graph,total:p.total,presentation:p.presentation}
}
