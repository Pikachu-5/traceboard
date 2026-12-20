import {readFile,readdir} from 'node:fs/promises'
import {crc32} from 'node:zlib'
import {createHash} from 'node:crypto'
import yauzl from 'yauzl'
import {analyze} from './analyze.js'
import {ApiError,requireValue,unavailable} from './errors.js'

export const limits = {files:1500,bytes:8_000_000,file:180_000,archive:25_000_000,entries:25_000}
const sha = /^[a-f0-9]{40}$/
const text = /\.(?:[cm]?[jt]sx?|py|html|css|scss|json|md|rs|go|java|kt|cs|swift|rb|php|c|cpp|cc|h|hpp|toml|yaml|yml|sql|vue|svelte|sh|txt|dart|scala|lua|xml|gradle|zig|ex|r|csproj)$/i
const special = /(?:^|\/)(?:readme|license|dockerfile|makefile|go\.mod)$/i
const privatePath = /(^|\/)(?:\.|.*(?:secrets?|credentials|private[_.-]?key)|(?:id_rsa|id_ed25519|passwd|passwords?)(?:$|\.))/i
const generated = /(^|\/)(?:(?:node_modules|dist|build|target|vendor|coverage|output|__pycache__|venv|out|obj)\/|package-lock\.json$|pnpm-lock\.yaml$|.*\.min\.)/i
const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})

