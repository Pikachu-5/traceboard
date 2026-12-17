import {createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {QueryCommand,TransactWriteItemsCommand} from '@aws-sdk/client-dynamodb'
import {github,locator,readBounded,validPath} from './import.js'
import {ApiError,requireValue,unavailable} from './errors.js'

const sha=/^[a-f0-9]{40}$/
const delivery=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const hash=data=>createHash('sha256').update(data).digest('hex')
const maxPushBytes=512*1024
const lifetime=30*60_000
const replayWindow=10*60_000
const positive=id=>Number.isSafeInteger(id) && id>0
const safeSource='GitHub could not verify this public branch. Check access or retry.'
const stale='This candidate is no longer current. Check for updates again.'

function settings(hosted,env) {
  if (!hosted || !/^[a-z0-9]+\.cloudfront\.net$/.test(env.TRACEBOARD_PUBLIC_HOST||'') ||
      !env.TABLE || !env.TRACEBOARD_GITHUB_WEBHOOK_SECRET) return []
  const bytes=Buffer.byteLength(env.TRACEBOARD_GITHUB_WEBHOOK_SECRET)
  if (bytes<32 || bytes>256) return []
  try {
    const routes=JSON.parse(env.TRACEBOARD_GITHUB_WEBHOOK_ROUTES||'[]')
    if (!Array.isArray(routes) || routes.length>64) return []
    const seen=new Set()
    for (const item of routes) {
      const {name,actor,branch,repositoryId,installationId}=item
      const key=JSON.stringify([name,actor,branch])
      if (typeof actor!=='string' || !/^[\w-]{1,128}$/.test(actor) || actor==='local' ||
          !positive(repositoryId) || (installationId!==undefined && !positive(installationId)) ||
          locator(name).name!==name || !validPath(branch) || branch.length>200 ||
          !/^[\w./-]+$/.test(branch) || branch==='HEAD' || sha.test(branch) || seen.has(key)) return []
      seen.add(key)
    }
    return routes
  } catch { return [] }
}

// One atomic, TTL-bounded claim per delivery AND signed body. Delivery IDs
// live in unsigned headers and can be changed when replaying a captured body.
// No payload, actor, repository name or source is written to this partition.
export async function claimDelivery(keys,now,table,signal,send) {
  if (!send) send=(await import('./cloud.js')).grantRequest
  const rows=keys.map(key=>({pk:{S:'GITHUB_HOOK#'+key},sk:{S:'seen'},expires:{N:String(Math.ceil((now+replayWindow)/1000))}}))
  try {
    await send(new TransactWriteItemsCommand({TransactItems:rows.map(Item=>({
      Put:{TableName:table,Item,ConditionExpression:'attribute_not_exists(pk)'}
    }))}),signal)
    return true
  } catch {
    // The storage adapter intentionally hides raw AWS errors. Distinguish a
    // duplicate from an outage without interpreting provider error strings.
    for (const row of rows) {
      const found=await send(new QueryCommand({TableName:table,ConsistentRead:true,Limit:1,
        KeyConditionExpression:'pk = :key',ExpressionAttributeValues:{':key':row.pk},Select:'COUNT'}),signal)
      if (found.Count) return false
    }
    throw unavailable('Sync receipts unavailable.')
  }
}

async function currentHead(route,signal) {
  const base='https://api.github.com/repos/'+route.name
  async function metadata(path) {
    const res=await fetch(base+path,{signal,credentials:'omit',redirect:'error',
      headers:{Accept:'application/vnd.github+json','User-Agent':'Traceboard-repo-viewer'}})
    if (!res.ok) { await res.body?.cancel(); throw unavailable(safeSource) }
    return JSON.parse(await readBounded(res,500_000,safeSource))
  }
  const info=await metadata('')
  requireValue(info.id===route.repositoryId && info.full_name===route.name &&
    info.private===false && !info.disabled && (!route.defaultOnly || info.default_branch===route.branch),
    safeSource,403,'SOURCE_ACCESS')
  const branch=await metadata('/branches/'+encodeURIComponent(route.branch))
  requireValue(branch.name===route.branch && typeof branch.commit?.sha==='string' &&
    sha.test(branch.commit.sha),safeSource,409,'COMMIT_MISMATCH')
  return branch.commit.sha
}

async function authorize(user,signal) {
  const {authorizeOperation}=await import('./governance.js')
  await authorizeOperation(user,'/api/sync',{op:'check'},signal)
}
async function audit(user,signal) {
  const {recordOperation}=await import('./governance.js')
  await recordOperation(user,'/api/sync',{op:'check'},{ok:true},signal)
}

async function signedPush(req,secret,now) {
  const headers=req.headers
  if (req.method!=='POST' || req.url!=='/hooks/github' ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type']||'') ||
      headers['content-encoding'] || !delivery.test(headers['x-github-delivery']||'') ||
      !/^sha256=[a-f0-9]{64}$/.test(headers['x-hub-signature-256']||'')) return {code:403}
  if (Number(headers['content-length']||0)>maxPushBytes) return {code:413}
  const chunks=[]
  let size=0
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    if ((size+=chunk.length)>maxPushBytes) return {code:413}
    chunks.push(chunk)
  }
  const raw=Buffer.concat(chunks)
  const expected=createHmac('sha256',secret).update(raw).digest()
  const actual=Buffer.from(headers['x-hub-signature-256'].slice(7),'hex')
  if (!timingSafeEqual(expected,actual)) return {code:403}
  if (headers['x-github-event']!=='push') return {code:202}
  let body
  try { body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) }
  catch { return {code:400} }
  const repo=body?.repository
  const when=repo?.pushed_at
  const timestamp=Number.isSafeInteger(when)?when*1000:
    typeof when==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(when)?Date.parse(when):NaN
  // Only recent signed push signals are eligible, not user-controlled commit
  // author dates. All identifiers must also match a configured watch below.
  if (!Number.isFinite(timestamp) || timestamp<now-5*60_000 || timestamp>now+60_000 ||
      repo.private!==false || !positive(repo.id) || typeof body.ref!=='string' ||
      typeof body.after!=='string' || !sha.test(body.after) ||
      (body.installation!==undefined && !positive(body.installation?.id))) return {code:202}
  const keys=[hash('delivery:'+headers['x-github-delivery'].toLowerCase()),hash(raw)]
  return {keys,repoId:repo.id,name:repo.full_name,installationId:body.installation?.id,ref:body.ref}
}

