import {randomUUID} from 'node:crypto'
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda'
import {DynamoDBClient,UpdateItemCommand} from '@aws-sdk/client-dynamodb'
import {ApiError,requireValue} from './errors.js'
import worker from './runner/index.cjs'
import language from './runner/program.cjs'

const {protocol,hash,harnessHash,heapMiB,outputBytes,runWorker}=worker
const {parse,validFixture,record,maxSamples}=language
const arn=/^arn:aws:lambda:(ap-southeast-2|us-east-1):\d{12}:function:[A-Za-z0-9_-]{1,64}:([1-9]\d{0,9})$/
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const pairLimit=96
const sessionSignal=(signal,ms)=>AbortSignal.any([AbortSignal.timeout(ms),...(signal?[signal]:[])])
const digest=value=>hash(JSON.stringify(value))
const invalid=()=>{throw Error('Rejected fixture receipt')}

// Private request-response only. Pin regional TLS endpoints, the function's
// exact numeric version, and the bytes of both trusted programs. The caller
// authenticates the direct service response; an exported JSON copy is not a
// transferable signature and can never authorize or self-certify another run.
function provider(region,table,target) {
  const config={region,maxAttempts:1,ignoreConfiguredEndpointUrls:true}
  const db=new DynamoDBClient({...config,endpoint:'https://dynamodb.'+region+'.amazonaws.com'})
  const lambda=new LambdaClient({...config,endpoint:'https://lambda.'+region+'.amazonaws.com'})
  return {
    reserve:signal=>db.send(new UpdateItemCommand({
      TableName:table,Key:{pk:{S:'budget#fixture-v1'},sk:{S:'pairs'}},
      UpdateExpression:'ADD #pairs :one',ConditionExpression:'attribute_not_exists(#pairs) OR #pairs < :max',
      ExpressionAttributeNames:{'#pairs':'pairs'},
      ExpressionAttributeValues:{':one':{N:'1'},':max':{N:String(pairLimit)}}
    }),{abortSignal:sessionSignal(signal,4000)}),
    invoke:(job,signal)=>lambda.send(new InvokeCommand({
      FunctionName:target,InvocationType:'RequestResponse',LogType:'None',
      Payload:Buffer.from(JSON.stringify(job))
    }),{abortSignal:sessionSignal(signal,23000)})
  }
}

function observation(receipt,job,branched) {
  if (!record(receipt,['protocol','version','harnessHash','challenge','requestHash','observation']) ||
      receipt.protocol!==protocol || receipt.version!==job.version || receipt.harnessHash!==harnessHash ||
      receipt.challenge!==job.challenge || receipt.requestHash!==digest(job)) invalid()
  const data=receipt.observation
  const proof={requestHash:receipt.requestHash,observationHash:digest(data),version:receipt.version}
  if (record(data,['kind']) && ['timed-out','cancelled','error','output-limit'].includes(data.kind))
    return {stop:data.kind,proof}
  const {fixture:f,seconds}=job.input
  if (!record(data,['kind','value','events','elapsedUs']) || data.kind!=='result' ||
      !Number.isSafeInteger(data.elapsedUs) || data.elapsedUs<=0 || data.elapsedUs>seconds*1e6 ||
      !Array.isArray(data.events) || data.events.length!==(f.samples||1)) invalid()
  let earliest=0,injected=0,errors=0,branch
  const latencies=[]
  const events=data.events.map((row,index)=>{
    if(!Array.isArray(row)||row.length!==3) invalid()
    const [offsetUs,durationUs,kind]=row
    if(!Number.isSafeInteger(offsetUs)||!Number.isSafeInteger(durationUs)||
        offsetUs<earliest||durationUs<0||offsetUs+durationUs>data.elapsedUs) invalid()
    earliest=offsetUs+Math.max(durationUs,f.targetRps?Math.ceil(1e6/f.targetRps):0)
    if (f.kind==='fault' && (index+1)%f.every===0) {
      if (kind!=='fault') invalid()
      injected++
    } else {
      if (kind!=='range' && !(branched?['then','else']:['return']).includes(kind)) invalid()
      if (branch && branch!==kind) invalid() // deterministic pure expression
      branch=kind
      if (kind==='range') errors++
      latencies.push(durationUs)
    }
    return {sequence:index+1,offsetUs,durationUs,kind}
  })
  if (!branch || earliest>data.elapsedUs ||
      (errors ? data.value!==null : !Number.isSafeInteger(data.value))) invalid()
  const rate=n=>Math.round(n*1e8/data.elapsedUs)/100
  const stats={attempts:events.length,elapsedUs:data.elapsedUs,errors,injected,
    successes:events.length-injected-errors,branch,events,
    p95Us:latencies.sort((a,b)=>a-b)[Math.ceil(latencies.length*.95)-1],
    ...(f.targetRps?{targetRps:f.targetRps,attemptsPerSecond:rate(events.length),
      successesPerSecond:rate(events.length-injected-errors)}:{})}
  return errors?{stop:'range',stats,proof}:
    {code:0,stdout:JSON.stringify({kind:'return',value:data.value}),stats,proof}
}

