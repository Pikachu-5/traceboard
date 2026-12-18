// Loopback HTTP with the real auth boundary, snapshot cache, Bedrock gate and
// repository routes. Substitute SDK transport only. No cloud or repo execution.
import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {request} from 'node:http'
import {randomUUID} from 'node:crypto'
import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {BedrockRuntimeClient} from '@aws-sdk/client-bedrock-runtime'
import {DynamoDBClient,QueryCommand,PutItemCommand} from '@aws-sdk/client-dynamodb'
import {SQSClient} from '@aws-sdk/client-sqs'
import {folder} from '../import.js'
import {evidence} from '../../src/investigation.js'

const host='fixture.cloudfront.net',at=Date.now(),actors={owner:randomUUID(),guest:randomUUID()}
Object.assign(process.env,{
  TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:'1',TRACEBOARD_GOVERNANCE:'0',TRACEBOARD_HOST_REGION:'us-east-1',
  TRACEBOARD_PUBLIC_HOST:host,AWS_EC2_METADATA_DISABLED:'true',TRACEBOARD_GITHUB_WEBHOOK_ROUTES:'[]',
  POOL:'us-east-1_Fixture',CLIENT:'fixture',TABLE:'fixture',BUCKET:'fixture',WORKFLOW:'fixture',QUEUE:'fixture',
  EXPIRES:new Date(at+4*86_400_000).toISOString()
})
const repo=folder({name:'tuning-guide',files:{'main.js':'export const play = value => value * 2'}})
const packs=evidence(repo,'main.js',1,'')
const fact={id:'main.js',line:1,text:'play doubles the input frequency.'}
const model={replyKind:'answer',text:'play doubles its input.',citations:[{evidence:'E1',line:1,caption:'play multiplies the input by 2.',label:'static'}],
  actions:[],tools:[],learningFacts:[{text:fact.text,evidence:'E1',line:1,quote:'value * 2'}]}
