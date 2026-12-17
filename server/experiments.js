import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {sha256} from './analyze.js'
import {ApiError,requireValue} from './errors.js'
import {commands} from './experiment-harness.js'
import {fixtureRunner} from './fixture-runner.js'
import {limits,localDocker} from './isolated-docker.js'
import {editPreview} from '../src/workspace.js'
import {sensitive} from '../src/investigation.js'

const imageId = /^sha256:[a-f0-9]{64}$/
const safeName = /^(?:[a-zA-Z0-9_][\w.-]*\/)*[a-zA-Z0-9_][\w.-]*$/
const policy = 'local-linux-v1'
const hash = object => sha256(JSON.stringify(object))
const ttl = 5*60*1000
const pendingLimit = 64
const blocked = reason => ({state:'blocked',reason})
const isTest = id => /(?:^|\/)(?:__tests__|tests?|specs?)\/|(?:^|\/)test_[^/]+\.py$|[._-](?:spec|test)\.[^/]+$/i.test(id)
const safeExtension = (language,id) => language==='node' ?
  /\.(?:js|mjs|cjs)$|(?:^|\/)package\.json$/.test(id) : /\.py$/.test(id)
const languageOf = id => /\.py$/.test(id) ? 'python' : /\.[cm]?js$/.test(id) ? 'node' : null

// JSON has no symbols, non-finite numbers, implicit transforms, or missing returns.
function smallJson(value,depth=0) {
  if (depth>10) return false
  if (value===null || typeof value==='boolean') return true
  if (typeof value==='number') return Number.isFinite(value) && (!Number.isInteger(value)||Number.isSafeInteger(value))
  if (typeof value==='string') return value.length<=4096 && value.isWellFormed()
  if (typeof value!=='object') return false
  const keys=Object.keys(value)
  return keys.length<=128 && keys.every(k=>k.length<128 && k.isWellFormed() &&
    !['__proto__','prototype','constructor'].includes(k) && smallJson(value[k],depth+1))
}
function safeJson(value) {
  if (!smallJson(value)) return false
  const json=JSON.stringify(value)
  return Buffer.byteLength(json)<=4096 && !sensitive(json)
}

function prepare(repo,body,images,fixture) {
  const {id,after,patchHash,seconds=8,scenario='',invariant='',testId,symbol,args,expected}=body
  requireValue(typeof id==='string' && Object.hasOwn(repo.files,id),'Pick an existing source file.')
  requireValue(typeof body.snapshotId==='string' && body.snapshotId && body.revision===repo.revision &&
    body.digest===repo.digest && (body.commit??null)===(repo.commit??null) && body.hash===sha256(repo.files[id]),
    'The base changed. Reopen the pinned source.',409,'STALE_SOURCE')
  const language=languageOf(id)
  if (!language || isTest(id)) return blocked('Choose a JavaScript or Python implementation file. The harness cannot be the edited file.')
  requireValue(typeof after==='string' && after.isWellFormed() && !after.includes('\0') &&
    Buffer.byteLength(after)<=180000 && after!==repo.files[id],'Provide a changed UTF-8 file up to 180 KB.')
  const preview=editPreview(repo,id,after)
  requireValue(preview.diff && preview.after===after && sha256(preview.diff)===patchHash,
    'The reviewed diff changed or no longer applies. Review the current edit.',409,'STALE_PATCH')
  requireValue([3,8,15].includes(seconds),'Choose a 3, 8 or 15 second cap per run.')
  requireValue([scenario,invariant].every(s=>typeof s==='string' && s.length<=500 && s.isWellFormed() &&
    !/[\x00\u202a-\u202e\u2066-\u2069]/.test(s) && !sensitive(s)),'Use short descriptions without sensitive data.')
  let check
  if (testId!==undefined) {
    requireValue(typeof testId==='string' && isTest(testId) && languageOf(testId)===language &&
      Object.hasOwn(repo.files,testId) && testId!==id,'Select a matching test from this revision.')
    check={testId}
  } else {
    requireValue(typeof symbol==='string' && /^[A-Za-z_]\w{0,79}$/.test(symbol) && !symbol.startsWith('__'),
      'Enter one exported function name.')
    requireValue(Array.isArray(args) && args.length<=16 && safeJson(args) && safeJson(expected),
      'Use small JSON inputs (up to 16 arguments) and one expected JSON value, without secrets.')
    check={symbol,args,expected}
  }
  const files=[]
  let size=0
  for (const key of Object.keys(repo.files).sort()) {
    if (fixture && key!==id) continue // A restricted job never receives the rest of a repository.
    if (!safeExtension(language,key) || isTest(key) && key!==testId) continue
    if (!safeName.test(key) || key.length>255 || key.split('/').length>20)
      return blocked('This project uses a path the runner cannot safely represent. Import a smaller selection.')
    const text=repo.files[key]
    if (sensitive(key+'\n'+text) || key===id && sensitive(after))
      return blocked('Possible credentials detected. Exclude sensitive files or remove those values before running.')
    size+=Math.max(Buffer.byteLength(text),key===id?Buffer.byteLength(after):0)
    if (files.length>=100 || size>1_048_576)
      return blocked('Only small projects are supported. Limit the selection to 100 source files and 1 MiB.')
    files.push([key,text])
  }
  const image=images[language]
  const adapter=language+(testId?'-suite-v1':'-return-v1')
  const manifest={
    policy,revision:repo.revision,digest:repo.digest,commit:repo.commit??null,
    id,baseHash:body.hash,candidateHash:sha256(after),patchHash,scenario,invariant,
    adapter,language,imageDigest:imageId.test(image)?image:null,
    harnessHash:hash(commands[language]),seed:42,fixtureDigest:hash(check),check,limits:{...limits,seconds},
    files:files.map(([name,text])=>({id:name,hash:sha256(text)}))
  }
  return {language,image,seconds,manifest:fixture?fixture.plan(manifest,body.fixture):manifest,files}
}

