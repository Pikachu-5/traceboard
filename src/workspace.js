import {createTwoFilesPatch, applyPatch} from 'diff'

export const pathRoot = 'Repository root'
export const layerName = (pivot = null, scope = null) => JSON.stringify([pivot,scope])
export const folderOf = id => id.includes('/') ? id.split('/')[0] : pathRoot
export const leaf = id => id?.split('/').at(-1)
export const bytes = text => new TextEncoder().encode(text).length

// Reject at the picker as well as at the server: excluded bytes must not leave this browser.
const textFile = /\.(?:[cm]?[jt]sx?|py|html|css|scss|json|md|rs|go|java|kt|cs|swift|rb|php|c|cpp|cc|h|hpp|toml|yaml|yml|sql|vue|svelte|sh|txt|dart|scala|lua|xml|gradle|zig|ex|r|csproj)$/i
const special = /(?:^|\/)(?:readme|license|dockerfile|makefile|go\.mod)$/i
const privatePath = /(^|\/)(?:\.|.*(?:secrets?|credentials|private[_.-]?key)|(?:id_rsa|id_ed25519|passwd|passwords?)(?:$|\.))/i
const generated = /(^|\/)(?:(?:node_modules|dist|build|target|vendor|coverage|output|__pycache__|venv|out|obj)\/|package-lock\.json$|pnpm-lock\.yaml$|.*\.min\.)/i
const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})

