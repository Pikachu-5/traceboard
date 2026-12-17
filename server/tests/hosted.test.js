import test from 'node:test'
import assert from 'node:assert/strict'
import {S3Client,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3'
import {DynamoDBClient,PutItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb'
import {SQSClient,ReceiveMessageCommand,DeleteMessageCommand} from '@aws-sdk/client-sqs'
import {SFNClient,StartExecutionCommand} from '@aws-sdk/client-sfn'
import {folder} from '../import.js'
import {encodeSnapshot,decodeSnapshot,validateNotebook} from '../published.js'

Object.assign(process.env,{
  TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:'0',AWS_EC2_METADATA_DISABLED:'true',
  TRACEBOARD_HOST_REGION:'us-east-1',TRACEBOARD_PUBLIC_HOST:'fixture.cloudfront.net',
  POOL:'us-east-1_Example',CLIENT:'fixture',TABLE:'fixture',BUCKET:'fixture',WORKFLOW:'fixture',QUEUE:'fixture',
  EXPIRES:new Date(Date.now()+86_400_000).toISOString()
})
const {save,restore,history,consume,publicationItem,actor,login}=await import('../cloud.js')
const repo={...folder({name:'example/repo',files:{'main.js':'function observed(){}\n','.private.js':'hidden'}}),
  commit:'d'.repeat(40),ref:'feature',side:'head',snapshotId:'ephemeral-handle'}
const {name,revision,digest,commit}=repo
const notebook={version:2,type:'handoff',name,revision,digest,commit,
  steps:[{id:'main.js',line:1,caption:'Inspect this declaration.'}],brief:{author:'Reviewer',title:'Keep this behavior',why:'Observed by client',confirmed:true}}

test('hosted notebook is opt-in, strictly bound to its content, and never restores live handles',() => {
  const item=encodeSnapshot(repo,notebook)
  const meta={revision,commit,digest:item.digest,hasNotebook:true}
  const restored=decodeSnapshot(item.bytes,meta)
  assert.equal(restored.commit,repo.commit)
  assert.equal(restored.digest,repo.digest)
  assert.equal(restored.ref,'feature')
  assert.equal(restored.skipped,1)
  assert.equal(restored.snapshotId,undefined)
  assert.equal(restored.notebook.steps[0].hash,repo.nodes[0].hash)
  assert.equal(restored.notebook.brief.title,notebook.brief.title)
  const without=encodeSnapshot({...repo,notebook})
  assert(!decodeSnapshot(without.bytes,{...meta,digest:without.digest,hasNotebook:false}).notebook)
  assert.throws(() => decodeSnapshot(item.bytes,{...meta,digest:'0'.repeat(64)}),e => e.code === 'SNAPSHOT_INTEGRITY')
  assert.throws(() => decodeSnapshot(item.bytes,{...meta,commit:'f'.repeat(40)}),e => e.code === 'SNAPSHOT_INTEGRITY')
  for (const extra of [
    {commit:null},{digest:'f'.repeat(64)},{version:1},{snapshotId:'handle'},{files:repo.files},
    {context:{patch:{diff:'sensitive'}}},{context:{investigation:{}}},{steps:[{id:'missing.js',line:1,caption:'invalid'}]},
    {brief:{title:'x'.repeat(512*1024)}}
  ]) assert.throws(() => validateNotebook(repo,{...notebook,...extra}))
})

test('mock S3 → Step Functions → queue → DynamoDB → restore is private, bounded and source-free in transit metadata',async t => {
  const user='alice', stop=new AbortController()
  let object,metadata,row,deleted=false,pages=0
  const storage=t.mock.method(S3Client.prototype,'send',async cmd => {
    assert.equal(cmd.input.Bucket,'fixture')
    if (cmd instanceof PutObjectCommand) {
      assert.equal(cmd.input.ServerSideEncryption,'AES256')
      object=cmd.input
      return {}
    }
    assert(cmd instanceof GetObjectCommand)
    assert.equal(cmd.input.Key,object.Key)
    return {ContentLength:object.Body.length,Body:{transformToByteArray:async () => object.Body}}
  })
  t.mock.method(SFNClient.prototype,'send',async cmd => {
    assert(cmd instanceof StartExecutionCommand)
    metadata=JSON.parse(cmd.input.input)
    assert.equal(cmd.input.name,metadata.id)
    assert.equal(metadata.hasNotebook,true)
    assert.equal(metadata.commit,commit)
    assert.equal(metadata.user,user)
    assert(!cmd.input.input.includes('observed'))
    assert(!cmd.input.input.includes('ephemeral-handle'))
    assert(!cmd.input.input.includes('Reviewer'))
    return {}
  })
  t.mock.method(SQSClient.prototype,'send',async cmd => {
    if (cmd instanceof ReceiveMessageCommand) {
      assert(!row,'Queue must publish exactly one metadata record')
      return {Messages:[{Body:JSON.stringify(metadata),ReceiptHandle:'receipt'}]}
    }
    assert(cmd instanceof DeleteMessageCommand)
    assert(row)
    assert.equal(cmd.input.ReceiptHandle,'receipt')
    deleted=true; stop.abort()
    return {}
  })
  t.mock.method(DynamoDBClient.prototype,'send',async cmd => {
    if (cmd instanceof PutItemCommand) { row=cmd.input.Item; return {} }
    assert(cmd instanceof QueryCommand)
    if (cmd.input.ExpressionAttributeValues[':u'].S !== user) return {Items:[]}
    if (!cmd.input.FilterExpression) return {Items:[row]}
    if (++pages === 1) return {Items:[],LastEvaluatedKey:{pk:{S:user}}}
    assert.deepEqual(cmd.input.ExclusiveStartKey,{pk:{S:user}})
    return {Items:[row]}
  })
  const {id,status}=await save(user,repo,notebook)
  assert.equal(status,'queued')
  assert.equal((await save(user,repo,notebook)).id,id)
  assert.equal(storage.mock.callCount(),1)
  assert.equal(object.Key,user+'/'+id+'.json.gz')
  await consume(AbortSignal.any([stop.signal,AbortSignal.timeout(3000)]))
  assert(deleted)
  assert.deepEqual(publicationItem(metadata),row)
  assert.throws(() => publicationItem({...metadata,id:'invalid'}))
  assert.deepEqual((await history(user)).items,[{id,revision,time:metadata.time,commit,hasNotebook:true}])
  await assert.rejects(restore('other',id),e => e.code === 'SAVE_NOT_READY')
  assert.equal(storage.mock.callCount(),1)
  const loaded=await restore(user,id)
  assert.equal(pages,2)
  assert.equal(storage.mock.callCount(),2)
  assert.equal(loaded.notebook.steps[0].caption,notebook.steps[0].caption)
  assert.deepEqual(loaded.files,repo.files)
  assert.equal(await actor({headers:{}}),null)
  const headers={}
  await login({logout:true},{setHeader:(name,value) => { headers[name]=value }})
  assert.match(headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=0/)
})