export function fixtureRunner({hosted,env,now=Date.now,transport}) {
  const region=env.TRACEBOARD_HOST_REGION
  const target=env.TRACEBOARD_FIXTURE_FUNCTION
  const match=typeof target==='string' && target.match(arn)
  const version=hosted ? match?.[2] : 'offline'
  const approver=env.TRACEBOARD_FIXTURE_APPROVER
  const expiry=Date.parse(env.EXPIRES)
  const qualified=env.TRACEBOARD_FIXTURE_RUNNER==='1' && (!hosted ||
    !!(match && match[1]===region && env.TRACEBOARD_FIXTURE_DIGEST===harnessHash &&
      uuid.test(approver) && env.TABLE && Number.isFinite(expiry)))
  const configured=(remaining=52000)=>qualified && (!hosted || now()+remaining<expiry)
  const canRun=(user,remaining)=>configured(remaining) && (!hosted || user===approver)
  const remote=hosted && qualified && (transport||provider(region,env.TABLE,target))

  function plan(manifest,profile={kind:'single'}) {
    requireValue(validFixture(profile,manifest.limits.seconds),
      'Use 2–128 samples at 1–200 attempts/s. Allow up to 50 ms delay or skip every 2nd to last sample. Keep the fixture within four seconds and the selected time cap.')
    return {...manifest,policy:'restricted-fixture-v1',adapter:protocol,
      imageDigest:null,harnessHash,fixture:profile,fixtureDigest:digest([manifest.check,profile]),
      environment:{kind:hosted?'hosted':'offline',version:version||null,
        ...(hosted?{region,workerHash:match?hash(target):null,pairLimit}:{})},
      limits:{heapMiB,outputBytes,seconds:manifest.limits.seconds,maxSamples,maxRps:200,sourceBytes:4096,
        ...(hosted?{memoryMiB:256,invocationSeconds:20}:{})}}
  }

  function blocker(user,m,base,candidate) {
    if (!configured()) return hosted?
      'The hosted worker is unavailable or too little session time remains. Export the plan or import a trace.':
      'The restricted fixture worker is off. Export the plan or opt in on a trusted local machine.'
    if (!canRun(user)) return 'Only the designated run approver can authorize a hosted experiment.'
    if (m.id.endsWith('.cjs')) return 'The restricted adapter requires .js or .mjs module syntax. Use local Docker for a CommonJS module.'
    if (m.check.testId || !Number.isSafeInteger(m.check.expected)) return 'Use a function check with one safe integer expectation. Native test suites require the local Docker adapter.'
    try {
      for (const source of [base,candidate]) parse({...m.check,source,language:m.language})
    } catch {
      return 'Both files must each contain just one named exported JS function or Python def with one integer return expression. Use integer arguments, +, −, *, parentheses and at most one conditional. No imports, calls, comments or other statements.'
    }
    return null
  }

  async function reserve(user,signal) {
    signal?.throwIfAborted()
    requireValue(canRun(user),'The fixture is no longer authorized.',403,'APPROVAL_REQUIRED')
    if (!hosted) return
    // Count both potential invocations atomically before starting either.
    // Fail closed, even on a lost acknowledgement, and never refund retries.
    try { await remote.reserve(signal) }
    catch(err) {
      signal?.throwIfAborted()
      if(err.name==='ConditionalCheckFailedException')
        throw new ApiError('This deployment has exhausted its approved fixture budget.',429,'FIXTURE_LIMIT')
      throw new ApiError('Cannot reserve the fixture budget. No worker was started.',503,'FIXTURE_BUDGET')
    }
  }

  async function execute(user,manifest,side,source,signal) {
    signal?.throwIfAborted()
    // The budget reservation and first invocation already consumed part of
    // the session margin. Don't discard an approved half-pair at that boundary.
    if (!canRun(user,side==='base'?47000:24000)) return {stop:'expired'}
    const {symbol,args}=manifest.check
    const input={source,language:manifest.language,symbol,args,fixture:manifest.fixture,seconds:manifest.limits.seconds}
    const job={protocol,version,challenge:randomUUID(),manifestHash:digest(manifest),side,harnessHash,
      sourceHash:side==='base'?manifest.baseHash:manifest.candidateHash,input}
    try {
      if(hash(source)!==job.sourceHash) invalid()
      const branched=!!parse(input).condition
      if (!hosted) return observation(await runWorker(job,version,signal),job,branched)
      const out=await remote.invoke(job,signal)
      signal?.throwIfAborted()
      if (out.StatusCode!==200 || out.FunctionError || out.ExecutedVersion!==version ||
          !(out.Payload instanceof Uint8Array) || out.Payload.byteLength>outputBytes+1024) invalid()
      return observation(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(out.Payload)),job,branched)
    } catch {
      return {stop:signal?.aborted?'cancelled':'unverified'}
    }
  }
  return {canRun,plan,blocker,reserve,execute}
}
