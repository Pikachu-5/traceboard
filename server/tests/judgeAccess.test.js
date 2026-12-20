import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {QueryCommand,PutItemCommand} from '@aws-sdk/client-dynamodb'
import {createJudgeAccess} from '../judgeAccess.js'
import {request} from 'node:http'
import {once} from 'node:events'
import {BedrockRuntimeClient,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'
import {SQSClient} from '@aws-sdk/client-sqs'
import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {WebSocket} from 'ws'
const S=x=>({S:x}),N=x=>({N:String(x)})
const codeIs=code=>e=>e.code===code
const requestCookie=cookie=>({headers:{cookie}})
function store({seats=2,calls=2,perSeat=1,now=Date.now}={}) {
  const codes=Array.from({length:5},()=>randomBytes(32).toString('base64url'))
  const code=codes[0],legacy=randomBytes(32).toString('base64url')
  const end=new Date(now()+2*86_400_000).toISOString()
  const state={fail:false,row:{
    pk:S('judge-access#v1'),sk:S('pass'),version:N(0),expires:N(Math.floor(Date.parse(end)/1000)),
    codeHash:S(createHash('sha256').update(legacy).digest('hex')),
    invites:{L:codes.map(c=>({M:{hash:S(createHash('sha256').update(c).digest('hex')),opens:N(0),expires:N(Math.floor(Date.parse(end)/1000))}}))},used:N(0),seats:{L:[]},
    usageDay:S(new Date(now()+19_800_000).toISOString().slice(0,10)),
    seatLimit:N(seats),callLimit:N(calls),perSeatLimit:N(perSeat)
  }}
  const send=async cmd=>{
    assert.equal(cmd.input.TableName,'fixture')
    if(state.fail)throw Error('unavailable')
    if(cmd instanceof QueryCommand){
      assert.equal(cmd.input.KeyConditionExpression,'pk = :p AND sk = :s')
      assert.equal(cmd.input.Limit,1);assert(cmd.input.ConsistentRead)
      return {Items:state.row?[structuredClone(state.row)]:[]}
    }
    assert(cmd instanceof PutItemCommand)
    const e=cmd.input.ExpressionAttributeValues,r=state.row
    assert.match(cmd.input.ConditionExpression,/#v = :v/)
    assert.match(cmd.input.ConditionExpression,/#day = :day/)
    if(!r||r.disabled||r.version.N!==e[':v'].N||r.codeHash.S!==e[':hash'].S||r.usageDay.S!==e[':day'].S||
      r.expires.N!==e[':ttl'].N||Number(r.expires.N)<=Number(e[':now'].N)||
      r.seatLimit.N!==e[':sl'].N||r.callLimit.N!==e[':cl'].N||r.perSeatLimit.N!==e[':ps'].N)
      throw Object.assign(Error('conflict'),{name:'ConditionalCheckFailedException'})
    state.row=structuredClone(cmd.input.Item)
    state.afterWrite?.()
    return {}
  }
  const client=()=>createJudgeAccess({table:'fixture',region:'us-east-1',expires:end,send,now,enabled:true})
  return {code,state,client,codes,legacy}
}
async function claim(f,access=f.client(),cookie) {
  let header
  const user=await access.redeem(requestCookie(cookie),{setHeader:(_,v)=>header=v},f.code)
  assert.match(header,/; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=[1-9]/)
  assert(!header.includes(f.code))
  return {cookie:header.split(';')[0],created:user.created,id:user.id}
}
test('single-use claims race atomically, previews do not consume, owner controls apply',async()=>{
  const f=store(),a=f.client(),b=f.client()
  await assert.rejects(claim({...f,code:f.legacy}),codeIs('JUDGE_INVITE'))
  await a.opened(f.code)
  assert.equal(f.state.row.invites.L[0].M.opens.N,'1')
  assert.equal(f.state.row.seats.L.length,0)
  const race=await Promise.allSettled([claim(f,a),claim(f,b)])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(race.find(r=>r.status==='rejected').reason.code,'JUDGE_INVITE')
  assert.equal(f.state.row.seats.L.length,1)
  assert(!f.state.row.invites.L[0].M.hash)
  const session=race.find(r=>r.status==='fulfilled').value
  assert.equal(f.state.row.invites.L[0].M.seat.S,session.id)
  await assert.rejects(claim(f),codeIs('JUDGE_INVITE'))
  await assert.rejects(claim({...f,code:f.codes[1]},f.client(),session.cookie),codeIs('JUDGE_ACTIVE'))
  const g=await a.identify(requestCookie(session.cookie))
  f.state.row.seats.L[0].M.revoked={BOOL:true}
  await assert.rejects(a.reserve(g),codeIs('JUDGE_INVITE'))
  for(const opt of ['paused','revoked','expired','missing']){
    const bad=store(),r=bad.state.row
    if(opt==='paused')r.paused={BOOL:true}
    if(opt==='revoked')r.invites.L[0].M.revoked={BOOL:true}
    if(opt==='expired')r.invites.L[0].M.expires=N(1)
    if(opt==='missing')delete r.invites
    await assert.rejects(claim(bad),codeIs('JUDGE_INVITE'))
  }
})
test('seats, single-use re-entry, fail-closed access and logout survive process changes',async()=>{
  const f=store(),a=f.client(),b=f.client()
  await assert.rejects(a.redeem(requestCookie(),{},randomBytes(32).toString('base64url')),codeIs('JUDGE_INVITE'))
  const [one,two]=await Promise.all([claim(f,a),claim({...f,code:f.codes[1]},b)])
  assert.notEqual(one.id,two.id)
  await assert.rejects(claim(f,b,one.cookie),codeIs('JUDGE_INVITE'))
  assert.equal(f.state.row.version.N,'2')
  await assert.rejects(claim({...f,code:f.codes[2]}),codeIs('JUDGE_SEATS'))
  const g=await f.client().identify(requestCookie(one.cookie))
  assert.equal(g.id,one.id)
  assert(!JSON.stringify(f.state.row).includes(one.cookie.split('=')[1]))
  f.state.fail=true
  await assert.rejects(f.client().identify(requestCookie(one.cookie)),codeIs('JUDGE_BUSY'))
  await assert.rejects(f.client().reserve(g),codeIs('JUDGE_BUSY'))
  f.state.fail=false
  await a.logout({setHeader:(_,v)=>assert.match(v,/Max-Age=0/)},g)
  assert.equal(await f.client().identify(requestCookie(one.cookie)),null)
  await assert.rejects(b.reserve(g),codeIs('JUDGE_INVITE'))
  assert.equal((await f.client().identify(requestCookie(two.cookie))).id,two.id)
  f.state.row.disabled={BOOL:true}
  assert.equal(await f.client().identify(requestCookie(two.cookie)),null)
  f.state.row=null
  await assert.rejects(claim(f),codeIs('JUDGE_INVITE'))
})
test('cross-process reservations cap daily usage and per-seat lifetime; IST midnight rolls once',async()=>{
  let t=Date.parse('2026-12-20T18:29:55Z')
  const f=store({seats:3,calls:2,perSeat:2,now:()=>t})
  const one=await claim(f),two=await claim({...f,code:f.codes[1]}),three=await claim({...f,code:f.codes[2]})
  const identity=async s=>f.client().identify(requestCookie(s.cookie))
  const [a,b,c]=await Promise.all([one,two,three].map(identity))
  const reserve=g=>f.client().reserve(g)
  await Promise.all([reserve(a),reserve(b)])
  await assert.rejects(reserve(c),codeIs('JUDGE_BUDGET'))
  t=Date.parse('2026-12-20T18:30:01Z')
  await reserve(a)
  await assert.rejects(reserve(a),codeIs('JUDGE_SESSION_LIMIT'))
  const race=await Promise.allSettled([reserve(b),reserve(c)])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(race.find(r=>r.status==='rejected').reason.code,'JUDGE_BUDGET')
  assert.equal(f.state.row.usageDay.S,'2026-12-21')
  assert.equal(f.state.row.used.N,'2')
  assert.equal(f.state.row.seats.L.reduce((sum,x)=>sum+Number(x.M.used.N),0),4)
  // A reservation straddling the next midnight must not dispatch on the wrong day.
  t=Date.parse('2026-12-21T18:29:59Z')
  const slow=store({now:()=>t})
  const s=await claim(slow),g=await slow.client().identify(requestCookie(s.cookie))
  slow.state.afterWrite=()=>{t=Date.parse('2026-12-21T18:30:00Z')}
  await assert.rejects(slow.client().reserve(g),codeIs('JUDGE_BUSY'))
})
test('missing, expired, malformed or oversized allowances stay disabled',async()=>{
  for(const [key,value] of [['expires',N(1)],['expires',N(9999999999)],['perSeatLimit',N(16)],['seatLimit',N(25)],['callLimit',N(51)],['usageDay',S('bad')]]) {
    const f=store();f.state.row[key]=value
    await assert.rejects(claim(f),codeIs('JUDGE_INVITE'))
  }
})
test('public mint is anonymous, retry-safe across tasks, pauseable and expires without spending a seat',async()=>{
  let ms=Date.now()
  const f=store({seats:24,now:()=>ms}),requestId=randomBytes(32).toString('base64url')
  const make=()=>f.client().issue(requestId)
  await assert.rejects(f.client().issue('not-a-nonce'),codeIs('BAD_REQUEST'))
  const [a,b]=await Promise.all([make(),make()]);assert.deepEqual(a,b)
  const record=f.state.row.invites.L.at(-1).M
  assert(record.id.S);assert.equal(record.source.S,'portal');assert.equal(record.opens.N,'0')
  assert(!JSON.stringify(f.state.row).includes(a.code));assert(!JSON.stringify(f.state.row).includes(requestId))
  assert.equal(f.state.row.seats.L.length,0);assert.equal(f.state.row.used.N,'0')
  ms+=3_601_000
  const c=await make();assert.notEqual(c.code,a.code)
  await assert.rejects(claim({...f,code:a.code}),codeIs('JUDGE_INVITE'))
  f.state.row.paused={BOOL:true}
  await assert.rejects(make(),codeIs('JUDGE_PAUSED'))
  await assert.rejects(claim({...f,code:c.code}),codeIs('JUDGE_INVITE'))
  delete f.state.row.paused
  const races=await Promise.allSettled([claim({...f,code:c.code}),claim({...f,code:c.code})])
  assert.equal(races.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(races.find(r=>r.status==='rejected').reason.code,'JUDGE_INVITE')
  await assert.rejects(make(),codeIs('JUDGE_LINK_USED'));assert.equal(f.state.row.seats.L.length,1)
})
test('persistent mint throttle, pending limit and private-seat reservation apply across tasks',async()=>{
  let ms=Date.now()
  const f=store({seats:24,now:()=>ms}),mint=()=>f.client().issue(randomBytes(32).toString('base64url'))
  const pending=[]
  for(let i=0;i<4;i++)pending.push(await mint())
  await assert.rejects(mint(),codeIs('RATE_LIMIT'));ms+=61_000
  for(let i=0;i<4;i++)pending.push(await mint())
  ms+=61_000;await assert.rejects(mint(),codeIs('JUDGE_PENDING'))
  for(const p of pending)await claim({...f,code:p.code})
  // Five pre-issued private invitations still have room to redeem.
  for(let i=8;i<19;i++){ms+=61_000;await claim({...f,code:(await mint()).code})}
  await assert.rejects(mint(),codeIs('JUDGE_SEATS'))
  for(const code of f.codes)await claim({...f,code})
  assert.equal(f.state.row.seats.L.length,24);assert.equal(f.state.row.used.N,'0')
  // Even without private invitations, anonymous claims cannot use the last four seats.
  const g=store({seats:24,now:()=>ms});g.state.row.invites.L=[]
  for(let i=0;i<20;i++){ms+=61_000;await claim({...g,code:(await g.client().issue(randomBytes(32).toString('base64url'))).code})}
  await assert.rejects(g.client().issue(randomBytes(32).toString('base64url')),codeIs('JUDGE_SEATS'))
})
test('hosted HTTP uses real workspace and metering routes, never owner APIs or model sockets',{timeout:20000},async t=>{
  const host='dfixture.cloudfront.net',portal='https://dportalfixture.cloudfront.net',end=new Date(Date.now()+2*86_400_000).toISOString()
  Object.assign(process.env,{TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:'1',TRACEBOARD_GOVERNANCE:'0',TRACEBOARD_PUBLIC_HOST:host,
    TRACEBOARD_HOST_REGION:'us-east-1',TRACEBOARD_POLLY:'0',AWS_EC2_METADATA_DISABLED:'true',TRACEBOARD_JUDGE_PORTAL_ORIGIN:portal,
    POOL:'us-east-1_Test',CLIENT:'fixture',WORKFLOW:'fixture',TABLE:'fixture',BUCKET:'fixture',QUEUE:'fixture',EXPIRES:end})
  t.mock.method(CognitoJwtVerifier,'create',()=>({verify:async token=>{if(token!=='fixture-owner')throw Error();return {sub:'09f661c4-eb68-468a-ad45-3e7e024abc43'}}}))
  t.mock.method(SQSClient.prototype,'send',async(_,opts)=>{await once(opts.abortSignal,'abort');return {Messages:[]}})
  const sdk=t.mock.method(BedrockRuntimeClient.prototype,'send',async cmd=>{
    assert(cmd instanceof ConverseCommand)
    return {stopReason:'end_turn',output:{message:{content:[{text:JSON.stringify({caption:'One marked box',index:0})}]}}}
  })
  const {createTraceboardServer}=await import('../index.js')
  const {folder}=await import('../import.js')
  const f=store({seats:24,calls:2,perSeat:1}),gate=f.client()
  const server=createTraceboardServer({judgeAccess:gate,loadWorkspace:()=>folder({name:'Traceboard',files:{'main.js':'export const example=1'}})})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(r=>server.close(r)))
  const port=server.address().port,origin='https://'+host
  async function post(path,body={},Cookie='',Origin=origin,method='POST',headers={}){
    const res=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,method,path:'/api/'+path,headers:{Host:host,...(Cookie?{Cookie}:{}),Origin,'Content-Type':'application/json',...headers}},resolve)
      req.once('error',reject);req.end(method==='OPTIONS'?undefined:JSON.stringify(body))
    })
    let raw='';for await(const c of res)raw+=c
    return {status:res.statusCode,data:raw?JSON.parse(raw):{},cookie:res.headers['set-cookie']?.[0]?.split(';')[0],headers:res.headers}
  }
  assert.equal((await post('workspace')).status,401)
  assert.equal((await post('judge/redeem?extra=1',{code:f.code})).status,403)
  assert.equal((await post('judge/redeem',{code:f.code},'', 'https://other.invalid')).status,403)
  assert.equal((await post('judge/redeem',{code:f.code},'__Host-trace=fixture-owner')).status,409)
  assert.equal((await post('workspace',{},'__Host-trace=fixture-owner')).status,200)
  assert.equal((await post('judge/open',{code:f.code})).status,204)
  assert.equal(f.state.row.seats.L.length,0)
  const data={requestId:randomBytes(32).toString('base64url')}
  const pre=await post('judge-link',{},'',portal,'OPTIONS',{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'})
  assert.equal(pre.status,204);assert.equal(pre.headers['access-control-allow-origin'],portal)
  assert.equal(pre.headers['access-control-allow-credentials'],undefined)
  assert.equal((await post('judge-link',{},'',portal,'OPTIONS',{'Access-Control-Request-Method':'DELETE'})).status,403)
  assert.equal((await post('judge-link',data,'',origin)).status,403)
  assert.equal((await post('judge-link',data,'__Host-trace=fixture-owner',portal)).status,403)
  assert.equal((await post('judge-link',data,'',portal,'POST',{Authorization:'Bearer fixture'})).status,403)
  assert.equal((await post('judge-link?x',data,'',portal)).status,403)
  assert.equal((await post('judge-link',data,'',portal,'POST',{Host:'other.cloudfront.net'})).status,403)
  assert.equal((await post('judge-link',{},'',portal)).status,400)
  assert.equal((await post('judge/redeem',{code:f.code},'',portal)).status,403)
  assert.equal((await post('workspace',{},'',portal)).status,403)
  const issued=await post('judge-link',data,'',portal)
  assert.equal(issued.status,200);assert.equal(issued.headers['cache-control'],'no-store')
  assert.equal(issued.headers['access-control-allow-origin'],portal);assert.equal(issued.cookie,undefined)
  assert.deepEqual((await post('judge-link',data,'',portal)).data,issued.data)
  const link=new URL(issued.data.url),personal=new URLSearchParams(link.hash.slice(1)).get('invite')
  assert.equal(link.origin,origin);assert.equal(link.pathname,'/judge');assert.equal(link.search,'')
  assert.notEqual(personal,f.code);assert.notEqual(personal,data.requestId)
  assert.equal((await post('judge/open',{code:personal})).status,204)
  const first=await post('judge/redeem',{code:f.code}),second=await post('judge/redeem',{code:personal})
  assert.equal((await post('judge/redeem',{code:personal})).status,403)
  assert.equal((await post('judge-link',data,'',portal)).data.code,'JUDGE_LINK_USED')
  assert.equal((await post('judge/redeem',{code:f.code})).status,403)
  assert.equal(first.status,200);assert.equal(second.status,200);assert.notEqual(first.cookie,second.cookie)
  const p=(path,body)=>post(path,body,first.cookie),w=(await p('workspace')).data
  assert(w.files['main.js']);assert(w.capabilities.judgeGuest);assert.equal(w.capabilities.voice,false)
  const pin={id:'main.js',snapshotId:w.snapshotId,revision:w.revision,line:1,question:'Where does this start?'}
  assert.equal((await p('investigate',pin)).status,200)
  assert.equal((await post('investigate',pin,second.cookie)).status,410)
  for(const route of ['folder','github','archive','history','save','restore','walkthrough','governance','live','narrate','learning','sync','experiment/run','future-private-feature'])
    assert.equal((await p(route,{})).data.code,'JUDGE_SCOPE',route)
  for(const path of ['voice','collaboration']){
    const ws=new WebSocket('ws://127.0.0.1:'+port+'/'+path,{origin,headers:{host,cookie:first.cookie}})
    await new Promise((resolve,reject)=>{ws.once('error',resolve);ws.once('open',()=>{ws.terminate();reject(Error('Guest socket was admitted'))})})
    const portalWs=new WebSocket('ws://127.0.0.1:'+port+'/'+path,{origin:portal,headers:{host:new URL(portal).host,cookie:'__Host-trace=fixture-owner'}})
    await new Promise((resolve,reject)=>{portalWs.once('error',resolve);portalWs.once('open',()=>{portalWs.terminate();reject(Error('Portal host must not serve app sockets'))})})
  }
  const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xF1kAAAAASUVORK5CYII='
  assert.equal((await p('sketch',{image,consent:false})).status,403)
  assert.equal((await p('sketch',{image:'bad',consent:true})).status,422)
  assert.equal(sdk.mock.callCount(),0);assert.equal(f.state.row.used.N,'0')
  assert.equal((await p('sketch',{image,consent:true,count:1})).status,200)
  assert.equal((await p('sketch',{image,consent:true,count:1})).status,200) // idempotent hit
  assert.equal((await p('sketch',{image,consent:true,count:2})).data.code,'JUDGE_SESSION_LIMIT')
  assert.equal((await post('sketch',{image,consent:true},second.cookie)).status,200)
  assert.equal((await p('sketch',{image,consent:true,count:3})).data.code,'JUDGE_BUDGET')
  assert.equal(sdk.mock.callCount(),2);assert.equal(f.state.row.used.N,'2')
  assert.equal((await p('login',{logout:true})).status,200)
  assert.equal((await p('workspace')).status,401)
  async function page(path,headers={},method='GET'){
    const res=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,method,path,headers:{Host:host,...headers}},resolve)
      req.once('error',reject);req.end()
    })
    let body='';for await(const chunk of res)body+=chunk
    return {status:res.statusCode,body,headers:res.headers}
  }
  assert.equal((await page('/judge-pass/')).status,404)
  process.env.TRACEBOARD_JUDGE_PORTAL_SAME_HOST='1'
  try{
    const redirect=await page('/judge-pass')
    assert.equal(redirect.status,308);assert.equal(redirect.headers.location,'/judge-pass/')
    const fallback=await page('/judge-pass/')
    assert.equal(fallback.status,200);assert.match(fallback.body,/Create my demo link/)
    assert.equal(fallback.headers['set-cookie'],undefined)
    assert.equal(fallback.headers['referrer-policy'],'no-referrer')
    assert.match(fallback.headers['content-security-policy'],/form-action 'none'/)
    assert.equal((await page('/judge-pass/',{Origin:portal})).status,403)
    assert.equal((await page('/judge-pass/',{},'POST')).status,405)
    assert.equal((await page('/judge-pass/api/history')).status,404)
    assert.equal((await page('/judge-pass/../README.md')).status,404)
    const asset=await page('/judge-pass/portal.js')
    assert.equal(asset.status,200);assert.match(asset.headers['content-type'],/javascript/);assert(asset.body.length>0)
    assert.equal((await page('/judge-pass/portal.js',{},'HEAD')).body,'')
    assert.equal((await page('/',{Host:new URL(portal).host})).status,200)
    assert.equal((await page('/demo',{Host:new URL(portal).host})).status,404)
    assert.equal((await post('judge-link',data,'',origin,'OPTIONS',{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'})).status,403)
    assert.equal((await post('judge-link',data,'','null')).status,403)
    assert.equal((await post('judge-link',data,'__Host-trace=fixture-owner')).status,403)
    assert.equal((await post('judge-link',data,'',origin,'POST',{Authorization:'Bearer fixture'})).status,403)
    const alt=await post('judge-link',{requestId:randomBytes(32).toString('base64url')})
    assert.equal(alt.status,200);assert.equal(alt.cookie,undefined);assert.equal(new URL(alt.data.url).origin,origin)
    assert.equal((await post('workspace')).status,401)
    assert.equal((await post('workspace',{},'__Host-trace=fixture-owner')).status,200)
  }finally{delete process.env.TRACEBOARD_JUDGE_PORTAL_SAME_HOST}
})
