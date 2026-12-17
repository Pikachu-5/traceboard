import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {request} from 'node:http'
import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {DynamoDBClient,QueryCommand,PutItemCommand} from '@aws-sdk/client-dynamodb'
import {SQSClient} from '@aws-sdk/client-sqs'
import {identity} from '../../src/evidence.js'
import {sha256} from '../analyze.js'

test('hosted HTTP grant lifecycle: verified viewer AND independent source, no bearer links, owner revocation',async t=>{
  Object.assign(process.env,{TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:'0',AWS_EC2_METADATA_DISABLED:'true',
    POOL:'ap-southeast-2_Fixture',CLIENT:'test',TABLE:'test',BUCKET:'test',WORKFLOW:'test',QUEUE:'test',
    TRACEBOARD_HOST_REGION:'ap-southeast-2',TRACEBOARD_PUBLIC_HOST:'example.cloudfront.net',EXPIRES:new Date(Date.now()+36*60*60*1000).toISOString()})
  const actors={owner:randomUUID(),guest:randomUUID(),outsider:randomUUID()}
  t.mock.method(CognitoJwtVerifier,'create',()=>({verify:async token=>{
    if(!Object.hasOwn(actors,token))throw Error()
    return {sub:actors[token]}
  }}))
  t.mock.method(SQSClient.prototype,'send',(_,opts)=>new Promise(resolve=>
    opts.abortSignal.addEventListener('abort',()=>resolve({}),{once:true})))
  const rows=new Map()
  t.mock.method(DynamoDBClient.prototype,'send',async command=>{
    const q=command.input
    assert.equal(q.TableName,'test')
    if(command instanceof PutItemCommand) {
      const key=q.Item.pk.S+'/'+q.Item.sk.S
      const exists=rows.has(key)
      assert(['attribute_not_exists(pk)','attribute_exists(pk)'].includes(q.ConditionExpression))
      if(q.ConditionExpression==='attribute_not_exists(pk)'?exists:!exists)throw Error('conditional conflict')
      rows.set(key,structuredClone(q.Item))
      return {}
    }
    assert(command instanceof QueryCommand)
    assert.equal(q.ConsistentRead,true)
    const pk=q.ExpressionAttributeValues[':p'].S,sk=q.ExpressionAttributeValues[':s']?.S
    const Items=[...rows.values()].filter(item=>item.pk.S===pk && (!sk||item.sk.S===sk))
    return {Items:Items.map(item=>{
      if(!q.ProjectionExpression)return item
      const selected=Object.values(q.ExpressionAttributeNames)
      return Object.fromEntries(Object.entries(item).filter(([k])=>selected.includes(k)))
    })}
  })
  const {createTraceboardServer}=await import('../index.js')
  const server=createTraceboardServer()
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>server.close())
  async function call(who,body,expected=200,route='walkthrough') {
    const res=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port:server.address().port,path:'/api/'+route,method:'POST',
        headers:{Host:'example.cloudfront.net',Origin:'https://example.cloudfront.net',
          Cookie:'__Host-trace='+who,'Content-Type':'application/json'}},resolve)
      req.once('error',reject);req.end(JSON.stringify(body))
    })
    let text=''
    for await(const chunk of res)text+=chunk
    assert.equal(res.statusCode,expected,text.slice(0,250))
    assert.equal(res.headers['cache-control'],'no-store')
    return JSON.parse(text)
  }
  const input={name:'team/project',files:{'api.js':'export const hello=1\n'}}
  const pin=repo=>({snapshotId:repo.snapshotId,revision:repo.revision})
  const repo=await call('owner',input,200,'folder')
  const guest=pin(await call('guest',input,200,'folder'))
  const outsider=pin(await call('outsider',input,200,'folder'))
  const other=pin(await call('guest',{...input,name:'other'},200,'folder'))
  const diff='--- a/api.js\n+++ b/api.js\n@@ -1 +1 @@\n-export const hello=1\n+export const hello=2\n'
  const notebook={type:'handoff',version:2,...identity(repo),steps:[{id:'api.js',line:1,caption:'Inspect the handler'}],
    context:{canvas:{marks:[],pins:[],layer:'[null,null]'}},files:{'sensitive.js':'MUST_NOT_LEAK'},snapshotId:repo.snapshotId}
  const issue={...pin(repo),op:'issue',recipient:actors.guest,approved:true,allowFork:false,requestId:randomUUID(),notebook}
  assert.equal((await call('guest',{op:'identity',user:actors.owner})).memberId,actors.guest)
  await call('invalid',{op:'identity'},401)
  await call('owner',{...issue,approved:false},403)
  await call('owner',{...issue,notebook:{...notebook,commit:'c'.repeat(40)}},422)
  await call('owner',{...issue,notebook:{...notebook,context:{patch:{id:'api.js',hash:'0'.repeat(64),diff}}}},422)
  const {grant}=await call('owner',issue)
  assert.deepEqual((await call('owner',issue)).grant,grant)
  assert.equal(rows.size,1)
  const {id}=grant
  const view={...guest,id,op:'open'}
  const received=await call('guest',view)
  assert.equal(received.notebook.steps[0].caption,'Inspect the handler')
  assert(!JSON.stringify(received).includes('MUST_NOT_LEAK'))
  assert(!JSON.stringify(received).includes(repo.snapshotId))
  assert(!JSON.stringify(received).includes('export const hello'))
  assert.equal((await call('guest',{...view,op:'check'})).active,true)
  assert.equal((await call('guest',{op:'list'})).items.length,0)
  assert.deepEqual((await call('owner',{op:'list'})).items,[grant])
  await call('guest',{...view,...pin(repo)},410)
  await call('guest',{...view,...other},403)
  await call('outsider',{...view,...outsider,user:actors.guest},403)
  await call('guest',{...view,op:'fork',approved:true},403)
  const revoke={id,op:'revoke',approved:true}
  await call('guest',revoke,403)
  await call('owner',{...revoke,approved:false},403)
  assert((await call('owner',revoke)).revoked)
  assert((await call('owner',revoke)).revoked)
  assert(![...rows.values()][0].manifest)
  await call('guest',view,403)
  await call('guest',{...view,op:'check'},403)
  await call('owner',issue,403)
  assert.equal((await call('owner',{op:'list'})).items.length,0)
  const withPatch={...notebook,context:{patch:{id:'api.js',diff,hash:sha256(diff)}}}
  const second=await call('owner',{...issue,requestId:randomUUID(),allowFork:true,notebook:withPatch})
  const fork={...guest,id:second.grant.id,op:'fork',approved:true}
  assert.equal((await call('guest',fork)).notebook.context.patch.hash,sha256(diff))
  const row=[...rows.values()].at(-1)
  row.manifest.S+=' '
  await call('guest',fork,403)
  row.expires.N='0'
  await call('guest',{...fork,op:'check'},403)
})
