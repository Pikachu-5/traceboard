import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac,randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {setImmediate as tick} from 'node:timers/promises'
import {githubSync,claimDelivery} from '../githubSync.js'
import {folder} from '../import.js'
import {identity,trace} from '../../src/evidence.js'
import {ownershipLayer,runtimeLayer} from '../../src/insights.js'

const A='1'.repeat(40),B='2'.repeat(40),C='3'.repeat(40)
const route={actor:'alice',name:'acme/widget',repositoryId:321,installationId:42,branch:'main'}
const repo={name:route.name,ref:'main',commit:A,scope:'src',connector:'github',revision:'a'.repeat(12)}
const env={TRACEBOARD_PUBLIC_HOST:'example.cloudfront.net',TABLE:'test',TRACEBOARD_GITHUB_WEBHOOK_SECRET:'synthetic-secret-'.repeat(3),
  TRACEBOARD_GITHUB_WEBHOOK_ROUTES:JSON.stringify([route])}
const epoch=1_800_000_000_000
const push={after:B,ref:'refs/heads/main',installation:{id:42},
  repository:{full_name:route.name,id:321,private:false,pushed_at:epoch/1000,url:'https://example.invalid/not-trusted'}}
const approve={op:'subscribe',approved:true,branch:'main',snapshotId:'session'}
const signature=raw=>'sha256='+createHmac('sha256',env.TRACEBOARD_GITHUB_WEBHOOK_SECRET).update(raw).digest('hex')

function setup(overrides={}) {
  const runs=[],claims=[],opened=[]
  let current=A, time=epoch
  const sync=githubSync({hosted:true,env,now:()=>time,record:async()=>{},checkAccess:async()=>{},
    receipt:async(keys,at,table)=>{claims.push({keys,at,table});return true},
    head:async()=>current,
    importCommit:async(url,side,scope)=>{
      runs.push([url,side,scope])
      return {...repo,commit:url.split('/').at(-1)}
    },...overrides})
  const act=(body,user='alice',source=repo)=>sync.action(user,body,()=>source,s=>{opened.push(s);return {...s,snapshotId:'next'}})
  async function idle() {
    for(let i=0;i<30;i++) {
      const {watch}=await act({op:'status'})
      if(watch?.phase!=='checking')return watch
      await tick()
    }
    assert.fail('check did not settle')
  }
  async function hook(event=push,headers={},bytes) {
    const raw=bytes??Buffer.from(JSON.stringify(event))
    const req=Readable.from([raw.subarray(0,3),raw.subarray(3)])
    req.url='/hooks/github'
    req.method='POST'
    req.headers={host:env.TRACEBOARD_PUBLIC_HOST,'content-type':'application/json','x-github-event':'push',
      'x-hub-signature-256':signature(raw),'x-github-delivery':randomUUID(),...headers}
    let status
    const res={writeHead(code){status=code;return this},end(...args){assert.equal(args.length,0);this.writableEnded=true}}
    await sync.webhook(req,res)
    return status
  }
  return {hook,act,idle,sync,runs,claims,opened,advance:ms=>time+=ms,setHead:sha=>current=sha}
}

test('webhook is fail-closed without hosting, secret, explicit permission, actor or pinned branch match',async()=>{
  for(const overrides of [{hosted:false},{env:{...env,TRACEBOARD_GITHUB_WEBHOOK_SECRET:'short'}},
    {env:{...env,TRACEBOARD_GITHUB_WEBHOOK_ROUTES:'invalid'}}]) {
    const {hook,act}=setup(overrides)
    assert.equal(await hook(),404)
    await assert.rejects(act(approve),e=>e.code==='SOURCE_ACCESS')
  }
  const {hook,act,idle,claims,sync}=setup()
  assert.equal(await hook(),202)
  assert.equal(claims.length,0)
  await assert.rejects(act({...approve,approved:false}),e=>e.code==='CONSENT_REQUIRED')
  await assert.rejects(act(approve,'bob'),e=>e.code==='SOURCE_ACCESS')
  await assert.rejects(act(approve,'alice',{...repo,ref:'release'}),e=>e.code==='SOURCE_ACCESS')
  await assert.rejects(act(approve,'alice',{...repo,connector:'github-app'}),e=>e.code==='SOURCE_ACCESS')
  assert.deepEqual((await act({op:'status',snapshotId:'session'})).eligible,['main'])
  await act(approve)
  assert.equal((await idle()).head,A)
  assert.equal((await act({op:'status'},'bob')).watch,null)
  await assert.rejects(act({op:'open',commit:A},'bob'),e=>e.code==='WATCH_EXPIRED')
  sync.clear('alice')
  assert.equal(await idle(),null)
})

