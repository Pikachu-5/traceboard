import {createHash} from 'node:crypto'
import {ApiError,requireValue,unavailable} from './errors.js'
import {collection,github,limits,readArchive,readBounded,sourceDirectory,validPath} from './import.js'
import {appSource} from './githubApp.js'

const sha=/^[a-f0-9]{40}$/
const labels={gitlab:'GitLab',bitbucket:'Bitbucket'}
const hostedProject=/^https:\/\/(gitlab\.com|bitbucket\.org)\/([\w./-]+?)\/?$/i
const linkError='Use a GitLab.com project, tree or commit URL, or a Bitbucket.org repository, src or commits URL.'
const encodePath=value=>value.split('/').map(encodeURIComponent).join('/')
const projectPart=value=>/^[\w-][\w.-]{0,99}$/.test(value) && !value.endsWith('.')

function folderScope(value='') {
  requireValue(typeof value==='string','Expected a project-relative folder.')
  const scope=value.trim().replace(/\/+$/,'')
  requireValue(!scope || validPath(scope) && sourceDirectory(scope),'Use a relative source folder, such as packages/web.')
  return scope
}

export function projectLocator(url) {
  const match=typeof url==='string' && url.length<=1024 && hostedProject.exec(url.trim())
  requireValue(match && validPath(match[2]),linkError)
  const host=match[1].toLowerCase(), parts=match[2].split('/')
  const gitlab=host==='gitlab.com'
  const marker=gitlab ? parts.indexOf('-') : 2
  const project=parts.slice(0,marker<0 ? parts.length : marker)
  const route=marker<0 ? [] : parts.slice(marker+(gitlab ? 1 : 0))
  project[project.length-1]=project.at(-1)?.replace(/\.git$/i,'')
  const slug=project.join('/')
  requireValue(project.length>=2 && project.length<=12 && project.every(projectPart) && slug.length<=230,linkError)
  requireValue(!gitlab || marker<0 || route.length,linkError)
  const tag=route.shift(), value=route.join('/')
  const kind=tag===(gitlab?'tree':'src')?'tree':tag===(gitlab?'commit':'commits')?'commit':null
  requireValue(!tag || (kind && validPath(value)),linkError)
  if (kind==='commit') requireValue(/^[a-f0-9]{7,40}$/i.test(value),'Expected a commit SHA.')
  return {connector:gitlab?'gitlab':'bitbucket',name:host+'/'+slug,slug,kind,value}
}

function upstream(connector,signal) {
  const label=labels[connector]
  let requests=0, total=0
  // Include bytes consumed before a per-response cap rejects the transfer.
  // Archive fallback and oversize-blob handling must not swallow this limit.
  const account=length=>requireValue((total+=length)<=30_000_000,
    'Source requests exceeded 30 MB. Narrow the selection.',413,'IMPORT_TOTAL_LIMIT')
  async function bytes(url,cap,{optional=false,abort=signal,skipOversize=false}={}) {
    abort.throwIfAborted()
    requireValue(++requests<=128,'Remote lookup limit reached. Choose a smaller folder.',413,'IMPORT_LIMIT')
    const response=await fetch(url,{redirect:'error',signal:abort,credentials:'omit'})
    if (!response.ok) {
      await response.body?.cancel()
      if (optional && [404,422].includes(response.status)) return null
      if (response.status===406 && connector==='gitlab' && new URL(url).pathname.endsWith('/repository/archive.zip'))
        throw new ApiError('The GitLab archive representation is unavailable.',406,'ARCHIVE_UNAVAILABLE')
      if ([403,429].includes(response.status)) throw new ApiError(label+' access denied or rate-limited. Try a local import.',429,'PROVIDER_LIMIT',true)
      if ([401,404,422].includes(response.status)) throw new ApiError('Public '+label+' project, folder or reference not found.',404,'NOT_FOUND')
      throw unavailable(label+' is not responding. Retry later.')
    }
    let data
    try { data=await readBounded(response,cap,label+' response is too large. Choose a smaller source.',account) }
    catch(error) {
      // Only an individual oversized blob is skippable. Never swallow the
      // request-count or aggregate byte limits as an ordinary file exclusion.
      if(skipOversize && error.code==='IMPORT_LIMIT')return null
      throw error
    }
    abort.throwIfAborted()
    return data
  }
  async function json(url,optional=false) {
    const data=await bytes(url,1_000_000,{optional})
    if (data===null) return null
    const result=JSON.parse(data.toString('utf8'))
    requireValue(result && typeof result==='object' && !Array.isArray(result),label+' returned invalid metadata.')
    return result
  }
  return {bytes,json}
}

