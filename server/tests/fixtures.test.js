// No AWS, Docker, native project execution or model calls. These tests exercise
// the actual bounded local interpreter and a simulated Lambda request envelope.
import test from 'node:test'
import assert from 'node:assert/strict'
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda'
import {DynamoDBClient,UpdateItemCommand} from '@aws-sdk/client-dynamodb'
import {sha256} from '../analyze.js'
import {folder} from '../import.js'
import {editPreview} from '../../src/workspace.js'
import {experimentService} from '../experiments.js'
import worker from '../runner/index.cjs'
import grammar from '../runner/program.cjs'

const user='11111111-2222-3333-4444-555555555555'
const env={TRACEBOARD_FIXTURE_RUNNER:'1',TRACEBOARD_HOST_REGION:'ap-southeast-2',
  TRACEBOARD_FIXTURE_FUNCTION:'arn:aws:lambda:ap-southeast-2:000000000000:function:DemoFixture:7',
  TRACEBOARD_FIXTURE_APPROVER:user,TRACEBOARD_FIXTURE_DIGEST:worker.harnessHash,TABLE:'MockBoards',
  EXPIRES:new Date(Date.now()+3600_000).toISOString()}
const single={kind:'single'}
const original='export function add(a,b) {return a-b}\n'
const cases={single,load:{kind:'load',targetRps:100,samples:3},
  timing:{kind:'timing',targetRps:100,samples:3,delayMs:3},
  fault:{kind:'fault',targetRps:100,samples:4,every:2}}
function fixture(source=original,after=source.replace('a-b','a+b'),id='math.mjs') {
  const repo=folder({name:'plain',files:{[id]:source,'extra.js':'// Unrelated file',
    'test/math.test.mjs':'// Not an approved program'}})
  const body={id,after,hash:sha256(source),patchHash:sha256(editPreview(repo,id,after).diff),
    digest:repo.digest,revision:repo.revision,commit:repo.commit,snapshotId:'snapshot-only',
    symbol:'add',args:[2,3],expected:5,seconds:3,fixture:single}
  return {body,repo}
}
const {body,repo}=fixture()
function setup(options={},alter=x=>x) {
  const calls=[],holds=[]
  const fixtureTransport={
    async reserve(){holds.push('pair')},
    async invoke(job){
      calls.push(job)
      const receipt=await worker.handler(job,{functionVersion:'7',getRemainingTimeInMillis:()=>18000})
      const response={StatusCode:200,ExecutedVersion:'7',Payload:Buffer.from(JSON.stringify(receipt))}
      return alter(response,receipt)
    }
  }
  const runner={check(){assert.fail('Must not use Docker for restricted fixtures')}}
  return {calls,holds,...experimentService({hosted:true,env,runner,fixtureTransport,...options})}
}
async function authorize(s,b=body,r=repo){
  const review=await s.review(user,r,b)
  assert.equal(review.state,'ready',review.reason)
  assert.deepEqual(review.manifest.files,[{id:b.id,hash:b.hash}])
  return {...b,approved:true,token:review.token,approvalDigest:review.approvalDigest}
}

test('hosted access needs explicit opt-in, exact worker version, bytes, region, approver and expiry',async()=>{
  for(const change of [
    {TRACEBOARD_FIXTURE_RUNNER:'0'},{TRACEBOARD_FIXTURE_FUNCTION:env.TRACEBOARD_FIXTURE_FUNCTION.slice(0,-2)},
    {TRACEBOARD_FIXTURE_FUNCTION:env.TRACEBOARD_FIXTURE_FUNCTION.slice(0,-1)+'latest'},
    {TRACEBOARD_FIXTURE_DIGEST:'0'.repeat(64)},{TRACEBOARD_HOST_REGION:'us-east-1'},
    {TRACEBOARD_FIXTURE_APPROVER:'someone@example.invalid'},{TABLE:''},{EXPIRES:new Date().toISOString()}
  ]){
    const s=setup({env:{...env,...change}})
    assert.equal(s.canRunFixture(user),false)
    assert.equal((await s.review(user,repo,body)).state,'blocked')
    assert.equal(s.holds.length+s.calls.length,0)
  }
  const s=setup()
  assert.equal(s.configured,false)
  assert.equal(s.canRunFixture(user),true)
  assert.equal(s.canRunFixture('visitor'),false)
  assert.equal((await s.review('visitor',repo,body)).state,'blocked')
  const request=await authorize(s)
  await assert.rejects(s.run('visitor',repo,request),{code:'APPROVAL_REQUIRED'})
  await assert.rejects(s.run(user,repo,{...request,approved:false}),{code:'APPROVAL_REQUIRED'})
  assert.equal(s.holds.length+s.calls.length,0)
})

