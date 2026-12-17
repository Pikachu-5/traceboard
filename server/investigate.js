import {posix as path} from 'node:path'
import {rank} from '../src/investigation.js'
import {repositoryProfile} from '../src/repositoryProfile.js'
import {indexedPlan} from './agentPlans.js'
import {requireValue} from './errors.js'

const MAX_TOOLS = 6, MAX_STEPS = 12, MAX_IMPACT = 40

function graph(repo) {
  const outgoing = new Map(), incoming = new Map(), calls = new Map()
  function add(map,id,value) {
    if (!map.has(id)) map.set(id,[])
    map.get(id).push(value)
  }
  for (const e of repo.edges) {
    add(outgoing,e.source,e); add(incoming,e.target,e)
  }
  for (const call of repo.calls) add(calls,call.source,call)
  function adjacent(id,reverse) {
    return (reverse ? incoming : outgoing).get(id)||[]
  }
  function walk(starts,reverse) {
    const seen = new Set(starts), found = []
    let layer = starts
    for (let depth=1; depth<=2; depth++) {
      const next = []
      for (const base of layer) for (const e of adjacent(base,reverse)) {
        const id = reverse ? e.source : e.target
        if (seen.has(id)) continue
        seen.add(id); next.push(id)
        found.push({id,line:reverse ? e.line : 1,depth})
      }
      layer = next
    }
    return found
  }
  // A route through imports may run against their direction. Preserve the
  // original edge (and its actual line) rather than inventing call direction.
  function route(from,to) {
    const cameFrom = new Map([[from,null]])
    let layer = [from]
    for (let depth=1; depth<=5; depth++) {
      const next = []
      for (const current of layer) for (const reverse of [false,true]) for (const e of adjacent(current,reverse)) {
        const id = reverse ? e.source : e.target
        if (cameFrom.has(id)) continue
        cameFrom.set(id,{current,e})
        if (id === to) {
          const route = []
          for (let step = cameFrom.get(to); step; step = cameFrom.get(step.current)) route.unshift(step.e)
          return route
        }
        next.push(id)
      }
      layer = next
    }
    return []
  }
  return {walk,route,adjacent,calls}
}

function findChecks(repo,focus,upstream) {
  const tested = new Map(upstream.map(u => [u.id,u]))
  const stems = focus.map(id => path.basename(id,path.extname(id)).toLowerCase()).filter(s => s.length >= 3)
  const checks = []
  for (const n of repo.nodes) {
    if (n.role !== 'test') continue
    const related = tested.get(n.id)
    if (focus.includes(n.id)) checks.push({id:n.id,line:1,reason:'Selected test file',priority:0})
    else if (related) checks.push({id:n.id,line:related.line,reason:related.depth === 1 ? 'Direct reference to selected code' : 'Two-hop reference to selected code',priority:related.depth})
    else if (stems.some(stem => path.basename(n.id).toLowerCase().includes(stem)))
      checks.push({id:n.id,line:1,reason:'Similar filename only; verify relevance',priority:3})
  }
  return checks.sort((a,b) => a.priority-b.priority).slice(0,8).map(({priority,...rest}) => rest)
}

