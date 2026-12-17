// Local, in-memory source only. Never retain snapshot handles, model requests,
// board edits or an implicit chain of whole workspaces inside a repository.
const revisionKey = repo => JSON.stringify([repo.digest, repo.commit ?? null])
const eligible = repo => repo && !repo.hosted && (repo.access==null || repo.access==='public') &&
  (repo.connector==null || ['github','gitlab','bitbucket','zip'].includes(repo.connector))
const provider = repo => repo.connector || (repo.mode==='github'?'github':repo.mode)
const sameProject = (a,b) => eligible(a) && eligible(b) && provider(a)===provider(b) && a.name === b.name &&
  a.mode === b.mode && ['workspace','folder','archive','github'].includes(a.mode) &&
  (a.scope || '') === (b.scope || '') && a.digest && b.digest

export function advanceShelf(old,previous,current) {
  if (!sameProject(previous,current)) return []
  const keep = old.filter(s => sameProject(s,current) && revisionKey(s)!==revisionKey(current))
  if (revisionKey(previous) === revisionKey(current)) return keep
  const {name,mode,scope,connector,digest,commit,revision} = previous
  const snapshot = Object.freeze({
    name,mode,scope,connector,digest,commit,revision,
    files:Object.freeze({...previous.files}),
    nodes:Object.freeze(previous.nodes.map(({id,hash})=>Object.freeze({id,hash}))),
    partial:Boolean(previous.omitted || previous.skipped || previous.coverage?.pending)
  })
  return [snapshot,...keep.filter(s=>revisionKey(s)!==revisionKey(previous))].slice(0,3)
}

function byHash(nodes) {
  const groups = new Map()
  for (const {id,hash} of nodes) {
    if (!/^[0-9a-f]{64}$/.test(hash || '')) continue
    if (!groups.has(hash)) groups.set(hash,[])
    groups.get(hash).push(id)
  }
  return groups
}

// No location or line is silently remapped. A move here means a unique,
// byte-for-byte match in the selected sets, not a claim about Git history.
export function compareSnapshots(before,after) {
  if (!sameProject(before,after)) return null
  const oldHashes=byHash(before.nodes),newHashes=byHash(after.nodes)
  const rows=[],moved=new Set()
  const counts={Added:0,Removed:0,Changed:0,Moved:0,Unchanged:0}
  function add(kind,from,to,ambiguous=false) {
    rows.push({kind,from,to,ambiguous}); counts[kind]++
  }
  for (const {id,hash} of before.nodes) {
    if (Object.hasOwn(after.files,id)) {
      add(before.files[id]===after.files[id]?'Unchanged':'Changed',id,id)
      continue
    }
    const matches=newHashes.get(hash) || []
    const target=matches[0]
    if (matches.length===1 && oldHashes.get(hash)?.length===1 && !Object.hasOwn(before.files,target) &&
      before.files[id]===after.files[target]) {
      add('Moved',id,target)
      moved.add(target)
    } else add('Removed',id,null,matches.length>0)
  }
  for (const {id,hash} of after.nodes) {
    if (!Object.hasOwn(before.files,id) && !moved.has(id)) add('Added',null,id,oldHashes.has(hash))
  }
  rows.sort((a,b)=>Number(a.kind==='Unchanged')-Number(b.kind==='Unchanged') ||
    (a.to||a.from).localeCompare(b.to||b.from))
  return {rows,counts,ambiguous:rows.filter(row=>row.ambiguous).length,
    partial:Boolean(before.partial||after.omitted||after.skipped||after.coverage?.pending||after.scope)}
}