test('static review rejects native code, comments, suite selection and invalid integer inputs without starting a worker',async()=>{
  const s=setup()
  for (const extra of [{testId:'test/math.test.mjs'},{args:[1.2,3]},{args:[1]},{expected:'5'},{symbol:'other'}])
    assert.equal((await s.review(user,repo,{...body,...extra})).state,'blocked')
  for(const after of [
    'export function add(a,b) {return a+b}\nexport function more(){return 1}',
    'export function add(a,b) {return abs(a+b)}',
    'export function add(a,b) {return a/b}',
    'export function add(a,b) {return a+b} // other',
    'export function add(a,b) {return\n a+b}',
    'export function add(a,b) {return 9007199254740992}',
    'export function add(a,b) {return '+Array(150).fill('a').join('+')+'}',
    'export function add(a,b) {return a+b}'+' '.repeat(4096)
  ]) {
    const f=fixture(original,after)
    const r=await s.review(user,f.repo,f.body)
    assert.equal(r.state,'blocked')
    assert(!r.token)
  }
  assert.equal(s.holds.length+s.calls.length,0)
})

test('over-limit experiments and ambiguous options fail closed; any fixture change spends the original approval',async()=>{
  const s=setup()
  for (const x of [null,{}, {kind:'other'}, {...single,origin:'external'},
    {...cases.load,targetRps:201},{...cases.load,samples:129},{...cases.load,samples:8,targetRps:1},
    {...cases.fault,every:1},{...cases.timing,delayMs:51},{...cases.load,delayMs:1}])
    await assert.rejects(s.review(user,repo,{...body,fixture:x}),{code:'INVALID_INPUT'})
  const request=await authorize(s,{...body,fixture:cases.fault})
  await assert.rejects(s.run(user,repo,{...request,fixture:cases.timing}),{code:'STALE_APPROVAL'})
  await assert.rejects(s.run(user,repo,request),{code:'APPROVAL_REQUIRED'})
  assert.equal(s.holds.length+s.calls.length,0)
})

test('hosted comparison reserves once; no expected values, handles, unrelated source or actor identity enter the worker',async()=>{
  const s=setup()
  const a=await authorize(s)
  assert.equal(s.holds.length+s.calls.length,0)
  const result=await s.run(user,repo,a)
  assert.equal(s.holds.length,1)
  assert.deepEqual(s.calls.map(job=>job.side),['base','candidate'])
  assert.deepEqual(s.calls.map(job=>job.input.source),[original,a.after])
  assert.notEqual(s.calls[0].challenge,s.calls[1].challenge)
  for (const j of s.calls) {
    assert.deepEqual(Object.keys(j.input).sort(),['args','fixture','language','seconds','source','symbol'])
    for (const hidden of ['expected','Unrelated',user,a.token,a.snapshotId,'TABLE']) assert(!JSON.stringify(j).includes(hidden))
    assert.equal(j.sourceHash,sha256(j.input.source))
  }
  assert.equal(result.manifest.environment.version,'7')
  assert.equal(result.manifest.harnessHash,worker.harnessHash)
  assert.equal(result.comparable,true)
  assert.equal(result.changed,true)
  assert.deepEqual(result.runs.map(r=>r.status),['fail','pass'])
  assert.deepEqual(result.runs.map(r=>r.actual),[-1,5])
  for(const r of result.runs) {
    assert.equal(r.proof.version,'7')
    assert.equal(r.stats.events.length,1)
    assert.equal(r.stats.targetRps,undefined)
  }
  assert(!JSON.stringify(result).includes(env.TRACEBOARD_FIXTURE_FUNCTION))
  await assert.rejects(s.run(user,repo,a),{code:'APPROVAL_REQUIRED'})
})