test('verify exact bytes, host, installation, signed freshness, public repository id and ref; deduplicate both body and delivery',async()=>{
  const {hook,act,idle,claims,runs,opened,setHead}=setup()
  await act(approve);await idle()
  assert.equal(await hook(push,{host:'another.cloudfront.net'}),404)
  assert.equal(await hook(push,{'x-hub-signature-256':signature(Buffer.from(JSON.stringify(push)))},Buffer.from(JSON.stringify(push)+' ')),403)
  assert.equal(await hook(push,{'x-github-delivery':'not-a-uuid'}),403)
  assert.equal(await hook(push,{'content-length':'1000000'}),413)
  assert.equal(await hook(push,{},Buffer.from('{')),400)
  for(const wrong of [{ref:'refs/tags/main'},{installation:{id:9}},{installation:undefined},
    {repository:{...push.repository,pushed_at:epoch/1000-301}},{repository:{...push.repository,pushed_at:epoch/1000+61}},
    {repository:{...push.repository,private:true}},{repository:{...push.repository,id:322}},{repository:{...push.repository,full_name:'acme/other'}}])
    assert.equal(await hook({...push,...wrong}),202)
  assert.equal(claims.length,0)
  setHead(C) // delayed push B cannot roll the board back from the real head C
  const id={'x-github-delivery':randomUUID()}
  assert.equal(await hook(push,id),202)
  assert.equal((await idle()).candidate,C)
  assert.equal(await hook({...push,after:C},id),202)
  assert.equal(await hook(push),202)
  assert.equal(claims.length,1)
  assert.deepEqual(runs,[[route.name+'/commit/'+C,'head','src']])
  assert.equal(opened.length,0)
  assert.equal(repo.commit,A)
  await assert.rejects(act({op:'open',commit:B}),e=>e.code==='STALE_REVISION')
  const next=await act({op:'open',commit:C,url:'https://example.invalid/ignored'})
  assert.equal(opened.length,1)
  assert.equal(next.commit,C)
  assert.equal(next.sourceURL,'https://github.com/acme/widget/tree/main')
  setHead(A)
  await assert.rejects(act({op:'open',commit:C}),e=>e.code==='STALE_REVISION')
  await act({op:'unsubscribe'})
  assert.equal(await idle(),null)
  assert.equal(await hook({...push,after:A}),202)
  assert.equal(claims.length,1)
})

test('T13: review two pinned snapshots, then deliver an older signed push without rolling back evidence',async t=>{
  const external=t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline only')})
  const imports=[],file='src/price.js'
  const s=setup({importCommit:async url=>{
    const commit=url.split('/').at(-1)
    imports.push(commit)
    const files={CODEOWNERS:'/src/** '+(commit===B?'@first':'@second'),
      [file]:'export const price='+(commit===B?1:2)}
    return {...folder({name:route.name,files}),commit,scope:'',connector:'github'}
  }})
  await s.act(approve,'alice',{...repo,scope:''})
  await s.idle()
  const review=async commit=>{
    s.setHead(commit)
    assert.equal(await s.hook({...push,after:commit}),202)
    assert.equal((await s.idle()).candidate,commit)
    return s.act({op:'open',commit})
  }
  const old=await review(B),current=await review(C)
  const event={type:'trace',version:1,mode:'simulated',origin:'external',runId:'demo',scenario:'estimate',
    ...identity(current),patchHash:'base',harnessHash:'h',imageDigest:'i',fixtureDigest:'f',adapter:'js',limits:'1s',seed:'1',
    events:[{eventId:'1',worker:'x',kind:'read',request:'q',symbol:'price',id:file,line:1,summary:'',sequence:1,offsetMs:5}]}
  assert.throws(()=>trace(old,event))
  const heat=runtimeLayer(trace(current,event))
  assert.equal(heat.unit,'mapped events')
  assert.equal(heat.points.get(file).value,1)
  assert.equal(ownershipLayer(old).points.get(file).description,'@first')
  assert.equal(ownershipLayer(current).points.get(file).description,'@second')
  // A distinct, valid earlier signal gets past deduplication. Resolve the
  // current authorized branch rather than trusting its "after" field.
  s.advance(61_000)
  const delayed={...push,repository:{...push.repository,pushed_at:epoch/1000-1}}
  assert.equal(await s.hook(delayed),202)
  assert.equal((await s.idle()).head,C)
  assert.equal(await s.hook(delayed),202)
  assert.equal(s.claims.length,3)
  assert.equal((await s.idle()).candidate,C)
  await assert.rejects(s.act({op:'open',commit:B}),e=>e.code==='STALE_REVISION')
  assert.deepEqual(s.opened.map(item=>item.commit),[B,C])
  assert.deepEqual(imports,[B,C])
  assert.notEqual(old.files[file],current.files[file])
  assert.equal(external.mock.callCount(),0)
})