const modelWire=()=>({stopReason:'end_turn',output:{message:{content:[{text:JSON.stringify(model)}]}},usage:{inputTokens:50,outputTokens:70}})
const pin=data=>({snapshotId:data.snapshotId,revision:data.revision,digest:data.digest,commit:data.commit})
function dataStore(){
  const rows=new Map(),state={unavailable:false,onWrite:null}
  return {rows,state,send:async command=>{
    assert.equal(command.input.TableName,'fixture')
    if(state.unavailable)throw Error('masked SDK error')
    const values=command.input.ExpressionAttributeValues
    if(command instanceof QueryCommand){
      const pk=values[':pk'].S,sk=values[':sk'].S
      assert.match(pk,/^learn#[\w-]+$/);assert.match(sk,/^v1#[a-f0-9]{64}$/)
      assert.equal(command.input.ConsistentRead,true);assert.equal(command.input.Limit,1)
      const item=rows.get(pk+'/'+sk)
      return {Items:item?[structuredClone(item)]:[]}
    }
    assert(command instanceof PutItemCommand)
    const {Item,ConditionExpression}=command.input
    await state.onWrite?.(Item)
    const id=Item.pk.S+'/'+Item.sk.S,old=rows.get(id)
    if(values?.[':rev']){
      assert.match(ConditionExpression,/#rev = :rev/)
      if(old?.version.S!==values[':rev'].S)throw Error('CAS')
      if(values[':now']&&Number(old?.expires.N)<=Number(values[':now'].N))throw Error('expired CAS')
    }else{
      assert.equal(ConditionExpression,'attribute_not_exists(pk)')
      if(old)throw Error('already exists')
    }
    rows.set(id,structuredClone(Item))
    return {}
  }}
}

test('hosted memory requires opt-in, exact actor and snapshot; clear during Bedrock never resurrects old notes',async t=>{
  const db=dataStore()
  t.mock.method(CognitoJwtVerifier,'create',()=>({verify:async token=>{
    if(!Object.hasOwn(actors,token))throw Error('signed out')
    return {sub:actors[token]}
  }}))
  t.mock.method(SQSClient.prototype,'send',(_,options)=>new Promise(resolve=>{
    if(options.abortSignal.aborted)resolve({})
    else options.abortSignal.addEventListener('abort',()=>resolve({}),{once:true})
  }))
  t.mock.method(DynamoDBClient.prototype,'send',db.send)
  const sdk=t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>modelWire())
  const {createTraceboardServer}=await import('../index.js')
  const {snapshotCache}=await import('../snapshots.js')
  const cache=snapshotCache(),app=createTraceboardServer({cache}).listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>new Promise(resolve=>app.close(resolve)))
  async function post(user,path,body,expected=200){
    const res=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port:app.address().port,method:'POST',path:'/api/'+path,
        headers:{Host:host,Origin:'https://'+host,Cookie:'__Host-trace='+user,'Content-Type':'application/json'}},resolve)
      req.once('error',reject);req.end(JSON.stringify(body))
    })
    let text='';for await(const chunk of res)text+=chunk
    assert.equal(res.statusCode,expected,text);return JSON.parse(text)
  }
  const src=await post('owner','folder',{name:repo.name,files:repo.files}),identity=pin(src)
  assert.equal(src.capabilities.learning,true)
  const mem=(op,extra={})=>({op,...identity,...extra})
  const ask=(question,extra={})=>({...identity,turnMode:'canvas',consent:true,context:JSON.stringify(packs),question,...extra})
  const off=(await post('owner','learning',mem('get'))).learning
  assert.deepEqual(off,{available:true,enabled:false,epoch:null,facts:[]})
  assert.equal((await post('nobody','learning',mem('get'),401)).login,true)
  assert.equal((await post('guest','learning',mem('get'),410)).code,'SNAPSHOT_EXPIRED')
  assert.equal((await post('owner','learning',mem('enable',{facts:[fact]}),422)).code,'INVALID_INPUT')
  assert.equal((await post('owner','learning',mem('enable',{digest:'bad'}),409)).code,'STALE_REVISION')
  assert.equal((await post('owner','ask',ask('No opt-in yet.'))).learning.status,'off')
  assert.equal(db.rows.size,0)
  const on=(await post('owner','learning',mem('enable',{epoch:null}))).learning
  assert.equal(on.enabled,true);assert.match(on.epoch,/^[a-f0-9-]{36}$/)
  const answer=await post('owner','ask',ask('What does play do?'))
  assert.equal(answer.learning.status,'saved')
  assert.equal(answer.learning.facts,undefined) // fetch authoritative, never response-cache notes
  assert.deepEqual((await post('owner','learning',mem('get'))).learning.facts,[fact])
  const [row]=[...db.rows.values()]
  assert.equal(row.pk.S,'learn#'+actors.owner)
  assert.deepEqual(Object.keys(row).sort(),['enabled','epoch','expires','facts','pk','sk','version'])
  assert(!JSON.stringify(row).includes('What does'))
  assert(!JSON.stringify(row).includes('value * 2'))
  assert(!JSON.stringify(row).includes(repo.name))
  assert(Number(row.expires.N)*1000 <= at+3*86_400_000+5_000)
  const guest=await post('guest','folder',{name:repo.name,files:repo.files})
  assert.deepEqual((await post('guest','learning',{...pin(guest),op:'get'})).learning,off)
  for(const changed of [
    {...repo,scope:'module'},
    {...repo,connector:'zip'},
    {...repo,commit:'a'.repeat(40)},
    folder({name:repo.name,files:{'main.js':'export const play = value => value * 3'}})
  ]){
    const imported=cache.remember(actors.owner,changed)
    assert.deepEqual((await post('owner','learning',{...pin(imported),op:'get'})).learning,off)
  }
  const privateRepo=cache.remember(actors.owner,{...repo,connector:'github-app',access:'installation'})
  assert.equal((await post('owner','learning',{...pin(privateRepo),op:'enable'},403)).code,'SOURCE_ACCESS')
  let providerStarted,finish
  const started=new Promise(resolve=>{providerStarted=resolve})
  sdk.mock.mockImplementation(async()=>{providerStarted();return new Promise(resolve=>{finish=()=>resolve(modelWire())})})
  const pending=post('owner','ask',ask('Arrive after clear.'))
  await started
  const cleared=(await post('owner','learning',mem('clear',{epoch:on.epoch}))).learning
  assert(cleared.enabled);assert.notEqual(cleared.epoch,on.epoch)
  finish()
  assert.equal((await pending).learning.status,'stale')
  assert.deepEqual((await post('owner','learning',mem('get'))).learning,cleared)
  assert.equal((await post('owner','learning',mem('disable',{epoch:on.epoch}),409)).code,'STALE_LEARNING')
  assert.equal((await post('owner','learning',mem('disable',{epoch:cleared.epoch}))).learning.enabled,false)
  db.state.unavailable=true
  assert.equal((await post('owner','learning',mem('get'),503)).code,'UNAVAILABLE')
  sdk.mock.mockImplementation(async()=>modelWire())
  const degraded=await post('owner','ask',ask('Still answer if storage is down.'))
  assert.equal(degraded.text,model.text);assert.equal(degraded.learning.status,'unavailable')
})

