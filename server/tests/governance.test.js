import test from 'node:test'
import assert from 'node:assert/strict'
import {SQSClient,ReceiveMessageCommand,DeleteMessageCommand} from '@aws-sdk/client-sqs'
import {randomUUID} from 'node:crypto'
import {fakeStore} from './hostedFixture.js'
import {folder} from '../import.js'
import {snapshotCache} from '../snapshots.js'

const owner=randomUUID(),viewer=randomUUID(),editor=randomUUID(),approver=randomUUID()
Object.assign(process.env,{
  TRACEBOARD_HOSTED:'1',TRACEBOARD_GOVERNANCE:'1',TRACEBOARD_HOST_REGION:'us-east-1',TRACEBOARD_BEDROCK:'0',
  TRACEBOARD_WORKSPACE_ROLES:JSON.stringify({[owner]:'owner',[editor]:'editor',[approver]:'approver'}),
  TRACEBOARD_WORKSPACE_ROLE:'viewer',TRACEBOARD_RUN_APPROVER:'1',AWS_EC2_METADATA_DISABLED:'true',
  POOL:'us-east-1_Fixture',CLIENT:'fixture',TABLE:'fixture',BUCKET:'fixture',WORKFLOW:'fixture',QUEUE:'fixture',
  EXPIRES:new Date(Date.now()+72*3600_000).toISOString()
})
const {authorizeOperation,governance,recordOperation,sharingAllowed}=await import('../governance.js')
const {sweep}=await import('../governanceStore.js')
const {history,save,restore,consume,publicationItem}=await import('../cloud.js')
const source='function syntheticOnly(){return 42}'
const repo=()=>folder({name:'example/private',files:{'main.js':source+'\n// '+randomUUID()}})
const policyDenied=error=>error.code==='WORKSPACE_POLICY'
const auditKey='audit#'+owner
function fake(t) {
  const store=fakeStore(t,owner)
  const {rows,messages}=store
  async function publish(user=owner,tree=repo()) {
    const result=await save(user,tree)
    const message=messages.find(m=>m.id===result.id)
    const row=publicationItem(message)
    rows.set(row.pk.S+'|'+row.sk.S,row)
    return {id:result.id,time:message.time,tree,row,message}
  }
  return {...store,publish}
}

test('exact actor roles, immutable permissions, no self-upgrade or model egress after disabling',async t=>{
  const f=fake(t)
  const info=await governance(owner,{op:'status'})
  assert.equal(info.role,'owner')
  assert.equal((await governance(viewer,{op:'status',role:'owner',user:owner})).role,'viewer')
  await assert.rejects(authorizeOperation(viewer,'/api/live',{op:'write'}),policyDenied)
  assert.equal((await authorizeOperation(viewer,'/api/live',{op:'read'})).role,'viewer')
  await assert.rejects(authorizeOperation(viewer,'/api/save',{}),policyDenied)
  await assert.rejects(authorizeOperation(editor,'/api/experiment/run',{approved:true}),policyDenied)
  await authorizeOperation(approver,'/api/experiment/run',{approved:true})
  await assert.rejects(governance(editor,{op:'policy',approved:true,policy:info.policy}),policyDenied)
  const edit={op:'policy',approved:true,policy:{...info.policy,hours:1,models:false,sharing:false,sync:false}}
  await assert.rejects(governance(owner,{...edit,approved:false}),e=>e.code==='CONSENT_REQUIRED')
  await assert.rejects(governance(owner,{...edit,policy:{...edit.policy,hours:-1}}))
  let invalidated
  const result=await governance(owner,edit,undefined,u=>invalidated=u)
  assert.equal(invalidated,owner);assert.equal(result.policy.version,1)
  await assert.rejects(governance(owner,edit),e=>e.code==='POLICY_CHANGED')
  for(const path of ['/api/ask','/api/sketch','/api/voice','/api/patch','/api/sync','/api/live']) {
    await assert.rejects(authorizeOperation(owner,path,{op:'check',consent:true}),policyDenied)
  }
  assert.equal(await sharingAllowed(owner),false)
  f.flags.auditFail=true
  await authorizeOperation(owner,'/api/walkthrough',{op:'revoke'})
  await authorizeOperation(owner,'/api/sync',{op:'unsubscribe'})
  await authorizeOperation(owner,'/api/login',{logout:true})
  await assert.rejects(authorizeOperation(owner,'/api/save',{}),e=>e.code==='UNAVAILABLE')
  const committed={revoked:true}
  await recordOperation(owner,'/api/walkthrough',{op:'revoke'},committed)
  assert.equal(committed.auditIncomplete,true)
})