export function validPath(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 1024 && id.isWellFormed() &&
    !/[\\:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(id) &&
    id.split('/').every(part => part && part !== '.' && part !== '..' && part.length <= 255)
}
const ownershipPaths = new Set(['CODEOWNERS','.github/CODEOWNERS','docs/CODEOWNERS'])
export function sourceDirectory(id) {
  return id === '.github' || (!privatePath.test(id) && !generated.test(id+'/'))
}
export function collection(name, scope='') {
  const files = Object.create(null), seen = new Set()
  const coverage = {enumerated:0,selected:0,parsed:0,unreadable:0,excluded:0,pending:0,reasons:{},placeholders:[]}
  let bytes = 0
  function skip(reason, group='excluded', id) {
    if (id && coverage.placeholders.length < 100) coverage.placeholders.push({id,reason})
    coverage[group]++
    coverage.reasons[reason] = (coverage.reasons[reason]||0)+1
    return false
  }
  return {
    skip,
    accept(id,size,link=false) {
      requireValue(validPath(id),'Unsafe or invalid file path.')
      const key = id.normalize('NFC')
      requireValue(!seen.has(key),'The import contains duplicate file paths.')
      seen.add(key)
      requireValue(++coverage.enumerated <= limits.entries,'Inventory exceeds 25,000 files. Choose a smaller folder.',413,'IMPORT_LIMIT')
      if (scope && !id.startsWith(scope+'/')) return skip('outsideScope')
      if (privatePath.test(id) && !ownershipPaths.has(id)) return skip('private')
      if (link) return skip(link==='submodule'?'submodule':'link','excluded',id)
      if (generated.test(id)) return skip('generated')
      if (!text.test(id) && !special.test(id) && !ownershipPaths.has(id)) return skip('unsupported','excluded',id)
      if (!Number.isSafeInteger(size) || size < 0 || size > limits.file) return skip('oversize','excluded',id)
      if (coverage.selected >= limits.files || bytes + size > limits.bytes) return skip('budget','pending',id)
      bytes += size
      return true
    },
    add(id,buf,unreserved=false) {
      // Some pinned tree APIs omit size metadata. Apply the same limits to
      // the received bytes before they can enter the index.
      if(unreserved){
        if(buf.length>limits.file)return skip('oversize','excluded',id)
        if(coverage.selected>=limits.files||bytes+buf.length>limits.bytes)return skip('budget','pending',id)
        bytes+=buf.length
      }
      if (buf.includes(0)) return skip('binary','unreadable',id)
      let code
      try { code = decoder.decode(buf) } catch { return skip('encoding','unreadable',id) }
      if (code.startsWith('version https://git-lfs.github.com/spec/v1')) return skip('lfs','excluded',id)
      files[id] = code; coverage.selected++
    },
    finish() {
      requireValue(coverage.selected,scope ? 'No supported text files in that folder. Use a repository-relative folder path.' : 'No supported text files found.')
      const repo = analyze(name,files)
      coverage.parsed = repo.nodes.filter(n => n.analysis === 'parsed').length
      if (coverage.reasons.budget) repo.notices.push('Only part of the inventory fits the 1,500-file / 8 MB limit. Narrow the folder to inspect the remaining files.')
      return {...repo,coverage,skipped:coverage.enumerated-coverage.selected,scope,commit:null}
    }
  }
}

export async function workspace() {
  const c = collection('traceboard')
  async function walk(dir) {
    for (const item of await readdir(dir,{withFileTypes:true})) {
      const id = dir === '.' ? item.name : dir+'/'+item.name
      if (dir === '.' && !['index.html','package.json','README.md','src','server','tests','infra'].includes(id)) continue
      if (item.isDirectory() && !privatePath.test(id) && !generated.test(id+'/')) await walk(id)
      if (!item.isFile()) continue
      const buf = await readFile(id)
      if (c.accept(id,buf.length)) c.add(id,buf)
    }
  }
  await walk('.')
  return c.finish()
}

// The hosted image has a read-only source tree. Analyze it once before it
// accepts traffic. File contents are strings, but each request must own the
// file dictionary and graph it will pin in the actor's snapshot cache.
export async function prepareBundledWorkspace() {
  const {files,...graph}=await workspace()
  return ()=>({...structuredClone(graph),files:Object.assign(Object.create(null),files)})
}

export function folder({name,files}) {
  requireValue(typeof name === 'string' && name.trim() && name.length <= 255 && !/[\x00-\x1f]/.test(name),'Enter a project name.')
  requireValue(files && typeof files === 'object' && !Array.isArray(files),'Expected a collection of source files.')
  const c = collection(name)
  for (const id of Object.keys(files).sort()) {
    const code = files[id]
    requireValue(typeof code === 'string' && code.isWellFormed(),'Expected UTF-8 source text.')
    if (c.accept(id,Buffer.byteLength(code))) c.add(id,Buffer.from(code))
  }
  return c.finish()
}

export function locator(url) {
  const error = 'Enter a public github.com/owner/repo URL or a tree, commit, pull or issues link.'
  requireValue(typeof url === 'string' && url.length <= 1024,error)
  const match = /^(?:https:\/\/github\.com\/)?([a-z\d-]+)\/([\w.-]+?)(?:\.git)?(?:\/(tree|commit|issues|pull)\/([\w./-]+?))?\/?$/i.exec(url.trim())
  requireValue(match && !['.','..'].includes(match[2]) && (!match[4] || validPath(match[4])),error)
  const [,owner,repo,tag,value] = match, kind = tag?.toLowerCase()
  if (['pull','issues'].includes(kind)) requireValue(/^\d{1,12}$/.test(value),'Expected an issue or pull request number.')
  if (kind === 'commit') requireValue(/^[\da-f]{7,40}$/i.test(value),'Expected a commit SHA.')
  return {name:owner+'/'+repo,kind,value}
}

export async function readBounded(response, max, message, onChunk) {
  if (Number(response.headers.get('content-length')||0) > max) {
    await response.body?.cancel()
    throw new ApiError(message,413,'IMPORT_LIMIT')
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    onChunk?.(chunk.length)
    requireValue((size += chunk.length) <= max,message,413,'IMPORT_LIMIT')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
function githubFailure(status) {
  if ([403,429].includes(status)) throw new ApiError('GitHub access is restricted or rate-limited. Retry later or import a local folder.',429,'GITHUB_LIMIT',true)
  if (status === 404 || status === 422) throw new ApiError('Public repository, reference or ticket not found. Check the URL and visibility.',404,'NOT_FOUND')
  throw unavailable('GitHub could not complete the request. Retry or import a folder instead.')
}

export async function readArchive(bytes,name,commit,scope='',signal) {
  const c = collection(name,scope)
  let zip
  try {
    requireValue(bytes.length <= limits.archive,'Archive exceeds 25 MB.',413,'IMPORT_LIMIT')
    const open = () => yauzl.fromBufferPromise(bytes,{lazyEntries:true,strictFileNames:true,validateEntrySizes:true})
    zip = await open()
    const comment = String(zip.comment||'').trim()
    // Only a trusted upstream resolution supplies a commit. User archives may
    // carry arbitrary comments and are always identified by their content.
    requireValue(commit === null || !comment || comment === commit,'Archive does not match the requested commit.',409,'COMMIT_MISMATCH')
    requireValue(zip.entryCount <= limits.entries,'Archive has too many entries. Import a smaller folder.',413,'IMPORT_LIMIT')
    let root,wrapped=commit!==null
    if (!wrapped) {
      // Accept both flat ZIPs and a single project wrapper. Never strip a
      // hidden or generated directory and accidentally unhide its contents.
      for await (const entry of zip.eachEntry()) {
        signal?.throwIfAborted()
        const [prefix,...parts] = entry.fileName.split('/')
        root ??= prefix
        if (root!==prefix || !parts.length || !validPath(prefix) || prefix.startsWith('.') || !sourceDirectory(prefix)) root=''
      }
      wrapped=!!root && scope!==root && !scope.startsWith(root+'/')
      zip.close()
      zip=await open()
    }
    for await (const entry of zip.eachEntry()) {
      signal?.throwIfAborted()
      const [prefix,...parts] = entry.fileName.split('/')
      root ??= prefix
      requireValue(!wrapped || (prefix === root && validPath(prefix) && parts.length),'Archive has no single project root.')
      const id = wrapped ? parts.join('/') : entry.fileName
      if (!id || id.endsWith('/')) continue
      const mode = (entry.externalFileAttributes >>> 16)&0xf000
      if (!c.accept(id,entry.uncompressedSize,mode === 0xe000 ? 'submodule' : mode !== 0 && mode !== 0x8000)) continue
      const stream = await zip.openReadStreamPromise(entry)
      const data = []
      let size = 0
      for await (const chunk of stream) {
        signal?.throwIfAborted()
        requireValue((size += chunk.length) <= entry.uncompressedSize,'Archive entry exceeds its declared size.')
        data.push(chunk)
      }
      const buf = Buffer.concat(data)
      requireValue(size === entry.uncompressedSize && crc32(buf) === entry.crc32,'Archive entry failed its integrity check.')
      c.add(id,buf)
    }
    return {...c.finish(),commit}
  } catch (error) {
    if (error instanceof ApiError || signal?.aborted) throw error
    throw new ApiError('Invalid or unsupported source archive.',422,'INVALID_ARCHIVE')
  } finally { zip?.close() }
}

// A large monorepo should not force a full checkout. When the compressed
// archive exceeds its budget, walk ONLY the requested path in the pinned tree.
// Each raw object is verified against the Git blob id before decoding; remote
// URLs from the repository or API are never followed. No Git hooks are run.
export async function readScopedTree({name,commit,scope,signal,metadata,readBlob}) {
  const parts=scope ? scope.split('/') : []
  requireValue(parts.length <= 12,'Use a folder within the first 12 levels, or import it locally.')
  const c=collection(name,scope)
  let reads=0, incomplete=false
  async function tree(ref,recursive=false) {
    requireValue(++reads <= 20,'Tree lookup limit reached. Choose a narrower folder.',413,'IMPORT_LIMIT')
    const result=await metadata('git/trees/'+ref+(recursive ? '?recursive=1' : ''),false,8_000_000)
    requireValue(Array.isArray(result?.tree),'GitHub did not provide a valid tree.')
    return result
  }
  let ref=commit
  for (const part of parts) {
    const current=await tree(ref)
    const child=current.tree.find(e => e.path === part && e.type === 'tree')
    requireValue(child && typeof child.sha === 'string' && sha.test(child.sha),
      current.truncated ? 'GitHub could not enumerate this path. Import a local folder.' : 'Folder not found at the pinned commit.')
    ref=child.sha
  }
  const recursive=await tree(ref,true)
  let entries=[]
  if (!recursive.truncated) entries=recursive.tree
  else {
    // Never treat a truncated recursive response as the complete inventory.
    // Fetch non-recursive subtrees until the request budget is exhausted.
    const queue=[{ref,prefix:''}]
    while (queue.length && reads < 20 && entries.length < limits.entries) {
      const {ref,prefix}=queue.shift()
      const directory=await tree(ref)
      if (directory.truncated) incomplete=true
      for (const e of directory.tree) {
        requireValue(validPath(e.path) && !e.path.includes('/'),'Invalid tree entry.')
        const relative=prefix+e.path
        if (e.type === 'tree') {
          if (sourceDirectory(scope ? scope+'/'+relative : relative)) {
            requireValue(typeof e.sha === 'string' && sha.test(e.sha),'Invalid subtree identifier.')
            queue.push({ref:e.sha,prefix:relative+'/'})
          } else incomplete=true
        } else entries.push({...e,path:relative})
      }
    }
    incomplete ||= queue.length > 0
  }
  const files=[]
  for (const entry of entries) {
    if (entry.type === 'tree') continue
    requireValue(validPath(entry.path),'Invalid tree entry.')
    const id=scope ? scope+'/'+entry.path : entry.path
    const link=entry.type === 'commit' || entry.mode === '160000' ? 'submodule' : entry.mode === '120000'
    if (!c.accept(id,entry.size,link)) continue
    requireValue(entry.type === 'blob' && typeof entry.sha === 'string' && sha.test(entry.sha),'Invalid source object.')
    if (files.length >= 160) { c.skip('remoteBudget','pending',id); continue }
    files.push({id,size:entry.size,oid:entry.sha})
  }
  let cursor=0
  const stop=new AbortController()
  const streamSignal=AbortSignal.any([signal,stop.signal])
  async function worker() {
    while (cursor < files.length) {
      const {id,size,oid}=files[cursor++]
      let buf
      if (readBlob) buf=await readBlob(oid,streamSignal)
      else {
        const path=id.split('/').map(encodeURIComponent).join('/')
        const response=await fetch('https://raw.githubusercontent.com/'+name+'/'+commit+'/'+path,{signal:streamSignal,redirect:'error'})
        if (!response.ok) githubFailure(response.status)
        buf=await readBounded(response,limits.file,'Source object exceeds 180 KB.')
      }
      const actual=createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex')
      requireValue(buf.length === size && actual === oid,'GitHub object does not match the pinned tree.',409,'COMMIT_MISMATCH')
      c.add(id,buf)
    }
  }
  try { await Promise.all(Array.from({length:Math.min(files.length,4)},worker)) }
  finally { stop.abort() }
  const repo=c.finish()
  repo.coverage.complete=!incomplete && !repo.coverage.pending
  if (incomplete) repo.notices.push('GitHub returned a partial tree. The total number of files is unknown; choose a narrower scope.')
  if (repo.coverage.reasons.remoteBudget) repo.notices.push('Remote read limit reached (160 files). Choose a narrower scope or import locally.')
  if (scope) repo.notices.push('Fetched the selected folder from the pinned Git tree. Counts cover this folder only.')
  return {...repo,commit}
}

export async function github(url,side='head',scope='',abort) {
  const {name,kind,value} = locator(url)
  requireValue(['head','base'].includes(side),'Expected the pull request base or head.')
  requireValue(typeof scope === 'string','Expected a project-relative folder.')
  scope = scope.trim().replace(/\/+$/,'')
  requireValue(!scope || validPath(scope),'Use a relative folder path, such as packages/web.')
  const signal = AbortSignal.any([AbortSignal.timeout(35_000),...(abort ? [abort] : [])])
  async function metadata(resource,optional=false,max=2_000_000) {
    const resolveCommit=resource.startsWith('commits/')
    const res = await fetch('https://api.github.com/repos/'+name+'/'+resource,{
      headers:{Accept:resolveCommit ? 'application/vnd.github.sha' : 'application/vnd.github+json','User-Agent':'Traceboard-repo-viewer'},
      redirect:'error',signal
    })
    if (optional && [404,422].includes(res.status)) { await res.body?.cancel(); return null }
    if (!res.ok) githubFailure(res.status)
    const data=(await readBounded(res,max,'GitHub metadata is too large.')).toString().trim()
    return resolveCommit && sha.test(data) ? {sha:data} : JSON.parse(data)
  }
  try {
    let ref = value || 'HEAD', ticket = null, commit
    if (kind === 'pull' || kind === 'issues') {
      const data = await metadata((kind === 'pull' ? 'pulls' : 'issues')+'/'+value)
      ticket = {number:value,title:String(data.title||'').slice(0,300),kind}
      if (kind === 'pull') {
        requireValue(sha.test(data.base?.sha) && sha.test(data.head?.sha),'Missing pull request commit.')
        ticket.base = data.base.sha; ticket.head = data.head.sha
        commit = ref = ticket[side]
      } else ref = 'HEAD'
    }
    if (!commit) {
      // Try the longest matching ref first ('feat/ui' may be a branch, not a folder).
      const parts = ref.split('/')
      let depth = parts.length
      for (let tries = 0; tries < 6 && depth; tries++,depth--) {
        const candidate = parts.slice(0,depth).join('/')
        const result = await metadata('commits/'+encodeURIComponent(candidate),kind === 'tree' && depth > 1)
        if (!result) continue
        ref = candidate; commit = result.sha
        if (!scope) scope = parts.slice(depth).join('/')
        break
      }
    }
    requireValue(typeof commit === 'string' && sha.test(commit),'Could not pin this reference. Use a full commit link plus an optional folder.')
    if (kind==='commit') requireValue(commit.startsWith(value.toLowerCase()),'GitHub resolved a different commit.',409,'COMMIT_MISMATCH')
    // Never download by floating branch after resolving the SHA.
    const res = await fetch('https://codeload.github.com/'+name+'/zip/'+commit,{signal,redirect:'error'})
    if (!res.ok) githubFailure(res.status)
    let repo
    try {
      const bytes = await readBounded(res,limits.archive,'Archive exceeds 25 MB. Choose a repository subfolder or a smaller local folder.')
      repo=await readArchive(bytes,name,commit,scope,signal)
    } catch (error) {
      if (!scope || error.code !== 'IMPORT_LIMIT') throw error
      repo=await readScopedTree({name,commit,scope,signal,metadata})
    }
    return {...repo,ticket,ref,side,connector:'github'}
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (signal.aborted) throw new ApiError('GitHub import timed out or was cancelled.',408,'IMPORT_TIMEOUT',true)
    throw unavailable('Could not fetch the public repository. Check connectivity or import a folder instead.')
  }
}
