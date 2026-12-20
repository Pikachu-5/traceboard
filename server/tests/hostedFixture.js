// In-memory transports shared by the governance and full hosted acceptance tests.
// No AWS endpoints, browser accounts or user data. Only the HTTP server and
// WebSocket clients use a network socket, both bound to loopback.
import assert from 'node:assert/strict'
import {DynamoDBClient,QueryCommand,PutItemCommand,DeleteItemCommand} from '@aws-sdk/client-dynamodb'
import {S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand} from '@aws-sdk/client-s3'
import {SQSClient,ReceiveMessageCommand,DeleteMessageCommand} from '@aws-sdk/client-sqs'
import {SFNClient,StartExecutionCommand} from '@aws-sdk/client-sfn'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {request} from 'node:http'
import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {BedrockRuntimeClient} from '@aws-sdk/client-bedrock-runtime'

const key=row=>row.pk.S+'|'+row.sk.S
export function fakeStore(t,owner,onPublish) {
  const auditKey='audit#'+owner
  const rows=new Map(),objects=new Map(),messages=[],deletes=[]
  const flags={auditFail:false,deleteFail:false,indexFail:false}
  const read=pk=>[...rows.values()].filter(r=>r.pk.S===pk)
  const condition=()=>Object.assign(new Error('precondition failed'),{name:'ConditionalCheckFailedException'})
  t.mock.method(DynamoDBClient.prototype,'send',async cmd=>{
    const q=cmd.input,e=q.ExpressionAttributeValues
    assert.equal(q.TableName,'fixture')
    if(cmd instanceof QueryCommand) {
      assert.ok(q.Limit>0&&q.Limit<=32,'bounded queries')
      assert.equal(q.ConsistentRead,true)
      const pk=(e[':p']||e[':u']).S
      const direction=q.ScanIndexForward===false?-1:1
      let xs=read(pk).sort((a,b)=>direction*(a.sk.S>b.sk.S?1:-1))
      if(q.ExclusiveStartKey) {
        assert.equal(q.ExclusiveStartKey.pk.S,pk)
        xs=xs.filter(row=>direction===1?row.sk.S>q.ExclusiveStartKey.sk.S:row.sk.S<q.ExclusiveStartKey.sk.S)
      }
      const exact=(e[':s']||e[':sort'])?.S
      if(exact)xs=xs.filter(row=>row.sk.S===exact)
      if(e[':cut'])xs=xs.filter(row=>row.sk.S<=e[':cut'].S)
      const slice=xs.slice(0,q.Limit)
      const last=slice.at(-1)
      return {Items:e[':id']?slice.filter(row=>row.id.S===e[':id'].S):slice,
        ...(xs.length>q.Limit?{LastEvaluatedKey:{pk:last.pk,sk:last.sk}}:{})}
    }
    if(cmd instanceof DeleteItemCommand) {
      assert.equal(q.Key.pk.S,'governance-due')
      const prev=rows.get(key(q.Key))
      if(prev?.owner.S!==e[':owner'].S||prev?.sourceKey.S!==e[':sort'].S)throw condition()
      rows.delete(key(q.Key));return {}
    }
    assert(cmd instanceof PutItemCommand)
    const row=q.Item,prior=rows.get(key(row))
    if(row.pk.S===auditKey&&flags.auditFail)throw Error('audit unavailable')
    if(row.pk.S==='governance-due'&&flags.indexFail)throw Error('cleanup unavailable')
    if(q.ConditionExpression==='attribute_not_exists(pk)'&&prior)throw condition()
    if(q.ConditionExpression==='attribute_exists(pk)'&&!prior)throw condition()
    if(row.live && (!prior || prior.revoked || !prior.allowLive?.BOOL ||
      Number(prior.expires.N)<=Number(e[':now'].N) || prior.liveVersion?.N!==e[':base']?.N ||
      ['source','digest','recipient'].some(k=>prior[k].S!==e[':'+k].S)))throw condition()
    if(e?.[':v']&&prior?.version?.N!==e[':v'].N)throw condition()
    if(e?.[':id']&&(prior?.id.S!==e[':id'].S||prior?.removal))throw condition()
    if(e?.[':pending']&&prior?.removal?.S!=='pending')throw condition()
    rows.set(key(row),row);return {}
  })
  t.mock.method(S3Client.prototype,'send',async cmd=>{
    const {Bucket,Key,Body}=cmd.input
    assert.equal(Bucket,'fixture')
    if(cmd instanceof PutObjectCommand){objects.set(Key,Body);return {}}
    if(cmd instanceof DeleteObjectCommand){
      deletes.push(Key)
      if(flags.deleteFail)throw Error('storage outage')
      objects.delete(Key);return {}
    }
    assert(cmd instanceof GetObjectCommand)
    const data=objects.get(Key)
    assert(data,'must not read a deleted or foreign object')
    return {ContentLength:data.length,Body:{transformToByteArray:async()=>data}}
  })
  t.mock.method(SFNClient.prototype,'send',async cmd=>{
    assert(cmd instanceof StartExecutionCommand)
    const message=JSON.parse(cmd.input.input)
    messages.push(message)
    onPublish?.(message)
    return {}
  })
  return {rows,objects,messages,deletes,read,flags}
}