// When imports cannot explain a selected symbol, re-plan with a bounded
// identifier search. Do not turn candidate registrations into graph edges.
function references(repo,id,symbol) {
  if (!symbol || !/^[A-Za-z_]\w{2,79}$/.test(symbol.name)) return []
  const pattern=new RegExp('\\b'+symbol.name+'\\b','g')
  const found=[]
  for (const node of repo.nodes) {
    if (node.role === 'documentation' || node.role === 'manifest') continue
    const text=repo.files[node.id]
    pattern.lastIndex=0
    let match, count=0
    while ((match=pattern.exec(text)) && count++ < 4) {
      const before=text.slice(0,match.index)
      const line=before.split('\n').length
      if (node.id === id && line === symbol.line) continue
      const prefix=before.slice(before.lastIndexOf('\n')+1)
      const registration=/\b(?:on|addEventListener|register|subscribe|route|listen|connect)\s*\([^)]*$/.test(prefix)
      const call=/^\s*\(/.test(text.slice(pattern.lastIndex,pattern.lastIndex+32))
      found.push({id:node.id,line,priority:registration ? 2 : call ? 1 : 0,
        reason:registration ? 'possible registration' : call ? 'possible call' : 'identifier match'})
      if (found.length >= 64) break
    }
    if (found.length >= 64) break
  }
  return found.sort((a,b) => b.priority-a.priority).slice(0,3)
}

export function investigate(repo, {question='',id,line,targetId,targets=[]}) {
  requireValue(typeof question === 'string' && question.length <= 1200,'Enter a question of at most 1,200 characters.')
  const nodes = new Map(repo.nodes.map(n => [n.id,n]))
  requireValue(Array.isArray(targets) && targets.length <= 12,'Choose up to 12 files.')
  if (id != null) requireValue(nodes.has(id),'Choose a file in this snapshot.')
  const selected = [...new Set([targetId,...targets].filter(v => v != null))]
  requireValue(selected.length <= 12 && selected.every(t => nodes.has(t)),'Choose up to 12 files from this snapshot.')
  const steps = [], gaps = [...repo.notices], activity = [], seen = new Set(), links=[]
  function note(tool,detail) { activity.push({tool,detail}) }
  function step(id,line,caption,label='static') {
    const key = id+'\0'+line+'\0'+caption
    if (steps.length >= MAX_STEPS || seen.has(key)) return
    seen.add(key); steps.push({id,line,label,caption})
  }
  const query = question.trim()
  const profile=repositoryProfile(repo)
  const terms = query.toLowerCase()
  const relevant = str => terms.includes(str.toLowerCase())
  const hits = query ? rank(repo,query) : []
  note(query ? 'search' : 'entrypoints',query ? hits.length+' ranked file matches' : repo.suggestions.length+' starting points from the index')
  if (query && !hits.length) gaps.push('No lexical match for the question. Showing source context instead, not an inferred answer.')
  const intent=/\b(?:request|pipeline|workflow|flow|through|architecture|overview|stages|training|inference|how .*work)\b/i.test(query)
  const stages=profile.strategy==='structural'?[]:profile.stages.filter(s=>s.line>=1&&s.line<=nodes.get(s.id)?.lines&&
    !['Other source','Project setup','Tests','Guides'].includes(s.label))
  const preferred=stages.find(s=>terms.includes(s.label.toLowerCase().split(/[\s&]/)[0]))||
    stages.find(s=>/^(?:Routes|Training|Controllers|Game loop|Lexing|Application)$/.test(s.label))
  const root = id ?? selected[0] ?? (intent?preferred?.id:undefined) ?? hits[0]?.id ?? repo.suggestions[0].id
  const focus = [...new Set([root,...selected])]
  const start = nodes.get(root)
  const anchor = line ?? (intent && preferred?.id===root ? preferred.line : undefined) ?? hits.find(h => h.id === root)?.line ?? start.symbols[0]?.line ?? 1
  requireValue(Number.isInteger(anchor) && anchor > 0 && anchor <= start.lines,'The selected line does not exist in this revision.')
  const symbol = start.symbols.find(s => s.line === anchor)
  const targetSymbol = start.symbols.find(s => relevant(s.name)) ?? symbol ?? start.symbols.find(s => s.line >= anchor)
  const first = repo.suggestions.find(s => s.id === root)
  step(root,anchor,symbol ? 'Inspect '+symbol.name+' in this '+start.role+'.' :
    id ? 'Selected '+start.role+' in '+start.language+'.' : first?.reason || 'Start with this matching '+start.role+'.')
  note('inspect',focus.length+' selected file(s), anchored to '+repo.revision)
  const index = graph(repo)
  const upstream = index.walk(focus,true), downstream = index.walk(focus,false)
  const impact = {upstream:upstream.slice(0,MAX_IMPACT),downstream:downstream.slice(0,MAX_IMPACT)}
  note('references',upstream.length+' upstream, '+downstream.length+' downstream within two hops')
  if (upstream.length > MAX_IMPACT || downstream.length > MAX_IMPACT) gaps.push('Showing the first 40 files in each direction.')
  function explain(e) {
    if (links.length<8) links.push(e)
    const label = e.kind === 'inferred' ? 'hypothesis' : 'static'
    const relation = e.kind === 'import' ? 'imports' : e.kind === 'reference' ? 'references' : 'appears to reference'
    step(e.source,e.line,e.source+' '+relation+' '+e.target+'.',label)
    const candidates = index.calls.get(e.source)?.filter(c => c.target === e.target) || []
    const call = candidates.find(c => relevant(c.symbol)) || candidates.find(c => c.symbol === targetSymbol?.name) || candidates[0]
    if (call) {
      step(e.source,call.line,'Possible call to '+call.symbol+' through that binding. Check shadowing and dispatch.','hypothesis')
      const target = nodes.get(e.target).symbols.find(s => s.name === call.symbol)
      if (target) step(e.target,target.line,'Declaration named '+target.name+' in the linked file.')
    }
  }
  if (focus.length > 1) {
    let linked = 0
    for (const target of focus.slice(1)) {
      const path = index.route(root,target)
      if (!path.length) {
        gaps.push('No static connection within five hops from '+root+' to '+target+'.')
        continue
      }
      linked++
      for (const edge of path) explain(edge)
    }
    note('connect',linked+' of '+(focus.length-1)+' targets linked by static references')
  } else if (!id && !query) {
    for (const s of repo.suggestions.slice(1,5)) step(s.id,s.line,s.reason+'.')
  } else if (intent && !id) {
    for (const s of stages.slice(0,4))
      step(s.id,s.line,profile.title+': '+s.label+'. Inspect the source to verify this role.','hypothesis')
  }
  for (const hit of hits.filter(h => h.id !== root).slice(0,2)) {
    const doc=nodes.get(hit.id).role === 'documentation'
    step(hit.id,hit.line,(doc ? 'Documentation match, not execution evidence: ' : 'Related path, symbol or text: ')+hit.hits.join(', ').slice(0,180)+'.')
  }
  if (focus.length === 1) {
    const score = e => {
      const id = e.source === root ? e.target : e.source
      const hitsForPath = hits.find(hit => hit.id === id)?.score || 0
      const callMatches = index.calls.get(e.source)?.some(c => c.target === e.target && relevant(c.symbol))
      return hitsForPath + (callMatches ? 10 : 0)
    }
    const prioritize = links => links.map(e => ({e,score:score(e)})).sort((a,b) => b.score-a.score).map(item => item.e)
    const incoming = prioritize(index.adjacent(root,true)), outgoing = prioritize(index.adjacent(root,false))
    const callerFirst = /\b(?:who|caller|calls|affected|impact|upstream|break)\b/i.test(query)
    const links = callerFirst ? [...incoming.slice(0,3),...outgoing.slice(0,2)] : [...outgoing.slice(0,3),...incoming.slice(0,2)]
    for (const edge of links) explain(edge)
    if (!links.length) gaps.push('No resolved local links for this file. Dynamic dispatch and external packages are not traced.')
    if (targetSymbol && (!links.length || !incoming.length && callerFirst || /\b(?:callback|registered|registration|event|dispatch|listener)\b/i.test(query))) {
      const candidates = references(repo,root,targetSymbol)
      note('symbol references',candidates.length+' candidate sites for '+targetSymbol.name+'; no runtime dispatch inferred')
      for (const c of candidates) step(c.id,c.line,targetSymbol.name+': '+c.reason+'. Check the binding and registration before relying on it.','hypothesis')
      if (!candidates.length) gaps.push('No additional references found for '+targetSymbol.name+'. A trace or scenario would help.')
    }
  }
  const checks = findChecks(repo,focus,upstream)
  note('tests',checks.length+' candidate test files; none executed')
  if (!checks.length) gaps.push('No related test identified. Add a focused behavior check before changing the code.')
  const cycles = repo.cycles.filter(group => group.some(f => focus.includes(f)))
  const missing = repo.unresolved.filter(r => focus.includes(r.id))
  if (cycles.length) gaps.push('One or more selected files belong to a dependency cycle. Review initialization order.')
  if (missing.length) gaps.push(missing.length+' unresolved local or dynamic references in the selection.')
  if (repo.skipped) gaps.push(repo.skipped+' inventory items were not indexed. Other references may be missing.')
  if (steps.length === MAX_STEPS) gaps.push('Walkthrough limited to '+MAX_STEPS+' anchors. Narrow the selection for detail.')
  gaps.push('Static links do not show which code ran. No build, tests or runtime measurements were performed.')
  note('review',steps.length+' evidence anchors, '+gaps.length+' limitations')
  const plan=indexedPlan(repo,steps,query,links)
  return {revision:repo.revision,digest:repo.digest,commit:repo.commit,steps,activity,budget:{used:activity.length,limit:MAX_TOOLS},checks,gaps,impact,
    plan,provenance:{provider:'index',actions:'index',strategy:profile.strategy,executed:false}}
}