async function resolveRef({kind,value},scope,defaultBranch,resolve) {
  const path=value||defaultBranch
  requireValue(validPath(path),'No default branch found. Include an explicit branch or commit.')
  const parts=path.split('/')
  for (let depth=parts.length;depth>0 && depth>parts.length-6;depth--) {
    const ref=parts.slice(0,depth).join('/')
    const result=await resolve(encodeURIComponent(ref),kind==='tree' && depth>1)
    if (result===null) continue
    requireValue(typeof result==='string' && sha.test(result),'Unable to pin the selected commit.')
    if (kind==='commit') requireValue(result.startsWith(value.toLowerCase()),'Unexpected commit identity.',409,'COMMIT_MISMATCH')
    return {commit:result,ref,scope:scope||folderScope(parts.slice(depth).join('/'))}
  }
  throw new ApiError('Reference not found. Use a commit link and enter the subfolder separately.',404,'NOT_FOUND')
}

async function gitlabTree(api,name,pinned,bytes,signal) {
  const c=collection(name,pinned.scope), blobs=[]
  let incomplete=false
  for(let page=1;page<=24;page++){
    const query='ref='+pinned.commit+'&recursive=true&per_page=100&page='+page+
      (pinned.scope?'&path='+encodeURIComponent(pinned.scope):'')
    const values=JSON.parse((await bytes(api+'tree?'+query,1_000_000)).toString('utf8'))
    requireValue(Array.isArray(values)&&values.length<=100,'Invalid GitLab tree.',409,'COMMIT_MISMATCH')
    for(const entry of values){
      signal.throwIfAborted()
      const id=entry?.path
      requireValue(validPath(id)&&(!pinned.scope||id.startsWith(pinned.scope+'/')),
        'GitLab tree did not match the requested source scope.',409,'COMMIT_MISMATCH')
      if(entry.type==='tree')continue
      if(entry.type==='commit'||entry.mode==='160000'){c.accept(id,0,'submodule');continue}
      if(entry.mode==='120000'){c.accept(id,0,true);continue}
      requireValue(entry.type==='blob'&&['100644','100755'].includes(entry.mode)&&sha.test(entry.id),
        'Invalid GitLab source object.',409,'COMMIT_MISMATCH')
      // Record exclusions without making blob requests for private, generated,
      // unsupported or linked paths. The tree doesn't include byte lengths.
      if(!c.accept(id,0))continue
      if(blobs.length>=80){c.skip('remoteBudget','pending',id);continue}
      blobs.push({id,oid:entry.id})
    }
    if(values.length<100)break
    if(page===24)incomplete=true
  }
  // Unlike Bitbucket, the listing lacks sizes. Fetch at most four objects
  // at a time, but reserve bytes in tree order so network timing cannot
  // change which files survive the 8 MB cap or alter the snapshot digest.
  const stop=new AbortController(), abort=AbortSignal.any([signal,stop.signal])
  async function read({oid}) {
    const data=await bytes(api+'blobs/'+oid+'/raw',limits.file,{abort,skipOversize:true})
    if(data===null)return null
    const actual=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')
    requireValue(actual===oid,'GitLab file does not match its pinned tree object.',409,'COMMIT_MISMATCH')
    return data
  }
  try {
    for(let i=0;i<blobs.length;i+=4) {
      const batch=blobs.slice(i,i+4)
      const results=await Promise.all(batch.map(read))
      abort.throwIfAborted()
      for(const [j,{id}] of batch.entries()) {
        if(results[j]===null)c.skip('oversize','excluded',id)
        else c.add(id,results[j],true)
      }
    }
  } finally { stop.abort() }
  const repo=c.finish()
  repo.coverage.complete=!incomplete&&!repo.coverage.pending
  repo.notices.push('GitLab ZIP was unavailable; selected text came from verified Git objects at the pinned commit.')
  if(!repo.coverage.complete)repo.notices.push('Partial GitLab tree: at most 24 pages and 80 blob reads. Narrow the scope to inspect more.')
  return repo
}