test('wrong version, mismatched job, malformed observation or provider error cannot certify a result or trigger a retry',async()=>{
  const rewrite=fn=>(response,r)=>{
    fn(r)
    return {...response,Payload:Buffer.from(JSON.stringify(r))}
  }
  for (const alter of [r=>({...r,ExecutedVersion:'8'}),r=>({...r,FunctionError:'Unhandled'}),
    r=>({...r,Payload:Buffer.alloc(24000)}),rewrite(r=>{r.challenge='old'}),
    rewrite(r=>{r.requestHash='0'.repeat(64)}),rewrite(r=>{r.observation.events=[]}),
    rewrite(r=>{r.observation.events[0][2]='fault'}),rewrite(r=>{r.observation.value='5'}),
    rewrite(r=>{r.observation.elapsedUs=0}),rewrite(r=>{r.observation.extra='unexpected'})
  ]) {
    const s=setup({},alter)
    const result=await s.run(user,repo,await authorize(s))
    assert.equal(s.calls.length,1)
    assert.equal(result.comparable,false)
    assert.equal(result.runs[0].status,'error')
    assert.equal(result.runs[0].assertions,0)
  }
})

test('budget exhaustion and failed reservations cannot dispatch either side or reuse a token',async()=>{
  for (const [name,code] of [['ConditionalCheckFailedException','FIXTURE_LIMIT'],['ProviderUnavailable','FIXTURE_BUDGET']]){
    let calls=0
    const s=setup({fixtureTransport:{reserve(){throw Object.assign(Error(),{name})},invoke(){calls++}}})
    const a=await authorize(s)
    await assert.rejects(s.run(user,repo,a),{code})
    assert.equal(calls,0)
    await assert.rejects(s.run(user,repo,a),{code:'APPROVAL_REQUIRED'})
  }
})

test('offline fixture has no network transport; measures load, timing and injected faults, then returns to normal',async()=>{
  const s=setup({hosted:false,env:{TRACEBOARD_FIXTURE_RUNNER:'1'}})
  for (const f of [cases.load,cases.timing,cases.fault,cases.single]) {
    const a=await authorize(s,{...body,fixture:f})
    const report=await s.run(user,repo,a)
    assert.equal(report.manifest.environment.kind,'offline')
    assert.equal(report.comparable,true)
    assert.deepEqual(report.runs.map(r=>r.actual),[-1,5])
    for(const {stats} of report.runs) {
      assert.equal(stats.attempts,f.samples||1)
      assert.equal(stats.injected,f.kind==='fault'?2:0)
      assert.equal(stats.errors,0)
      assert.equal(stats.successes,stats.attempts-stats.injected)
      assert(stats.elapsedUs>0)
      if(f.kind!=='single'){
        assert.equal(stats.targetRps,100)
        assert(stats.attemptsPerSecond>0 && stats.attemptsPerSecond<=100)
        assert.equal(stats.attemptsPerSecond,Math.round(stats.attempts*1e8/stats.elapsedUs)/100)
      }
      if(f.kind==='fault')assert.deepEqual(stats.events.map(e=>e.kind),['return','fault','return','fault'])
      if(f.kind==='timing')assert(stats.p95Us>0)
    }
  }
  assert.equal(s.holds.length+s.calls.length,0)
  assert.equal(repo.files[body.id],original)
})

test('restricted branch selection is observable; out-of-range intermediates never become a pass',async()=>{
  const s=setup({hosted:false,env:{TRACEBOARD_FIXTURE_RUNNER:'1'}})
  for (const [id,src,after] of [
    ['f.py','def add(a,b):\n    return a+b if a>b else a-b','def add(a,b): return a+b if a<b else a-b'],
    ['f.js','export function add(a,b){return a>b?a+b:a-b}','export function add(a,b){return a<b?a+b:a-b}']
  ]){
    const f=fixture(src,after,id)
    const report=await s.run(user,f.repo,await authorize(s,f.body,f.repo))
    assert.deepEqual(report.runs.map(r=>r.stats.branch),['else','then'])
    assert.deepEqual(report.runs.map(r=>r.actual),[-1,5])
  }
  const bad=fixture(original,'export function add(a,b){return a*9007199254740991-b}')
  const result=await s.run(user,bad.repo,await authorize(s,bad.body,bad.repo))
  assert.equal(result.comparable,false)
  assert.equal(result.runs[1].stats.errors,1)
  assert.equal(result.runs[1].assertions,0)
  assert.equal(result.runs[1].status,'error')
})