// Watches are explicit per-actor leases on this server, not webhooks registered
// by the app. Each has a single staged candidate, outside the active cache.
export function githubSync({hosted=false,signal,env=process.env,now=Date.now,receipt=claimDelivery,
  checkAccess=authorize,record=audit,head=currentHead,importCommit=github}={}) {
  const routes=settings(hosted,env)
  const available=user=>routes.some(r=>r.actor===user)
  const watches=new Map(), seen=new Map()
  const host=env.TRACEBOARD_PUBLIC_HOST, secret=env.TRACEBOARD_GITHUB_WEBHOOK_SECRET
  const active=w=>watches.get(w.user)===w && now()<w.expires && !signal?.aborted
  function clear(user) {
    const w=watches.get(user)
    if (!w) return
    watches.delete(user)
    clearTimeout(w.timer)
    w.controller.abort()
    w.candidate=null
  }
  signal?.addEventListener('abort',()=>{ for (const user of watches.keys()) clear(user) },{once:true})
  function prune() {
    for (const w of watches.values()) if (!active(w)) clear(w.user)
    for (const [key,expires] of seen) if (expires<=now()) seen.delete(key)
  }
  function stage(w,repo) {
    const bytes=repo?Buffer.byteLength(JSON.stringify(repo)):0
    let used=0
    for (const other of watches.values()) if (w!==other) used+=other.bytes
    requireValue(bytes+used<=32*1024*1024,'Candidate is too large. Choose a narrower folder.',413,'IMPORT_LIMIT')
    w.bytes=bytes
    w.candidate=repo
  }
  async function refresh(w) {
    const abort=AbortSignal.any([w.controller.signal,AbortSignal.timeout(50_000)])
    await checkAccess(w.user,abort)
    if (!active(w)) return
    // A push is only a hint. Resolve the actual authorized ref, download by
    // immutable SHA, then confirm the head again before staging the candidate.
    const commit=await head(w.route,abort)
    let candidate=w.candidate
    if (commit===w.baseline && !w.reviewed) candidate=null
    else if (commit!==candidate?.commit) {
      const {name,branch}=w.route
      const repo=await importCommit(name+'/commit/'+commit,'head',w.scope,abort)
      requireValue(repo.commit===commit && repo.name===name && repo.connector==='github' && repo.scope===w.scope,
        stale,409,'COMMIT_MISMATCH')
      if (commit!==await head(w.route,abort)) { w.again=true; return }
      candidate={...repo,ref:branch}
    }
    await checkAccess(w.user,abort)
    if (!active(w) || w.again) return
    stage(w,candidate)
    w.head=commit
    w.lastChecked=now()
    w.failed=false
    await record(w.user,abort)
  }
  function enqueue(w) {
    if (!active(w)) return
    if (w.task) { w.again=true; return }
    if (w.timer) return
    w.attempts=w.attempts.filter(t=>t>now()-60_000)
    if (w.attempts.length>=3) {
      // Coalesce bursts, but do eventually check the *latest* branch head.
      w.timer=setTimeout(()=>{w.timer=null;enqueue(w)},Math.max(25,w.attempts[0]+60_000-now())).unref()
      return
    }
    w.attempts.push(now())
    w.again=false
    w.task=refresh(w).catch(()=>{
      if (active(w)) { w.failed=true; stage(w,null); w.head=null }
    }).finally(()=>{
      w.task=null
      if (w.again && active(w)) enqueue(w)
    })
  }
  function summary(w) {
    if (!w) return null
    return {name:w.route.name,branch:w.route.branch,scope:w.scope,head:w.head,
      candidate:w.candidate?.commit||null,checked:w.lastChecked,expires:w.expires,
      phase:w.task?'checking':w.timer?'queued':w.failed?'failed':w.candidate?'ready':'current'}
  }
  function matching(user,repo) {
    if (repo?.connector!=='github' || !sha.test(repo.commit) || repo.ticket) return []
    return routes.filter(r=>r.actor===user && r.name===repo.name &&
      (repo.ref===r.branch || repo.ref==='HEAD'))
  }
  async function action(user,body,pin,remember,abort) {
    prune()
    const w=watches.get(user)
    if (body.op==='unsubscribe') { clear(user); return {watch:null} }
    if (body.op==='status') {
      let eligible=[]
      if (body.snapshotId && available(user)) {
        try { eligible=matching(user,pin()).map(r=>r.branch) }
        catch (error) { if (error.code!=='SNAPSHOT_EXPIRED') throw error }
      }
      return {watch:summary(w),eligible}
    }
    if (body.op==='subscribe') {
      requireValue(!w,'Stop the current watch before starting another.',409,'ACTIVE_WATCH')
      requireValue(body.approved===true,'Confirm that this server may check for public changes.',403,'CONSENT_REQUIRED')
      const repo=pin()
      const route=matching(user,repo).find(r=>r.branch===body.branch)
      requireValue(route,'No authorized public push route for this repository and branch.',403,'SOURCE_ACCESS')
      requireValue(watches.size<8,'Watch capacity reached. Try later.',429,'WATCH_LIMIT')
      const next={user,route:{...route,defaultOnly:repo.ref==='HEAD'},scope:repo.scope||'',
        baseline:repo.commit,head:null,controller:new AbortController(),attempts:[],bytes:0,
        expires:now()+lifetime,candidate:null,lastChecked:null}
      watches.set(user,next)
      enqueue(next)
      return {watch:summary(next)}
    }
    requireValue(w,'This watch expired. Open the repository and opt in again.',410,'WATCH_EXPIRED')
    if (body.op==='check') {
      if (!w.task) enqueue(w)
      return {watch:summary(w)}
    }
    if (body.op==='open') {
      const repo=w.candidate
      requireValue(repo && repo.commit===body.commit && !w.task && !w.timer && !w.failed,stale,409,'STALE_REVISION')
      const verify=AbortSignal.any([w.controller.signal,AbortSignal.timeout(12_000),...(abort?[abort]:[])])
      // A changed branch, access revocation or actor sign-out invalidates even
      // an already-rendered Open button. Never accept a client-supplied URL.
      await checkAccess(user,verify)
      const latest=await head(w.route,verify)
      await checkAccess(user,verify)
      requireValue(active(w) && w.candidate===repo && !w.task && !w.timer && !w.failed &&
        !verify.aborted && latest===repo.commit,stale,409,'STALE_REVISION')
      const opened=remember(repo)
      w.reviewed=true
      return {...opened,sourceURL:'https://github.com/'+w.route.name+'/tree/'+w.route.branch}
    }
    throw new ApiError('Unknown sync action.')
  }

  async function webhook(req,res) {
    let code=503
    try {
      if (!routes.length || req.headers.host!==host || signal?.aborted) return res.writeHead(404).end()
      const event=await signedPush(req,secret,now())
      if (event.code) return res.writeHead(event.code).end()
      prune()
      const targets=[...watches.values()].filter(({route})=>route.name===event.name &&
        route.repositoryId===event.repoId && 'refs/heads/'+route.branch===event.ref &&
        route.installationId===event.installationId)
      if (!targets.length || event.keys.some(key=>seen.has(key))) return res.writeHead(202).end()
      if (seen.size>=2048) return res.writeHead(429).end()
      for (const key of event.keys) seen.set(key,now()+replayWindow)
      try {
        const timeout=AbortSignal.timeout(5_000)
        if (await receipt(event.keys,now(),env.TABLE,signal?AbortSignal.any([signal,timeout]):timeout))
          for (const w of targets) enqueue(w)
        code=202
      } catch {
        for (const key of event.keys) seen.delete(key)
      }
    } catch {}
    if (!res.writableEnded) res.writeHead(code).end()
  }
  return {action,webhook,prune,clear,available}
}