function diagnostics(text) {
  if (typeof text!=='string' || !text) return ''
  const clean=text.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\x00-\x08\x0B-\x1F\x7F\u202a-\u202e\u2066-\u2069]/g,'')
  if (sensitive(clean)) return '[Potentially sensitive output withheld]'
  return clean.length>4096 ? clean.slice(0,4096)+'\n[Excerpt ends]' : clean
}

// Exit zero isn't a pass. Native suites run in the same untrusted boundary as
// project code; only a comparison by this controller earns a passing assertion.
export function classify(raw,check) {
  const {stop,code,stdout='',stderr=''}=raw
  const out={exitCode:Number.isInteger(code)?code:null,assertions:0,log:diagnostics(stderr)}
  const finish=(status,reason,extra={})=>({...out,status,reason,...extra})
  if (stop==='expired') return finish('blocked','Too little session time remains. No worker was dispatched for this copy.')
  if (stop==='unverified') return finish('error','No authenticated, compatible worker result arrived. Do not assume a retry is free.')
  if (stop==='range') return finish('error','An intermediate result exceeded the exact integer range.')
  if (stop==='timed-out') return finish('timed-out','The time cap was reached.')
  if (stop==='cancelled') return finish('cancelled','The run was stopped.')
  if (stop==='output-limit') return finish('error','Output exceeded the cap.',{truncated:true})
  if (stop) return finish('error','The guest did not complete within its resource limits.')
  if (code===42) return finish('blocked','A required module is missing. No dependencies were installed.')
  if (code!==0) return finish('error','The guest did not exit cleanly. Check its diagnostic output.')
  let obs
  try { obs=JSON.parse(stdout) } catch { return finish('error','Missing or malformed guest observation.') }
  if (obs?.kind==='unavailable') return finish('blocked','The selected function or module could not be resolved.')
  if (check.testId) {
    if (obs?.kind!=='suite' || typeof obs.ok!=='boolean' ||
        ![obs.total,obs.failed,obs.skipped,obs.errors].every(n=>Number.isSafeInteger(n) && n>=0 && n<=100000))
      return finish('error','The guest returned incomplete test counters.')
    const suite={total:obs.total,failed:obs.failed,skipped:obs.skipped,errors:obs.errors}
    if (obs.errors) return finish('error','The suite reported errors.',{suite})
    if (obs.failed || !obs.ok) return finish('fail','The suite reported failures.',{suite})
    if (obs.total<=obs.skipped) return finish('skipped','No completed test cases.',{suite})
    return finish('reported','No failure reported. Assertion coverage was not independently verified.',{suite})
  }
  if (obs?.kind!=='return' || !safeJson(obs.value)) return finish('error','A safe, bounded JSON result was not available.')
  const matches=isDeepStrictEqual(obs.value,check.expected)
  return finish(matches?'pass':'fail',matches?'Observed the expected JSON value.':'Return value differed from the expected value.',
    {actual:obs.value,assertions:1})
}