test('worker requires published version, time margin, matched input and exact grammar',async()=>{
  const s=setup()
  await s.run(user,repo,await authorize(s))
  const job=s.calls[0]
  const valid={functionVersion:'7',getRemainingTimeInMillis:()=>18000}
  for(const change of [{functionVersion:'$LATEST'},{functionVersion:'9'},{getRemainingTimeInMillis:()=>1000}])
    await assert.rejects(worker.handler(job,{...valid,...change}))
  for(const change of [{side:'another'},{sourceHash:'0'.repeat(64)},{harnessHash:'0'.repeat(64)},
    {input:{...job.input,expected:5}},{input:{...job.input,fixture:{...cases.load,targetRps:201}}}])
    await assert.rejects(worker.handler({...job,...change},valid))
  assert.throws(()=>grammar.parse({...job.input,source:'export function add(a,b){return other}'}))
})

test('SDK boundary requests one atomic quota and exactly two synchronous, version-pinned invocations',async t=>{
  const sent=[]
  t.mock.method(DynamoDBClient.prototype,'send',async (command,options)=>{
    assert(command instanceof UpdateItemCommand)
    assert(options.abortSignal instanceof AbortSignal)
    assert.equal(command.input.TableName,env.TABLE)
    assert.deepEqual(command.input.Key,{pk:{S:'budget#fixture-v1'},sk:{S:'pairs'}})
    assert.equal(command.input.ConditionExpression,'attribute_not_exists(#pairs) OR #pairs < :max')
    assert.equal(command.input.ExpressionAttributeValues[':max'].N,'96')
    assert.equal(command.input.ExpressionAttributeValues[':one'].N,'1')
    sent.push('reserve')
    return {}
  })
  t.mock.method(LambdaClient.prototype,'send',async(command,options)=>{
    assert(command instanceof InvokeCommand)
    assert(options.abortSignal instanceof AbortSignal)
    assert.equal(command.input.FunctionName,env.TRACEBOARD_FIXTURE_FUNCTION)
    assert.equal(command.input.InvocationType,'RequestResponse')
    assert.equal(command.input.LogType,'None')
    const job=JSON.parse(Buffer.from(command.input.Payload))
    sent.push(job.side)
    const receipt=await worker.handler(job,{functionVersion:'7',getRemainingTimeInMillis:()=>18000})
    return {StatusCode:200,ExecutedVersion:'7',Payload:Buffer.from(JSON.stringify(receipt))}
  })
  const s=experimentService({env,hosted:true})
  const a=await authorize(s)
  assert.deepEqual(sent,[])
  const result=await s.run(user,repo,a)
  assert.equal(result.comparable,true)
  assert.deepEqual(sent,['reserve','base','candidate'])
})

test('cancellation reaps the disposable local child, preserves immutable input and releases the runner slot',async()=>{
  const s=setup({hosted:false,env:{TRACEBOARD_FIXTURE_RUNNER:'1'}})
  const a=await authorize(s,{...body,fixture:{kind:'load',samples:2,targetRps:1}})
  const ctl=new AbortController()
  const first=s.run(user,repo,a,ctl.signal)
  const timer=setTimeout(()=>ctl.abort(),40)
  try {
    const result=await first
    assert.equal(result.comparable,false)
    assert.deepEqual(result.runs.map(r=>r.status),['cancelled'])
  } finally {clearTimeout(timer)}
  assert.equal(repo.files[body.id],original)
  assert.equal((await s.run(user,repo,await authorize(s))).comparable,true)
})

test('near session expiry, allow the outstanding second side only while its entire time cap still fits',async()=>{
  for(const [advance,expected] of [[20000,2],[31000,1]]){
    let clock=Date.parse(env.EXPIRES)-53000
    const s=setup({now:()=>clock},response=>{clock+=advance;return response})
    const result=await s.run(user,repo,await authorize(s))
    assert.equal(s.calls.length,expected)
    assert.equal(result.comparable,expected===2)
    if(expected===1)assert.equal(result.runs[1].status,'blocked')
    assert.equal((await s.review(user,repo,body)).state,'blocked')
  }
})