test('governed runs require an explicit deployment opt-in, even for owner and approver roles',async t=>{
  fake(t)
  const previous=process.env.TRACEBOARD_RUN_APPROVER
  try {
    for(const setting of [undefined,'','0','false','invalid']) {
      if(setting===undefined)delete process.env.TRACEBOARD_RUN_APPROVER
      else process.env.TRACEBOARD_RUN_APPROVER=setting
      for(const user of [owner,approver]) {
        const status=await governance(user,{op:'status'})
        assert.equal(status.runEnabled,false)
        assert.equal(status.can.runs,false)
        await assert.rejects(authorizeOperation(user,'/api/experiment/run',{approved:true}),policyDenied)
      }
    }
  } finally {
    process.env.TRACEBOARD_RUN_APPROVER=previous
  }
})

test('Q07/T14: interrupt publication twice after write, then recover the same pinned snapshot and notebook',async t=>{
  const f=fake(t),tree=repo()
  const notebook={type:'handoff',version:2,name:tree.name,revision:tree.revision,digest:tree.digest,commit:tree.commit,
    steps:[{id:'main.js',line:1,caption:'Inspect the unchanged handler.'}]}
  const queued=await save(owner,tree,notebook)
  const message=f.messages[0]
  let stop,attempts=0,confirmed=0
  t.mock.method(SQSClient.prototype,'send',async cmd=>{
    if(cmd instanceof ReceiveMessageCommand)
      return {Messages:[{Body:JSON.stringify(message),ReceiptHandle:'fixture-'+attempts}]}
    assert(cmd instanceof DeleteMessageCommand)
    assert.equal(f.read(owner).length,1,'publication committed before acknowledgement')
    attempts++
    stop.abort()
    if(attempts<3)throw Error('worker interrupted before queue acknowledgement')
    confirmed++
    return {}
  })
  for(let pass=1;pass<=3;pass++) {
    stop=new AbortController()
    await consume(AbortSignal.any([stop.signal,AbortSignal.timeout(1500)]))
    assert.equal(attempts,pass)
    assert.equal(confirmed,pass===3?1:0)
    assert.deepEqual((await history(owner)).items.map(row=>row.id),[queued.id])
    const restored=await restore(owner,queued.id,undefined,message.time)
    assert.equal(restored.digest,tree.digest)
    assert.equal(restored.notebook.steps[0].caption,notebook.steps[0].caption)
    assert.equal((await save(owner,tree,notebook)).id,queued.id)
  }
  assert.equal(f.objects.size,1)
  assert.equal(f.messages.length,1)
})

test('audit pages use actor-bound cursors, fixed fields and category-only approvals',async t=>{
  const f=fake(t)
  const sensitive={source,secret:'test-secret',recipient:viewer,transcript:'never stored'}
  for(let i=0;i<23;i++)await recordOperation(owner,'/api/ask',sensitive,sensitive)
  const page=await governance(owner,{op:'audit'})
  assert.equal(page.items.length,20)
  assert.equal((await governance(owner,{op:'audit',cursor:page.cursor})).items.length,3)
  assert.equal((await governance(viewer,{op:'audit',cursor:page.cursor,user:owner})).items.length,0)
  await assert.rejects(governance(owner,{op:'audit',cursor:'foreign#x'}))
  const exp=await governance(owner,{op:'export-artifact',kind:'patch',approved:true,...sensitive})
  assert.equal(exp.receipt.action,'export-patch')
  await assert.rejects(governance(owner,{op:'export-artifact',kind:source,approved:true}))
  await assert.rejects(governance(owner,{op:'export-audit'}))
  const str=JSON.stringify(f.read(auditKey))
  for(const value of Object.values(sensitive))assert.ok(!str.includes(value))
})