test('changes during import rerun against the newest branch and never publish a stale candidate',async()=>{
  const heads=[A,B,C,C,C]
  const {act,hook,idle,runs,advance,sync}=setup({head:async()=>heads.shift()})
  await act(approve);await idle()
  await hook()
  const watch=await idle()
  assert.equal(watch.head,C)
  assert.equal(watch.candidate,C)
  assert.equal(runs.length,2)
  advance(30*60_000)
  sync.prune()
  assert.equal(await idle(),null)
})

test('revocation and logout prevent in-flight staging; failed receipt causes no source read',async()=>{
  let allow=true
  const a=setup({checkAccess:async()=>{if(!allow)throw Error('denied')}})
  await a.act(approve);await a.idle()
  allow=false
  await a.hook()
  assert.equal((await a.idle()).phase,'failed')
  assert.equal(a.runs.length,0)
  const b=setup({receipt:async()=>{throw Error('database offline')}})
  await b.act(approve);await b.idle()
  b.setHead(B)
  assert.equal(await b.hook(),503)
  assert.equal(b.runs.length,0)
  const stalled=Promise.withResolvers()
  const c=setup({importCommit:()=>stalled.promise})
  await c.act(approve);await c.idle()
  c.setHead(B)
  assert.equal(await c.hook(),202)
  await tick()
  c.sync.clear('alice')
  stalled.resolve({...repo,commit:B})
  await tick()
  assert.equal(await c.idle(),null)
  await assert.rejects(c.act({op:'open',commit:B}),e=>e.code==='WATCH_EXPIRED')
})

test('open never crosses a policy change during ref verification',async()=>{
  let revoked=false,revokeOnHead=false
  const s=setup({checkAccess:async()=>{if(revoked)throw Error('policy denied')},head:async()=>{if(revokeOnHead)revoked=true;return B}})
  await s.act(approve)
  assert.equal((await s.idle()).candidate,B)
  revokeOnHead=true
  await assert.rejects(s.act({op:'open',commit:B}),/policy denied/)
  assert.equal(s.opened.length,0)
})

test('real head resolver checks exact public identity before lookup, even when a route name has been reused',async t=>{
  const urls=[]
  let id=321
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    urls.push(url)
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    if (url==='https://api.github.com/repos/acme/widget') return Response.json({full_name:route.name,id,private:false,default_branch:'main'})
    if (url==='https://api.github.com/repos/acme/widget/branches/main') return Response.json({name:'main',commit:{sha:A}})
    throw Error('Unexpected request')
  })
  const s=setup({head:undefined})
  await s.act(approve,'alice',{...repo,ref:'HEAD'})
  assert.equal((await s.idle()).phase,'current')
  assert.equal(urls.length,2)
  id=999
  await s.hook()
  assert.equal((await s.idle()).phase,'failed')
  assert.equal(urls.length,3)
  assert.equal(s.runs.length,0)
})

test('receipt storage claims both hashed ids in one conditional transaction and distinguishes replay from outage',async()=>{
  const rows=new Set()
  const send=async command=>{
    const {TransactItems,ExpressionAttributeValues}=command.input
    if(!TransactItems)return {Count:Number(rows.has(ExpressionAttributeValues[':key'].S))}
    assert.equal(TransactItems.length,2)
    for(const {Put} of TransactItems) {
      assert.equal(Put.TableName,'fake')
      assert.equal(Put.ConditionExpression,'attribute_not_exists(pk)')
      assert.equal(Number(Put.Item.expires.N),epoch/1000+600)
      assert.deepEqual(Object.keys(Put.Item).sort(),['expires','pk','sk'])
      if(rows.has(Put.Item.pk.S))throw Error('conditional conflict')
    }
    for(const {Put} of TransactItems)rows.add(Put.Item.pk.S)
  }
  const claim=keys=>claimDelivery(keys,epoch,'fake',undefined,send)
  assert.equal(await claim([A,B]),true)
  assert.equal(await claim([C,B]),false)
  assert.equal(await claim([A,C]),false)
  assert.equal(rows.size,2)
  await assert.rejects(claimDelivery([B,C],epoch,'fake',undefined,async()=>{throw Error('offline')}),/offline/)
})