function reason(id, size) {
  if (!id || id.length>1024 || /[\\:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(id) ||
    id.split('/').some(part=>!part||part.length>255)) return 'Unsafe path'
  // Three exact declarative paths only. Do not expose arbitrary hidden files.
  const declaration = ['.github/CODEOWNERS','CODEOWNERS','docs/CODEOWNERS'].includes(id)
  if ((!declaration&&privatePath.test(id))||generated.test(id)) return 'Private or generated'
  if (size > 180000) return 'Over 180 KB'
  if (!declaration&&!textFile.test(id)&&!special.test(id)) return 'Unsupported format'
}

export function previewFolder(list) {
  const reasons = new Map(), items = []
  for (const file of list) {
    const id = file.webkitRelativePath.split('/').slice(1).join('/')
    const why = reason(id, file.size)
    if (why) reasons.set(why,(reasons.get(why)||0)+1)
    else items.push({id,file})
  }
  items.sort((a,b)=>a.id.localeCompare(b.id))
  return {name:list[0]?.webkitRelativePath.split('/')[0],items,reasons:[...reasons],total:list.length}
}

export async function readFolder(preview, selected, signal, progress) {
  const files = Object.create(null)
  if (!selected.length || selected.length > 1500 || selected.reduce((sum,x)=>sum+x.file.size,0)>8e6) {
    throw Error('Choose 1–1,500 files, up to 8 MB of text.')
  }
  let skipped = 0
  // Read a bounded batch at a time; never execute, parse as HTML, or import the selected module.
  for (let i=0; i<selected.length; i+=20) {
    signal.throwIfAborted()
    const batch = selected.slice(i,i+20)
    const values = await Promise.all(batch.map(async ({file})=>{
      const raw=await file.arrayBuffer()
      try{return decoder.decode(raw)}catch{return null}
    }))
    signal.throwIfAborted()
    values.forEach((text,j)=>{
      if (text===null || text.includes('\0') || text.startsWith('version https://git-lfs.github.com/spec/v1')) skipped++
      else files[batch[j].id]=text
    })
    progress(i+batch.length)
  }
  if (!Object.keys(files).length) throw Error('No supported text files in this selection.')
  return {body:{name:preview.name,files},omitted:preview.total-selected.length+skipped}
}

export function searchFiles(repo, query, language, kind) {
  const term = query.trim().toLowerCase(), hits = []
  for (const n of repo.nodes) {
    if (language && language !== (n.language||n.ext)) continue
    const symbols = new Map(n.symbols.map(s=>[s.line,s.name]))
    const add = (line, text, type)=>hits.push({id:n.id,line,text,type})
    if ((!kind||kind==='path') && n.id.toLowerCase().includes(term)) add(1,n.id,'path')
    if (!kind||kind==='symbol') {
      for (const s of n.symbols) {
        if (s.name.toLowerCase().includes(term)) add(s.line,s.name,'symbol')
        if (hits.length>=150) break
      }
    }
    if (kind==='code'||(!kind&&term)) {
      let count=0
      for (const [index,s] of repo.files[n.id].split('\n').entries()) {
        const at = s.toLowerCase().indexOf(term)
        if (at<0||(!kind&&symbols.get(index+1)?.toLowerCase().includes(term))) continue
        add(index+1,s.slice(Math.max(0,at-24),at+64).trim(),'code')
        if (++count===5 || hits.length>=150) break
      }
    }
    if (hits.length>=150) break
  }
  return hits.slice(0,150)
}

export function nearby(repo, id) {
  return {
    upstream:repo.edges.filter(e=>e.target===id).map(e=>({id:e.source,line:e.line,kind:e.kind,depth:1})),
    downstream:repo.edges.filter(e=>e.source===id).map(e=>({id:e.target,line:1,kind:e.kind,depth:1}))
  }
}

export function suggestedTests(repo,id,checks=[]) {
  const found = new Set(checks.map(c=>c.id))
  const stem = leaf(id)?.split('.')[0].toLowerCase()
  return repo.nodes.filter(n=>n.id!==id&&(/(__tests__|(?:^|\/)tests?\/|[._]test[._]|[._]spec[._]|test_|_test\.|tests?\.)/i.test(n.id)||n.role==='test'))
    .map(n=>({id:n.id,score:(found.has(n.id)?8:0)+(leaf(n.id).toLowerCase().includes(stem)?4:0)+(folderOf(n.id)===folderOf(id)?1:0)}))
    .sort((a,b)=>b.score-a.score).map(n=>n.id)
}

export function startProposal(repo,{id,line},question,checks) {
  return {id,line,title:question.slice(0,300),alternative:'',invariant:'',scenario:'',rollback:'',tests:suggestedTests(repo,id,checks).slice(0,3)}
}

export function safePath(id) {
  return !!id && !/[\u0000-\u001f\u007f\\:"]/.test(id) && !id.split('/').some(part=>!part||part==='..'||part==='.')
}

// Textareas use LF even when the snapshot is CRLF. Preserve uniform original endings;
// refuse a bad/expensive diff rather than exporting a patch that cannot round trip.
export function editPreview(repo,id,edited) {
  const source = repo.files[id]
  if (!safePath(id)) return {issue:'This path cannot be represented in a safe patch.'}
  const crlf = source.includes('\r\n') && !/(^|[^\r])\n/.test(source)
  const after = crlf ? edited.replace(/\r?\n/g,'\r\n') : edited
  if (after===source) return {diff:'',after}
  try {
    const diff = createTwoFilesPatch('a/'+id,'b/'+id,source,after,repo.revision,'proposal',{context:3,timeout:350})
    if (!diff || !diff.includes('@@ ') || applyPatch(source,diff)!==after) {
      return {issue:'Could not verify that this diff applies cleanly. Try a smaller edit.'}
    }
    const lines = diff.split('\n').slice(3)
    return {diff,after,added:lines.filter(s=>s.startsWith('+')).length,removed:lines.filter(s=>s.startsWith('-')).length}
  } catch {
    return {issue:'Could not build a reversible diff for this file.'}
  }
}

export async function digest(text) {
  const raw = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join('')
}

export function reviewedModel(repo,feature) {
  const c=repo.capabilities
  const region=c?.region||'us-east-1', model=c?.models?.[feature]||'Amazon Bedrock'
  return model+' via '+region+(model.startsWith('us.')?' (may route within the US)':'')
}

export function supports(repo,feature) {
  return Boolean(repo.capabilities ? repo.capabilities[feature] : repo.enabled && feature!=='patch')
}