async function gitlab(project,scope,signal) {
  const {name,slug}=project
  const {json,bytes}=upstream('gitlab',signal)
  const base='https://gitlab.com/api/v4/projects/'
  const info=await json(base+encodeURIComponent(slug))
  requireValue(info.visibility==='public' && info.path_with_namespace?.toLowerCase()===slug.toLowerCase() &&
    Number.isSafeInteger(info.id) && info.id>0,'Only the requested public GitLab project can be imported.',403,'SOURCE_ACCESS')
  const api=base+info.id+'/repository/'
  const pinned=await resolveRef(project,scope,info.default_branch,async(ref,optional)=>{
    const result=await json(api+'commits/'+ref,optional)
    return result===null?null:result.id
  })
  let repo
  try{
    const zip=await bytes(api+'archive.zip?sha='+pinned.commit+'&include_lfs_blobs=false',limits.archive)
    repo=await readArchive(zip,name,pinned.commit,pinned.scope,signal)
  }catch(error){
    if(!['ARCHIVE_UNAVAILABLE','IMPORT_LIMIT'].includes(error.code))throw error
    repo=await gitlabTree(api,name,pinned,bytes,signal)
  }
  return {...repo,...pinned,connector:'gitlab'}
}

async function bitbucket(project,scope,signal) {
  const {name,slug}=project
  const {json,bytes}=upstream('bitbucket',signal)
  const api='https://api.bitbucket.org/2.0/repositories/'+slug
  const info=await json(api)
  requireValue(info.is_private===false && info.full_name?.toLowerCase()===slug.toLowerCase(),
    'Only the requested public Bitbucket repository can be imported.',403,'SOURCE_ACCESS')
  const pinned=await resolveRef(project,scope,info.mainbranch?.name,async(ref,optional)=>{
    const result=await json(api+'/commit/'+ref,optional)
    return result===null?null:result.hash
  })
  // Do not use provider-supplied links or a remote ZIP redirect. Read only this
  // pinned src tree using bounded, same-host requests. Skip links and submodules.
  const root=api+'/src/'+pinned.commit+'/'
  const c=collection(name,pinned.scope)
  const queue=[pinned.scope], directories=new Set(queue), files=[]
  let pages=0, enumerated=0, incomplete=false
  while (queue.length) {
    const prefix=queue.shift()
    const path=prefix ? encodePath(prefix)+'/' : ''
    const expected=new URL(root+path)
    let cursor=expected.href+'?pagelen=100'
    const visited=new Set()
    while (cursor) {
      if (++pages>24) { incomplete=true; break }
      requireValue(!visited.has(cursor),'Repeated Bitbucket source cursor.',409,'COMMIT_MISMATCH')
      visited.add(cursor)
      const listing=await json(cursor)
      requireValue(Array.isArray(listing.values) && listing.values.length<=100,'Invalid Bitbucket source listing.')
      for (const entry of listing.values) {
        const id=entry?.path
        requireValue(++enumerated<=limits.entries && validPath(id) && id.split('/').slice(0,-1).join('/')===prefix &&
          entry.commit?.hash===pinned.commit,'Bitbucket source does not match the pinned directory.',409,'COMMIT_MISMATCH')
        const special=entry.attributes?.some(key=>key!=='executable')
        if (entry.type==='commit_directory' && !special) {
          requireValue(!directories.has(id),'Duplicate directory in source listing.')
          directories.add(id)
          if (sourceDirectory(id)) queue.push(id)
          else incomplete=true
          continue
        }
        const blocked=entry.attributes?.includes('subrepository')?'submodule':
          entry.type!=='commit_file'||!Array.isArray(entry.attributes)||special
        if (!c.accept(id,entry.size,blocked)) continue
        if (files.length>=96) { c.skip('remoteBudget','pending',id); continue }
        files.push({id,size:entry.size})
      }
      if (listing.next==null) {cursor=null;continue}
      requireValue(typeof listing.next==='string'&&listing.next.length<=2048,'Invalid Bitbucket source cursor.')
      let next
      try { next=new URL(listing.next,expected) } catch { throw new ApiError('Invalid Bitbucket source cursor.') }
      const values=[...next.searchParams]
      // Bitbucket's page is an opaque cursor. Only fetch it inside the exact
      // already pinned directory with no credentials or unrelated parameters.
      requireValue(next.origin===expected.origin&&next.pathname===expected.pathname&&
        !next.username&&!next.password&&!next.hash&&values.length<=2&&
        new Set(values.map(([k])=>k)).size===values.length&&next.searchParams.has('page')&&
        values.every(([k,v])=>k==='pagelen'?/^[1-9]\d{0,2}$/.test(v)&&Number(v)<=100:
          k==='page'&&/^[\w.~+/_=\-]{1,256}$/.test(v)),
        'Bitbucket cursor left the pinned source directory.',409,'COMMIT_MISMATCH')
      cursor=next.href
    }
    if (pages>24) break
  }
  let cursor=0
  const stop=new AbortController(), abort=AbortSignal.any([signal,stop.signal])
  async function read() {
    while (cursor<files.length) {
      const {id,size}=files[cursor++]
      const data=await bytes(root+encodePath(id),limits.file,{abort})
      requireValue(data.length===size,'Bitbucket file size differs from the pinned listing.',409,'COMMIT_MISMATCH')
      c.add(id,data)
    }
  }
  try { await Promise.all(Array.from({length:Math.min(files.length,4)},read)) }
  finally { stop.abort() }
  const repo=c.finish()
  repo.coverage.complete=!incomplete && !repo.coverage.pending
  if (!repo.coverage.complete) repo.notices.push('Partial Bitbucket inventory. Only eligible directories are visited, up to 24 pages and 96 files. Select a narrower folder or import locally.')
  return {...repo,...pinned,connector:'bitbucket'}
}

