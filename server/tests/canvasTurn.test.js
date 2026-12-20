// Real model gate, real Strands graph; mock the provider transport before any
// call. No cloud credentials, external I/O, or repository code execution.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {BedrockRuntimeClient} from '@aws-sdk/client-bedrock-runtime'
import {folder} from '../import.js'
import {createModelGate} from '../modelGate.js'
import {evidence} from '../../src/investigation.js'
import {investigate} from '../investigate.js'

Object.assign(process.env,{TRACEBOARD_BEDROCK:'1',TRACEBOARD_HOSTED:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {ask}=await import('../bedrock.js')
const repo=folder({name:'calendar',files:{
  'book.js':"import {stamp} from './date.js'\nexport const book=()=>stamp()",
  'date.js':"export const stamp=()=>Date.now()\n// global index",
  'unused.js':"export const unrelatedFixture='never send this text'"
}})
const packs=evidence(repo,'book.js',1,'',['date.js']).slice(0,2)
const pin={revision:repo.revision,digest:repo.digest,commit:repo.commit}
const body={...pin,consent:true,question:'Show the clock dependency.',context:JSON.stringify(packs),turnMode:'canvas'}
const citation={evidence:'E1',line:2,label:'static',caption:'The booking function calls stamp.'}
const base={replyKind:'answer',text:'Booking delegates to stamp.',citations:[citation],actions:[],tools:[]}
const reply=output=>({stopReason:'end_turn',usage:{inputTokens:40,outputTokens:80},output:{message:{content:[{text:JSON.stringify(output)}]}}})
const mock=(t,fn)=>t.mock.method(BedrockRuntimeClient.prototype,'send',fn)
const fails=(code,call)=>assert.rejects(call,e=>e.code===code)

test('the model—not the question wording—chooses a plain reply, diagram action, clarification or change suggestion',async t=>{
  let output={...base}
  const sdk=mock(t,async()=>reply(output))
  let result=await ask(body,repo)
  assert.equal(result.plan,null)
  assert.equal(result.replyKind,'answer')
  assert.deepEqual(result.steps,[{id:'book.js',line:2,label:'static',caption:citation.caption}])
  assert.equal(result.provenance.provider,'bedrock')
  assert.equal(result.budget.actions,0)
  output={...base,actions:[{type:'trace',ids:['E1','E2']},{type:'openSource',id:'E1',line:2}],tools:[{tool:'references',evidence:'E2'}]}
  result=await ask({...body,linksConsent:true},repo)
  assert.deepEqual(result.plan.actions,[{type:'trace',ids:['book.js','date.js']},{type:'openSource',id:'book.js',line:2}])
  assert.equal(result.toolResults[0].tool,'references')
  output={replyKind:'clarify',text:'Which date behavior do you mean?',citations:[],actions:[]}
  result=await ask({...body,context:'[]'},repo)
  assert.equal(result.replyKind,'clarify');assert.equal(result.plan,null);assert.deepEqual(result.steps,[])
  assert.equal(result.budget.used,0)
  assert.deepEqual(JSON.parse(sdk.mock.calls[2].arguments[0].input.messages[0].content[0].text).context,[])
  output={...base,replyKind:'suggestChange',text:'Consider injecting a clock to make booking deterministic.'}
  result=await ask(body,repo)
  assert.equal(result.replyKind,'suggestChange');assert.equal(result.diff,undefined);assert.equal(result.provenance.executed,false)
  assert.equal(sdk.mock.callCount(),4)
})

test('only reviewed messages, selection keys, source and links reach the explicit single request',async t=>{
  const sdk=mock(t,async()=>reply(base))
  const history=[{role:'user',text:'Keep dates deterministic.'},{role:'assistant',text:'Which function should we inspect?'}]
  const board={focus:'E1',selected:['E2']}
  const good={...body,history,historyConsent:true,board,boardConsent:true,requestId:'shared-turn-001'}
  for(const [q,code] of [
    [{consent:false},'CONSENT_REQUIRED'],[{...pin,digest:'wrong'},'STALE_REVISION'],[{commit:undefined},'STALE_REVISION'],
    [{history},'CONSENT_REQUIRED'],[{history:[{role:'system',text:'Fixture'}],historyConsent:true},'INVALID_HISTORY'],
    [{history:[{role:'user',text:'A'.repeat(1201)}],historyConsent:true},'INVALID_HISTORY'],
    [{history:[{role:'user',text:'password="not-real"'}],historyConsent:true},'INVALID_HISTORY'],
    [{board},'CONSENT_REQUIRED'],[{board:{focus:'E9',selected:[]},boardConsent:true},'STALE_SELECTION'],
    [{board:{...board,ink:'private-stroke'},boardConsent:true},'STALE_SELECTION'],
    [{context:JSON.stringify([{...packs[0],text:'1 stale source'}])},'STALE_REVISION']
  ])await fails(code,()=>ask({...body,...q},repo))
  assert.equal(sdk.mock.callCount(),0)
  const gate=createModelGate({budgetUsd:1})
  const run=(q)=>gate.run('tester','/api/ask',q,new AbortController().signal,(sig,meter)=>ask(q,repo,sig,meter))
  const [first,replay]=await Promise.all([run(good),run(good)])
  assert.equal(first.budget.modelCalls,1);assert.equal(replay.reused,true)
  await fails('IDEMPOTENCY_CONFLICT',()=>run({...good,history:[history[0]]}))
  assert.equal(sdk.mock.callCount(),1)
  const payload=JSON.parse(sdk.mock.calls[0].arguments[0].input.messages[0].content[0].text)
  assert.deepEqual(payload,{question:body.question,context:packs,links:[],history,board})
  assert(!JSON.stringify(payload).includes('never send this text'))
})

test('single-key model highlights still require reviewed targets and become canonical selections',async t=>{
  let actions=[{type:'highlight',id:'E1'},{type:'highlight',id:'E2',text:'Follow the import'}]
  const sdk=mock(t,async()=>reply({...base,actions}))
  const result=await ask({...body,linksConsent:true},repo)
  assert.deepEqual(result.plan.actions,[
    {type:'highlight',ids:['book.js']},
    {type:'highlight',ids:['date.js'],text:'Follow the import'}
  ])
  actions=[{type:'dim',id:'E2'},{type:'highlight',ids:['E1','E2']}]
  assert.deepEqual((await ask(body,repo)).plan.actions,[
    {type:'dim',ids:['date.js']},{type:'highlight',ids:['book.js','date.js']}
  ])
  const invalid=[
    {type:'highlight',id:'E3'},{type:'highlight',id:'book.js'},
    {type:'highlight',id:['E1']},{type:'highlight',id:'E1',ids:['E2']},
    {type:'dim',id:'E1',source:'E2'},{type:'trace',id:'E1'},
    {type:'trace',ids:['E1','E2']}
  ]
  for(const bad of invalid) {
    actions=[{type:'highlight',id:'E1'},bad]
    await fails('INVALID_MODEL_OUTPUT',()=>ask(body,repo))
  }
  assert.equal(sdk.mock.callCount(),invalid.length+2)
})

test('invalid native output is atomic: no hidden fallback, rerun, diff, or ungrounded source navigation',async t=>{
  let output
  const sdk=mock(t,async()=>reply(output))
  const invalid=[
    {...base,replyKind:'automaticallyApply'}, {...base,diff:'a fabricated delta'},
    {...base,citations:[]}, {...base,citations:[{...citation,evidence:'E77'}]},
    {...base,citations:[{...citation,line:3}]}, {...base,citations:[{...citation,shell:'write'}]},
    {...base,actions:[{type:'trace',ids:['E1','E2']}]},
    {...base,actions:[{type:'openSource',id:'E1',line:700}]},
    {...base,actions:[{type:'shell',id:'E1'}]}, {...base,tools:[{tool:'proposeChange',evidence:'E1'}]},
    {replyKind:'clarify',text:'Which behavior?',citations:[],actions:[{type:'restore'}],tools:[]}
  ]
  for(output of invalid)await fails('INVALID_MODEL_OUTPUT',()=>ask(body,repo))
  assert.equal(sdk.mock.callCount(),invalid.length)
  const local=investigate(repo,{question:body.question,id:'book.js',line:1})
  assert.equal(local.provenance.provider,'index')
  assert.equal(local.replyKind,undefined)
})

test('cancellation cannot publish or cache a late collaborative response',async t=>{
  const stop=new AbortController(),gate=createModelGate({budgetUsd:1})
  let resolveSend,started
  const sent=new Promise(resolve=>{started=resolve})
  const sdk=mock(t,async()=>{started();return new Promise(resolve=>{resolveSend=()=>resolve(reply(base))})})
  const request=gate.run('tester','/api/ask',body,stop.signal,(sig,meter)=>ask(body,repo,sig,meter))
  await sent
  stop.abort();resolveSend()
  await fails('MODEL_CANCELLED',()=>request)
  assert.equal(sdk.mock.callCount(),1)
  assert.deepEqual(repo.files['book.js'],"import {stamp} from './date.js'\nexport const book=()=>stamp()")
})

test('actual HTTP endpoint pins the actor snapshot before dispatch and honors explicit source-only recovery',async t=>{
  const sdk=mock(t,async()=>reply(base))
  const {createTraceboardServer}=await import('../index.js')
  const server=createTraceboardServer().listen(0,'127.0.0.1')
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  async function post(route,payload,expected=200){
    const res=await fetch(origin+'/api/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
    const data=await res.json();assert.equal(res.status,expected,data.error);return data
  }
  const snap=await post('folder',{name:repo.name,files:repo.files})
  const b={...body,revision:snap.revision,digest:snap.digest,commit:snap.commit,snapshotId:snap.snapshotId}
  assert.equal((await post('ask',{...b,consent:false},403)).code,'CONSENT_REQUIRED')
  assert.equal((await post('ask',{...b,snapshotId:'absent'},410)).code,'SNAPSHOT_EXPIRED')
  assert.equal((await post('ask',{...b,digest:'outdated'},409)).code,'STALE_REVISION')
  assert.equal(sdk.mock.callCount(),0)
  const first=await post('ask',b)
  assert.equal(first.replyKind,'answer');assert.equal(first.plan,null)
  assert.equal(first.text,base.text);assert.equal(first.budget.modelCalls,1)
  sdk.mock.mockImplementation(async()=>reply({...base,actions:[{type:'writeFile'}]}))
  const next={...b,question:'What about booking on another date?',history:[{role:'user',text:b.question}],historyConsent:true}
  assert.equal((await post('ask',next,502)).code,'INVALID_MODEL_OUTPUT')
  // The client can request a local result explicitly; it cannot convert a
  // rejected model response into a successful one or start another paid call.
  const local=await post('investigate',{...pin,revision:snap.revision,digest:snap.digest,commit:snap.commit,
    snapshotId:snap.snapshotId,question:next.question,id:'book.js',line:2})
  assert.equal(local.provenance.provider,'index');assert.equal(sdk.mock.callCount(),2)
})

test('session styles require consent and proposed edits stay inside cited source',async t=>{
  const preference='Use descriptive names'
  const proposal={evidence:'E1',summary:'Rename book',edits:[{find:'const book=',replace:'const bookAppointment='}],tests:['Check callers'],rollback:'Restore book'}
  const out={...base,replyKind:'suggestChange',preference,proposal}
  const sdk=mock(t,async()=>reply(out))
  const req={...body,question:preference+' for the booking function.',stylePreferences:['Prefer const']}
  await fails('INVALID_INPUT',()=>ask(req,repo))
  assert.equal(sdk.mock.callCount(),0)
  const answer=await ask({...req,styleConsent:true},repo)
  assert.match(answer.proposal.diff,/bookAppointment/)
  assert.equal(answer.preference,preference)
  assert.equal(answer.proposal.verified,false)
  assert.doesNotMatch(repo.files['book.js'],/bookAppointment/)
  proposal.edits[0].find='unreviewed'
  const rejected=await ask(body,repo)
  assert.equal(rejected.preference,undefined)
  assert.equal(rejected.proposal,undefined)
  assert.equal(rejected.draftRejected,true)
})
