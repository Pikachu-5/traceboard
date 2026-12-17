import {identity} from './evidence.js'
import {declaredOwners} from './ownership.js'

// Approved, explicitly selected metadata, not a Git log reader. Keep these
// values in this component's memory and out of hosted handoffs and model input.
export const historyLimit=1024*1024
const sha=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const number=n=>Number.isSafeInteger(n) && n>=0 && n<=10_000_000
const timestamp=t=>typeof t==='string' && t.length===24 && Number.isFinite(Date.parse(t)) && new Date(t).toISOString()===t
const shape=(v,keys)=>v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).every(k=>keys.includes(k))
const check=(ok,message)=>{if (!ok) throw Error(message)}

export function historyTemplate(repo) {
  return {type:'history',version:1,...identity(repo),origin:'',from:'',until:'',totalCommits:0,
    commits:[{sha:'',at:'',contributor:null,files:[{id:repo.nodes[0]?.id,added:0,removed:0}]}]}
}

export function parseHistory(repo,text) {
  check(typeof text==='string' && text.length<=historyLimit && new TextEncoder().encode(text).length<=historyLimit,
    'Select a history JSON file up to 1 MiB.')
  let data
  try { data=JSON.parse(text) } catch { throw Error('History must be valid JSON.') }
  check(shape(data,Object.keys(historyTemplate(repo))) && data.type==='history' && data.version===1,
    'Expected history v1. Remove other fields, including messages or contact details.')
  check(/^[a-f0-9]{64}$/.test(repo.digest) && Object.entries(identity(repo)).every(([k,v])=>data[k]===v),
    'History must match this exact repository, revision, digest and commit.')
  check(typeof data.origin==='string' && /^[\w .:/-]{1,100}$/.test(data.origin) && data.origin.trim() &&
    timestamp(data.from) && timestamp(data.until) && data.from<=data.until,'Supply a short source label and an ISO UTC time range.')
  check(Array.isArray(data.commits) && data.commits.length>0 && data.commits.length<=500 &&
    number(data.totalCommits) && data.totalCommits>=data.commits.length,'Supply 1–500 commits and the total commit count for that range.')
  const commits=[],ids=new Set(),aliases=new Set(),paths=new Set(repo.nodes.map(n=>n.id))
  let records=0
  for (const entry of data.commits) {
    check(shape(entry,['sha','at','contributor','files']) && typeof entry.sha==='string' && sha.test(entry.sha) &&
      !ids.has(entry.sha) && timestamp(entry.at) && entry.at>=data.from && entry.at<=data.until,
      'Use unique full commit hashes and timestamps inside the selected range.')
    ids.add(entry.sha)
    check(entry.contributor==null || typeof entry.contributor==='string' && /^[a-zA-Z0-9_-]{1,48}$/.test(entry.contributor),
      'Use anonymous contributor labels such as c01, or null. Do not supply email addresses.')
    if (entry.contributor) aliases.add(entry.contributor)
    check(Array.isArray(entry.files) && entry.files.length && (records+=entry.files.length)<=10000,
      'Each commit needs file counts. Limit history to 10,000 file records.')
    const seen=new Set(),files=[]
    let missing=0
    for (const item of entry.files) {
      check(shape(item,['id','added','removed']) && typeof item.id==='string' && item.id.length<=1024 &&
        !/[\\:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(item.id) &&
        item.id.split('/').every(s=>s && s!=='.' && s!=='..') && !seen.has(item.id) &&
        number(item.added) && number(item.removed),'Use distinct repository paths and nonnegative added/removed line counts per commit.')
      seen.add(item.id)
      if (paths.has(item.id)) files.push({id:item.id,added:item.added,removed:item.removed})
      else missing++ // Never retain off-snapshot paths.
    }
    commits.push({sha:entry.sha,at:entry.at,contributor:entry.contributor??null,files,missing})
  }
  return {origin:data.origin,from:data.from,until:data.until,total:data.totalCommits,commits,aliases:[...aliases].sort()}
}

export function ownershipLayer(repo,filter='') {
  const evidence=declaredOwners(repo),points=new Map(),aliases=new Set()
  for (const {id} of (evidence.source?repo.nodes:[])) {
    const rule=evidence.byFile.get(id)
    for (const owner of rule?.owners || []) aliases.add(owner)
    if (filter && !rule?.owners.includes(filter)) continue
    const owners=rule ? [...rule.owners,...(rule.withheld?['email withheld']:[])].join(', ') : ''
    points.set(id,{id,value:rule?.assigned?1:0,description:owners || (rule?'Explicitly cleared':'No supported match'),
      anchor:rule?{id:evidence.source,line:rule.line}:null})
  }
  return {points,aliases:[...aliases].sort(),evidence,unit:'declared files'}
}

export function churnLayer(history,filter='') {
  const points=new Map()
  let missing=0,records=0,commits=0,anonymous=0,total=0
  for (const commit of history.commits) {
    if (filter && commit.contributor!==filter) continue
    commits++; missing+=commit.missing; records+=commit.files.length+commit.missing
    if (!commit.contributor) anonymous++
    for (const {id,added,removed} of commit.files) {
      if (!points.has(id)) points.set(id,{id,value:0,added:0,removed:0,aliases:new Set(),samples:[]})
      const point=points.get(id)
      point.value+=added+removed; point.added+=added; point.removed+=removed; total+=added+removed
      if (commit.contributor) point.aliases.add(commit.contributor)
      point.samples.push({sha:commit.sha,at:commit.at,contributor:commit.contributor,added,removed})
    }
  }
  for (const p of points.values()) {
    p.description='+'+p.added+' / −'+p.removed+' · '+p.samples.length+' commits · '+p.aliases.size+' contributor aliases'
  }
  return {points,missing,records,commits,anonymous,total,unit:'lines changed'}
}

// Only consume runs accepted by the notebook's revision-bound trace parser.
// Count mapped events, not calls, durations, or guessed frequency from imports.
export function runtimeLayer(run,kind='') {
  const points=new Map(),kinds=new Set()
  let records=0,missing=0,gaps=0,first=Infinity,last=-Infinity,timed=0
  for (const event of run.events) {
    kinds.add(event.kind)
    gaps+=event.missingBefore
    if (kind && event.kind!==kind) continue
    records++
    if (event.offsetMs!=null) {timed++; first=Math.min(first,event.offsetMs); last=Math.max(last,event.offsetMs)}
    if (!event.mapped) {missing++; continue}
    if (!points.has(event.id)) points.set(event.id,{id:event.id,value:0,line:event.line,samples:[]})
    const point=points.get(event.id)
    point.value++
    point.samples.push({eventId:event.eventId,line:event.line,kind:event.kind,request:event.request})
  }
  for (const point of points.values()) point.description=point.value+' events · first listed at L'+point.line
  return {points,kinds:[...kinds].sort(),records,missing,gaps:Number.isSafeInteger(gaps)?gaps:'multiple',
    timed,first,last,unit:'mapped events'}
}

export function staticLayer(repo) {
  const points=new Map(repo.nodes.map(n=>[n.id,{id:n.id,value:0,samples:[]}]))
  let inferred=0
  for (const edge of repo.edges) {
    if (edge.kind==='inferred' || !points.has(edge.target)) {inferred++; continue}
    const point=points.get(edge.target)
    point.value++
    point.samples.push({id:edge.source,line:edge.line,kind:edge.kind})
  }
  for (const p of points.values()) p.description=p.value+' incoming static links'
  return {points,inferred,unit:'incoming links'}
}

// Aggregate from exact member paths; a folder label is not a file anchor.
export function heatForNodes(nodes,layer) {
  if (!layer) return []
  const visible=[]
  for (const node of nodes) {
    const members=node.members || [node.id]
    let value=0,covered=0
    for (const id of members) {
      const point=layer.points.get(id)
      if (point) { covered++; value+=point.value }
    }
    if (covered && value>0) visible.push({node,value,covered})
  }
  const peak=visible.reduce((max,row)=>Math.max(max,row.value),0)
  return visible.map(row=>({...row,ratio:row.value/peak}))
}