export async function remoteSource(user,body,abort) {
  const {url,side,access='public'}=body
  const scope=folderScope(body.scope)
  requireValue(['public','installation'].includes(access),'Choose a supported source access mode.')
  requireValue(typeof url==='string' && url.length<=1024,'Enter a source URL.')
  if (access==='installation') return appSource(user,url,scope,abort)
  if (!/^https:\/\/(?:gitlab\.com|bitbucket\.org)\//i.test(url.trim())) return github(url,side,scope,abort)
  const project=projectLocator(url)
  const signal=AbortSignal.any([AbortSignal.timeout(35_000),...(abort?[abort]:[])])
  try {
    return await (project.connector==='gitlab'?gitlab:bitbucket)(project,scope,signal)
  } catch(error) {
    if (error instanceof ApiError) throw error
    if (signal.aborted) throw new ApiError('Import cancelled or timed out.',408,'IMPORT_TIMEOUT',true)
    throw unavailable('Could not read this public project. Check connectivity or import locally.')
  }
}

export async function archiveSource({name,data,scope},signal) {
  // The caller supplies bytes, never an OS path or a download URL. No member
  // is extracted to disk and a ZIP comment cannot assert a remote identity.
  requireValue(validPath(name) && !name.includes('/') && /\.zip$/i.test(name),'Choose one ZIP archive.')
  requireValue(typeof data==='string' && data.length<=13_333_336,'Choose a ZIP up to 10 MB.',413,'IMPORT_LIMIT')
  const bytes=Buffer.from(data,'base64')
  requireValue(bytes.length>0 && bytes.length<=10_000_000 && bytes.toString('base64')===data,'Invalid or oversized ZIP payload.')
  const repo=await readArchive(bytes,name,null,folderScope(scope),signal)
  return {...repo,connector:'zip'}
}