export function experimentService({hosted=false,env=process.env,runner=localDocker(),now=Date.now,fixtureTransport}={}) {
  const fixtures=fixtureRunner({hosted,env,now,transport:fixtureTransport})
  const adapter=body=>(hosted || body.fixture!==undefined)?fixtures:null
  const images={node:env.TRACEBOARD_NODE_IMAGE,python:env.TRACEBOARD_PYTHON_IMAGE}
  const enabled=!hosted && env.TRACEBOARD_RUNNER==='1'
  const configured=enabled && Object.values(images).some(image=>imageId.test(image))
  const pending=new Map()
  let busy=false
  const binding=(user,body,manifest)=>hash([user,body.snapshotId,manifest])
  function prune(){
    for (const [token,row] of pending) if (row.expiresAt<=now()) pending.delete(token)
  }
  async function review(user,repo,body,signal) {
    const fixture=adapter(body)
    const prepared=prepare(repo,body,images,fixture)
    if (prepared.state==='blocked') return prepared
    const {image,language,manifest}=prepared
    const deny=reason=>({...blocked(reason),manifest})
    if (fixture) {
      const reason=fixture.blocker(user,manifest,repo.files[body.id],body.after)
      if (reason) return deny(reason)
    } else {
      if (!enabled) return deny('Local execution is off. Enable the isolated runner on a trusted machine, or export the plan.')
      if (!imageId.test(image)) return deny('Pin a trusted local '+language+' image by SHA-256 before running this check.')
      try { await runner.check(image,signal) } catch (e) {
        if (e instanceof ApiError) return deny(e.message)
        throw e
      }
    }
    signal?.throwIfAborted()
    prune()
    while (pending.size>=pendingLimit) pending.delete(pending.keys().next().value)
    const token=randomUUID(),approvalDigest=binding(user,body,manifest),expiresAt=now()+ttl
    pending.set(token,{user,approvalDigest,expiresAt})
    return {state:'ready',token,approvalDigest,expiresAt,manifest}
  }
  async function run(user,repo,body,signal) {
    requireValue(body.approved===true,'Review and approve both runs first.',403,'APPROVAL_REQUIRED')
    const permit=pending.get(body.token)
    prune()
    requireValue(permit && permit.user===user && pending.has(body.token),
      'Approval is missing, expired or already used. Review the experiment again.',403,'APPROVAL_REQUIRED')
    pending.delete(body.token) // Spend once, before any asynchronous work.
    const fixture=adapter(body)
    const {language,image,seconds,manifest,files}=prepare(repo,body,images,fixture)
    requireValue((fixture?fixture.canRun(user):configured) && manifest && permit.approvalDigest===body.approvalDigest &&
      permit.approvalDigest===binding(user,body,manifest),'The experiment changed. Review it again.',409,'STALE_APPROVAL')
    requireValue(!busy,'Another comparison is running. Review again after it finishes.',429,'RUNNER_BUSY')
    busy=true
    try {
      const pairId=randomUUID(),runs=[]
      if (fixture) await fixture.reserve(user,signal)
      else await runner.check(image,signal)
      for (const side of ['base','candidate']) {
        signal?.throwIfAborted()
        const {symbol,args,testId}=manifest.check
        const payload={
          entry:manifest.id,symbol,args,testId,
          files:side==='base' ? files : files.map(([name,text])=>[name,name===manifest.id?body.after:text])
        }
        const started=now()
        const raw=fixture ? await fixture.execute(user,manifest,side,payload.files[0][1],signal) :
          await runner.execute({language,image,seconds,payload},signal)
        const observation=classify(raw,manifest.check)
        runs.push({runId:randomUUID(),side,startedAt:new Date(started).toISOString(),
          durationMs:Math.max(0,now()-started),sourceHash:hash(payload.files),...observation,
          ...(fixture?{origin:'restricted-fixture',stats:raw.stats,proof:raw.proof}:{})})
        if (observation.status==='cancelled' || fixture && raw.stop && raw.stop!=='range') break
      }
      const comparable=runs.length===2 && runs.every(r=>r.assertions===1)
      const changed=comparable ? !isDeepStrictEqual(runs[0].actual,runs[1].actual) : null
      const coverage=fixture ?
        'Restricted integer fixture only, not a native runtime or service. Repeated samples use the same arguments. Only completed return values are checked; injected faults skip evaluation, and other branches and inputs are untested.' :
        comparable?'One JSON return value per revision. Other inputs, side effects and branches are unmeasured. Time and system randomness are not controlled.':
          'No conclusive pair of return values. Guest logs and test counters are diagnostic evidence only.'
      return {state:'finished',pairId,manifest,runs,comparable,changed,coverage}
    } finally { busy=false }
  }
  return {configured,canRunFixture:fixtures.canRun,review,run}
}
