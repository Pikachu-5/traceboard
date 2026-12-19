import test from 'node:test'
import assert from 'node:assert/strict'
import {Graph,Status} from '@strands-agents/sdk/multiagent'
import {BedrockRuntimeClient,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'
import {folder} from '../import.js'
import {createModelGate} from '../modelGate.js'
import {evidence} from '../../src/investigation.js'

// Exercise the real SDK graph; only its one provider transport is mocked.
process.env.AWS_EC2_METADATA_DISABLED='true'
process.env.TRACEBOARD_BEDROCK='1'
const {ask,models}=await import('../bedrock.js')
const repo=folder({name:'project',files:{
  'math.js':'export function doubleIt(value) { return value * 2 }',
  'math.test.js':"import {doubleIt} from './math.js'\n// unreviewed-private-fixture"
}})
const pack=evidence(repo,'math.js',1,'')[0]
const body={consent:true,question:'Find checks for doubleIt',context:JSON.stringify([pack])}
const steps=[{evidence:pack.key,label:'static',caption:'The function doubles its argument.'}]
const tools=['symbols','references','tests','decisions','proposeChange','requestExperiment'].map(tool=>({tool,evidence:pack.key}))
const response=output=>({stopReason:'end_turn',usage:{inputTokens:50,outputTokens:100},
  output:{message:{content:[{text:JSON.stringify(output)}]}}})
const mock=(t,fn)=>t.mock.method(BedrockRuntimeClient.prototype,'send',fn)
function observe(t) {
  const original=Graph.prototype.invoke
  const runs=[]
  t.mock.method(Graph.prototype,'invoke',async function(input,options) {
    const run={input,config:this.config}
    runs.push(run)
    run.result=await original.call(this,input,options)
    run.ids=run.result.results.map(n=>n.nodeId)
    return run.result
  })
  return runs
}

test('Strands dispatches six conditional reads in order with one exact paid payload and no content in graph events',async t=>{
  const runs=observe(t)
  const sdk=mock(t,async()=>response({steps,tools}))
  const decisions=[{title:'design-private-fixture',why:'Keep multiplication local',alternatives:''}]
  const approved={...body,decisions,memoryConsent:true}
  const gate=createModelGate({budgetUsd:1})
  const request=()=>gate.run('actor','/api/ask',approved,new AbortController().signal,
    (signal,meter)=>ask(approved,repo,signal,meter))
  const [result,replay]=await Promise.all([request(),request()])
  assert.equal(replay.reused,true)
  assert.equal(sdk.mock.callCount(),1)
  const [cmd]=sdk.mock.calls[0].arguments
  assert(cmd instanceof ConverseCommand)
  assert.equal(cmd.input.modelId,models.text)
  assert.deepEqual(cmd.input.inferenceConfig,{maxTokens:16384})
  assert.deepEqual(JSON.parse(cmd.input.messages[0].content[0].text),{question:body.question,context:[pack],links:[],decisions})
  assert.equal(result.provenance.orchestration,'strands-graph')
  assert.equal(result.budget.modelCalls,1)
  assert.equal(result.budget.graphSteps,9)
  assert.equal(result.usage.outputTokens,100)
  assert.deepEqual(result.toolResults.map(({tool,evidence})=>({tool,evidence})),tools)
  assert(result.toolResults[1].anchors.some(a=>a.id==='math.test.js'))
  assert(result.toolResults.slice(-2).every(r=>r.approval))
  assert.equal(result.provenance.executed,false)
  assert.equal(runs.length,1)
  const [run]=runs
  assert.equal(run.config.maxConcurrency,2)
  assert.equal(run.config.maxSteps,9)
  assert.equal(run.config.timeout,48_000)
  assert.equal(run.result.status,Status.COMPLETED)
  assert.deepEqual(run.ids.slice(0,3),['plan','ground','index'])
  assert.deepEqual(run.ids.slice(3).sort(),tools.map((_,i)=>'read-'+(i+1)))
  assert.doesNotMatch(JSON.stringify(run),/math\.js|doubleIt|private-fixture|doubles its argument/)
})

test('invalid plan fails before index or reads, and a citation-only turn skips every optional branch',async t=>{
  const runs=observe(t)
  const invalid=[
    [...tools,{tool:'inspect',evidence:pack.key}],
    [tools[0],{tool:'shell',evidence:pack.key}],
    [tools[0],{tool:'inspect',evidence:'E98'}],
    [tools[0],{...tools[1],path:'math.test.js'}]
  ]
  const sdk=mock(t,async()=>response({steps,tools:invalid.shift()}))
  while (invalid.length) {
    await assert.rejects(ask(body,repo),e=>e.code==='INVALID_MODEL_OUTPUT')
    assert.deepEqual(runs.at(-1).ids,['plan','ground'])
    assert.equal(runs.at(-1).result.status,Status.FAILED)
  }
  const answer=await ask(body,repo)
  assert.deepEqual(runs.at(-1).ids,['plan','ground','index'])
  assert.deepEqual(answer.toolResults,[])
  assert.equal(answer.budget.graphSteps,3)
  assert.equal(sdk.mock.callCount(),5)
})

test('no provider on missing consent, exhausted budget or pre-abort; cancellation propagates without a retry',async t=>{
  const runs=observe(t)
  const stop=new AbortController()
  const sdk=mock(t,async (_cmd,{abortSignal})=>{
    stop.abort()
    abortSignal.throwIfAborted()
    return response({steps,tools})
  })
  await assert.rejects(ask({...body,consent:false},repo),e=>e.code==='CONSENT_REQUIRED')
  await assert.rejects(ask(body,repo,AbortSignal.abort()),e=>e.code==='MODEL_CANCELLED')
  assert.equal(runs.length,0)
  const gate=createModelGate({budgetUsd:0})
  await assert.rejects(gate.run('actor','/api/ask',body,new AbortController().signal,
    (signal,meter)=>ask(body,repo,signal,meter)),e=>e.code==='MODEL_BUDGET')
  assert.deepEqual(runs[0].ids,['plan'])
  assert.equal(sdk.mock.callCount(),0)
  await assert.rejects(ask(body,repo,stop.signal),e=>e.code==='MODEL_CANCELLED')
  assert(sdk.mock.calls[0].arguments[1].abortSignal.aborted)
  assert.equal(sdk.mock.callCount(),1)
})

test('a graph deadline or failure after a paid send releases no partial answer and never falls back to a second send',async t=>{
  const deadline=new AbortController()
  const timeout=AbortSignal.timeout
  t.mock.method(AbortSignal,'timeout',ms=>ms===48_000?deadline.signal:timeout(ms))
  const sdk=mock(t,async (_cmd,{abortSignal})=>{
    deadline.abort()
    abortSignal.throwIfAborted()
    return response({steps,tools})
  })
  await assert.rejects(ask(body,repo),e=>e.code==='MODEL_TIMEOUT'&&e.status===504)
  assert.equal(sdk.mock.callCount(),1)
  assert(sdk.mock.calls[0].arguments[1].abortSignal.aborted)
  AbortSignal.timeout.mock.restore()

  const original=Graph.prototype.invoke
  t.mock.method(Graph.prototype,'invoke',async function(...args) {
    await original.apply(this,args)
    throw Error('private graph failure')
  })
  sdk.mock.mockImplementation(async()=>response({steps,tools}))
  await assert.rejects(ask(body,repo),e=>e.code==='UNAVAILABLE'&&!e.message.includes('private graph failure'))
  assert.equal(sdk.mock.callCount(),2)
})
