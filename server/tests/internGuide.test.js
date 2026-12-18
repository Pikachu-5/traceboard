// Exercise the real HTTP route, snapshot ownership and budget/idempotency
// gate. Only the final SDK send is substituted. Never contact AWS or run
// imported repository code.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {BedrockRuntimeClient} from '@aws-sdk/client-bedrock-runtime'
import {folder} from '../import.js'
import {evidence} from '../../src/investigation.js'

Object.assign(process.env,{TRACEBOARD_BEDROCK:'1',TRACEBOARD_HOSTED:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {ask}=await import('../bedrock.js')
const repo=folder({name:'instrument-catalog',files:{
  'src/main.js':"import {scale} from './pitch.js'\nexport const play = value => scale(value)",
  'src/pitch.js':'export const scale = f => f * 2',
  'unrelated.js':"export const nonreviewed = 'NEVER SEND CONTENT OR PATH'"
}})
const packs=evidence(repo,'src/main.js',2,'',['src/pitch.js']).slice(0,2)
const body={revision:repo.revision,digest:repo.digest,commit:repo.commit,turnMode:'handoff',consent:true,
  context:JSON.stringify(packs),question:'Bring the next intern up to speed.'}
const ref={evidence:'E1',line:2,quote:'scale(value)'}
const finding={text:'Start at play: it delegates to scale.',citations:[ref]}
const output={title:'Follow play into scale',sections:[{heading:'Start here',items:[finding]},
  {heading:'Next steps',items:[{text:'Read how the frequency is doubled.',citations:[{evidence:'E2',line:1,quote:'f * 2'}]}]}]}
const wire=out=>({stopReason:'end_turn',usage:{inputTokens:80,outputTokens:100},output:{message:{content:[{text:JSON.stringify(out)}]}}})
const fail=(fn,code)=>assert.rejects(fn,e=>e.code===code)
const canvas={replyKind:'answer',text:'play delegates to scale.',citations:[
  {evidence:'E1',line:2,label:'static',caption:'play calls scale.'}],actions:[{type:'circle',id:'E1'}],tools:[],
  learningFacts:[{...ref,text:'play delegates frequency conversion to scale.'}]}

test('handoff HTTP: pinned approved material goes to exactly one model; no draft masquerades as a generated report',async t=>{
  let packet
  const sdk=t.mock.method(BedrockRuntimeClient.prototype,'send',async cmd=>{
    packet=JSON.parse(cmd.input.messages[0].content[0].text)
    assert(cmd.input.system[0].text.includes('personal handoff'));return wire(output)
  })
  const {createTraceboardServer}=await import('../index.js')
  const app=createTraceboardServer().listen(0,'127.0.0.1')
  t.after(()=>new Promise(ok=>{app.close(ok);app.closeAllConnections()}))
  await once(app,'listening')
  async function post(path,body,status=200){
    const res=await fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,
      {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
    const data=await res.json();assert.equal(res.status,status,data.error);return data
  }
  const imported=await post('folder',{name:repo.name,files:repo.files})
  const req={...body,revision:imported.revision,digest:imported.digest,commit:imported.commit,snapshotId:imported.snapshotId}
  assert.equal((await post('ask',{...req,digest:'old'},409)).code,'STALE_REVISION')
  assert.equal((await post('ask',{...req,snapshotId:'expired'},410)).code,'SNAPSHOT_EXPIRED')
  assert.equal((await post('ask',{...req,consent:false},403)).code,'CONSENT_REQUIRED')
  assert.equal((await post('ask',{...req,context:'[]'},422)).code,'INVALID_INPUT')
  const history=[{role:'user',text:'Show me where pitch changes.'}]
  const learningContext=[{text:'play delegates to scale.',id:'src/main.js',line:2}]
  assert.equal((await post('ask',{...req,history},403)).code,'CONSENT_REQUIRED')
  assert.equal((await post('ask',{...req,learningContext},403)).code,'CONSENT_REQUIRED')
  assert.equal((await post('ask',{...req,learningContext:[{...learningContext[0],id:'unrelated.js'}],learningConsent:true},409)).code,'STALE_SELECTION')
  assert.equal(sdk.mock.callCount(),0)
  const approved={...req,history,historyConsent:true,learningContext,learningConsent:true,requestId:'handoff_once'}
  const result=await post('ask',approved)
  assert.deepEqual(packet,{context:packs,question:req.question,links:[],history,
    learningContext:[{text:learningContext[0].text,evidence:'E1',line:2}]})
  assert(!JSON.stringify(packet).includes('unrelated'))
  assert.equal(result.provenance.provider,'bedrock');assert.equal(result.provenance.executed,false)
  assert.equal(result.budget.modelCalls,1);assert.equal(result.budget.toolRequests,0)
  assert.equal(result.revision,imported.revision);assert.equal(result.replyKind,'handoff')
  assert.equal(result.handoff.title,output.title)
  assert.deepEqual(result.handoff.sections[0].items,[{text:finding.text,citations:[{id:'src/main.js',line:2}]}])
  assert.deepEqual(result.handoff,(await post('ask',approved)).handoff)
  assert.equal(sdk.mock.callCount(),1)
  sdk.mock.mockImplementation(async()=>{throw Object.assign(new Error('provider unavailable'),{name:'AccessDeniedException'})})
  const denied=await post('ask',{...req,question:'Generate a different handoff.'},403)
  assert.equal(denied.code,'MODEL_ACCESS');assert.equal(denied.handoff,undefined);assert.equal(sdk.mock.callCount(),2)
})

test('reject fabricated lines, unsupported operational assertions, malformed and non-source reports atomically',async t=>{
  const one=(item,heading='Start here')=>({title:'Source walk',sections:[{heading,items:[item]}]})
  let out
  const sdk=t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>wire(out))
  for(out of [
    one({...finding,citations:[{...ref,evidence:'E9'}]}),one({...finding,citations:[{...ref,line:7}]}),
    one({...finding,citations:[{...ref,quote:'not in this line'}]}),one({...finding,citations:[ref,ref]}),
    one({...finding,citations:[]}),one({...finding,text:'Tests passed.'}),one({...finding,text:'The patch landed.'}),
    one({...finding,text:'We deployed v4.'}),one(finding,'Next steps'),{...output,sendTo:'team'},
    {...output,title:'Tests ran successfully'}, {...output,sections:[...output.sections,output.sections[0]]}
  ])await fail(()=>ask(body,repo),'INVALID_MODEL_OUTPUT')
  assert.equal(sdk.mock.callCount(),12)
})

test('source-backed learning and repo orientation: notes bind to a reviewed, statically cited line; no implicit egress',async t=>{
  let out=canvas,packet
  const sdk=t.mock.method(BedrockRuntimeClient.prototype,'send',async cmd=>{
    packet=JSON.parse(cmd.input.messages[0].content[0].text);return wire(out)
  })
  const req={...body,turnMode:'canvas',question:'Where should a new engineer begin?',orientation:true}
  const result=await ask(req,repo)
  assert.deepEqual(result.learningFacts,[{id:'src/main.js',line:2,text:canvas.learningFacts[0].text}])
  assert.deepEqual(packet.orientation.landmarks,[{evidence:'E1',role:'possible entry'}])
  assert(!JSON.stringify(packet).includes('nonreviewed'))
  for(out of [
    {...canvas,learningFacts:[{...canvas.learningFacts[0],line:1}]},
    {...canvas,learningFacts:[{...canvas.learningFacts[0],quote:'return scale()'}]},
    {...canvas,learningFacts:[{...canvas.learningFacts[0],text:'We changed the conversion.'}]},
    {...canvas,citations:[{...canvas.citations[0],label:'hypothesis'}]}
  ])await fail(()=>ask(req,repo),'INVALID_MODEL_OUTPUT')
  assert.equal(sdk.mock.callCount(),5)
  await fail(()=>ask({...req,learningContext:[{id:'src/main.js',line:8,text:'Other line.'}],learningConsent:true},repo),'STALE_SELECTION')
  assert.equal(sdk.mock.callCount(),5)
})

test('cancelled handoff discards a late provider completion without a result',async t=>{
  const ctl=new AbortController()
  t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>{ctl.abort();return wire(output)})
  await fail(()=>ask(body,repo,ctl.signal),'MODEL_CANCELLED')
})