test('private archive, approved deletion, outage retry, stale publication denial, restored-cache pruning',async t=>{
  const f=fake(t)
  const {id,time,tree,message}=await f.publish()
  const storageKey=owner+'/'+id+'.json.gz'
  const request={id,time,approved:true,confirmId:id}
  const archive=await governance(owner,{...request,op:'export-save'})
  assert.deepEqual(archive.archive.files,tree.files)
  assert.equal(archive.archive.snapshotId,undefined)
  await assert.rejects(governance(viewer,{...request,op:'export-save',user:owner}))
  await assert.rejects(governance(owner,{...request,op:'delete',confirmId:'no'}))
  await assert.rejects(governance(owner,{...request,op:'delete',approved:false}))
  await assert.rejects(governance(owner,{...request,op:'delete',time:new Date(0).toISOString()}))
  assert.equal(f.deletes.length,0)
  const cache=snapshotCache()
  const active=cache.remember(owner,await restore(owner,id,undefined,time))
  const other=cache.remember(owner,repo())
  f.flags.deleteFail=true
  const deleted=await governance(owner,{...request,op:'delete'},undefined,cache.clearSaved)
  assert.equal(deleted.status,'pending')
  assert.throws(()=>cache.get(owner,active))
  assert.ok(cache.get(owner,other))
  assert.ok(f.objects.has(storageKey))
  assert.deepEqual((await history(owner)).items,[])
  await assert.rejects(restore(owner,id),e=>e.code==='SAVE_NOT_READY')
  f.flags.deleteFail=false
  await sweep()
  assert.ok(!f.objects.has(storageKey))
  assert.ok(f.deletes.every(k=>k===storageKey))
  assert.equal((await governance(owner,{op:'saves'})).items[0].status,'completed')
  const stop=new AbortController()
  t.mock.method(SQSClient.prototype,'send',async cmd=>{
    if(cmd instanceof ReceiveMessageCommand)return {Messages:[{Body:JSON.stringify(message),ReceiptHandle:'fake'}]}
    assert(cmd instanceof DeleteMessageCommand);stop.abort();return {}
  })
  await consume(AbortSignal.any([stop.signal,AbortSignal.timeout(1500)]))
  assert.ok(stop.signal.aborted)
  assert.deepEqual((await history(owner)).items,[])
  assert.notEqual((await save(owner,tree)).id,id)
})

test('retention applies only to future saves, blocks expired handles before purge and requires cleanup registration',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const f=fake(t),old=await f.publish()
  const {policy}=await governance(owner,{op:'status'})
  await governance(owner,{op:'policy',approved:true,policy:{...policy,hours:1}})
  const recent=await f.publish(owner,old.tree)
  assert.notEqual(recent.id,old.id,'changed policy must not reuse the old save')
  const cache=snapshotCache({ttl:5*3600_000,now:()=>Date.now()})
  const pinned=cache.remember(owner,await restore(owner,recent.id))
  f.flags.indexFail=true
  await assert.rejects(save(owner,repo()))
  assert.equal(f.objects.size,2)
  f.flags.indexFail=false
  t.mock.timers.tick(3600_000+500)
  assert.throws(()=>cache.get(owner,pinned))
  await assert.rejects(restore(owner,recent.id))
  assert.equal((await history(owner)).items[0].id,old.id)
  await sweep()
  assert.deepEqual(f.deletes,[owner+'/'+recent.id+'.json.gz'])
  assert.equal(f.objects.size,1)
  assert.equal((await restore(owner,old.id)).revision,old.tree.revision)
})