export async function hostedFixture(t,{bedrockConfigured=false}={}) {
  const host='test.cloudfront.net'
  const actors={owner:randomUUID(),editor:randomUUID(),viewer:randomUUID(),secondOwner:randomUUID()}
  Object.assign(process.env,{
    TRACEBOARD_HOSTED:'1',TRACEBOARD_GOVERNANCE:'1',TRACEBOARD_HOST_REGION:'us-east-1',
    TRACEBOARD_PUBLIC_HOST:host,TRACEBOARD_BEDROCK:bedrockConfigured?'1':'0',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',
    TRACEBOARD_GITHUB_APP_REPOS:'[]',TRACEBOARD_GITHUB_WEBHOOK_ROUTES:'[]',
    TRACEBOARD_WORKSPACE_ROLES:JSON.stringify({[actors.owner]:'owner',[actors.editor]:'editor',[actors.secondOwner]:'owner'}),
    TRACEBOARD_WORKSPACE_ROLE:'viewer',TRACEBOARD_RUN_APPROVER:'0',AWS_EC2_METADATA_DISABLED:'true',
    POOL:'us-east-1_Fixture',CLIENT:'fixture',TABLE:'fixture',BUCKET:'fixture',WORKFLOW:'fixture',QUEUE:'fixture',
    EXPIRES:new Date(Date.now()+72*3600_000).toISOString()
  })
  const disabled=()=>{throw Error('No external service in hosted fixture')}
  const model=t.mock.method(BedrockRuntimeClient.prototype,'send',disabled)
  const provider=t.mock.method(globalThis,'fetch',disabled)
  const invalid=new Set()
  t.mock.method(CognitoJwtVerifier,'create',()=>({verify:async token=>{
    if(!Object.hasOwn(actors,token)||invalid.has(token))throw Error('Invalid session')
    return {sub:actors[token]}
  }}))
  // Exercise the production publication consumer, not a second implementation.
  let wake
  const queue=[]
  const store=fakeStore(t,actors.owner,message=>{
    queue.push({Body:JSON.stringify(message),ReceiptHandle:message.id})
    wake?.()
  })
  t.mock.method(SQSClient.prototype,'send',async (cmd,{abortSignal})=>{
    if(cmd instanceof DeleteMessageCommand)return {}
    assert(cmd instanceof ReceiveMessageCommand)
    if(!queue.length&&!abortSignal.aborted)await new Promise(resolve=>{
      wake=resolve
      abortSignal.addEventListener('abort',resolve,{once:true})
    }).finally(()=>{
      abortSignal.removeEventListener('abort',wake)
      wake=undefined
    })
    return {Messages:queue.splice(0,5)}
  })
  const {createTraceboardServer}=await import('../index.js')
  const {snapshotCache}=await import('../snapshots.js')
  const cache=snapshotCache(),server=createTraceboardServer({cache})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve))
    assert.equal(model.mock.callCount(),0,'no model calls')
    assert.equal(provider.mock.callCount(),0,'no provider requests')
  })
  const port=server.address().port
  const headers=who=>({Host:host,Origin:'https://'+host,Cookie:'__Host-trace='+who,'Content-Type':'application/json'})
  async function post(who,path,data={},status=200) {
    const res=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,method:'POST',path:'/api/'+path,headers:headers(who)},resolve)
      req.once('error',reject)
      req.end(JSON.stringify(data))
    })
    let body=''
    for await(const chunk of res)body+=chunk
    assert.equal(res.headers['cache-control'],'no-store')
    assert.equal(res.statusCode,status,who+' '+path+' '+(data.op||'')+': '+body.slice(0,200))
    return JSON.parse(body)
  }
  return {actors,invalid,cache,headers,port,post,...store}
}