test('condition on row version prevents late save racing disable; expiry and per-revision cap',async()=>{
  const {createLearningStore}=await import('../learningStore.js')
  const db=dataStore()
  let clock=at
  const store=createLearningStore({configured:true,table:'fixture',expiresAt:new Date(at+86_400_000).toISOString(),now:()=>clock,send:db.send})
  const many=folder({name:'note-cap',files:{'main.js':Array.from({length:20},(_,i)=>'export const node'+i+' = '+i).join('\n')}})
  const actor=actors.owner
  const launch=async repo=>store.capture(actor,repo)
  const report=(repo,learningFacts)=>({revision:repo.revision,digest:repo.digest,commit:repo.commit,learningFacts,provenance:{provider:'bedrock'},
    steps:learningFacts.map(f=>({...f,label:'static'}))})
  const on=await store.operate(actor,many,{op:'enable'})
  for(let i=0;i<20;i++){
    const f={...fact,line:i+1,text:'The numbered landmark is a useful starting point.'}
    assert.equal((await store.remember(actor,many,await launch(many),report(many,[f]))).status,'saved')
  }
  const result=await store.operate(actor,many,{op:'get'})
  assert.equal(result.facts.length,16);assert.equal(result.facts[0].line,5)
  assert.equal(result.epoch,on.epoch)
  let race=true
  db.state.onWrite=async item=>{
    if(race&&item.enabled.BOOL){race=false;await store.operate(actor,many,{op:'disable',epoch:on.epoch})}
  }
  const late=report(many,[{...fact,text:'A useful landmark on this line.'}])
  assert.equal((await store.remember(actor,many,await launch(many),late)).status,'stale')
  const off=await store.operate(actor,many,{op:'get'})
  assert(!off.enabled);assert.deepEqual(off.facts,[])
  clock=at+86_400_001
  assert(!store.available(actor))
  assert.equal((await launch(many)).status,'off')
})

test('governed stacks use no durable learning store',async t=>{
  const {createLearningStore}=await import('../learningStore.js')
  const saved=process.env.TRACEBOARD_GOVERNANCE
  t.after(()=>{process.env.TRACEBOARD_GOVERNANCE=saved})
  process.env.TRACEBOARD_GOVERNANCE='1'
  const send=t.mock.fn(()=>{throw Error('governed memory must not reach DynamoDB')})
  const disabled=createLearningStore({send})
  assert.equal(disabled.available(actors.owner),false)
  assert.equal(disabled.supported(actors.owner,repo),false)
  assert.deepEqual(await disabled.capture(actors.owner,repo),{status:'off'})
  await assert.rejects(disabled.operate(actors.owner,repo,{op:'enable'}),{code:'UNAVAILABLE'})
  assert.equal(send.mock.callCount(),0)
})
