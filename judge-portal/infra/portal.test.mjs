import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {request} from 'node:http'
import {once} from 'node:events'
import {serveJudgePortal} from '../../server/judgePortalStatic.js'
import {originValue,withJudgePortal} from './template.mjs'

const host='dtestjudges.cloudfront.net',appHost='dexampleapp.cloudfront.net'
const env={TRACEBOARD_HOSTED:'1',TRACEBOARD_PUBLIC_HOST:appHost,TRACEBOARD_JUDGE_PORTAL_ORIGIN:'https://'+host,EXPIRES:'2099-01-01T00:00:00Z'}
async function run(t,opts={}) {
  const server=createServer(async(req,res)=>{
    if(!await serveJudgePortal(req,res,{...env,...opts}))res.writeHead(418).end('not portal')
  })
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
  return (path,method='GET',h=host,headers={})=>new Promise((resolve,reject)=>{
    request({hostname:'127.0.0.1',port:server.address().port,path,method,headers:{host:h,...headers}},res=>{
      const chunks=[];res.on('data',v=>chunks.push(v));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}))
    }).on('error',reject).end()
  })
}
test('portal host exposes the four UI assets without browser or account privileges',async t=>{
  const get=await run(t)
  for(const [path,type] of [['/','text/html'],['/index.html','text/html'],['/portal.js','application/javascript'],['/portal.css','text/css'],['/mark.svg','image/svg+xml']]){
    const r=await get(path)
    assert.equal(r.status,200);assert.ok(r.headers['content-type'].startsWith(type));assert.ok(r.text.length)
    assert.equal(r.headers['referrer-policy'],'no-referrer');assert.equal(r.headers['cache-control'],'no-store')
    assert.match(r.headers['content-security-policy'],/connect-src https:\/\/dexampleapp\.cloudfront\.net(?:;|$)/)
    assert.match(r.headers['content-security-policy'],/frame-ancestors 'none'/)
    assert.equal(r.headers['set-cookie'],undefined)
  }
  assert.equal((await get('/','HEAD')).text,'')
  for(const path of ['/api/login','/api/judge-link','/health','/admin','/index.html?x=1','/../server/cloud.js','/%2e%2e/','//portal.js']){
    assert.equal((await get(path)).status,404)
  }
  assert.equal((await get('/api/judge-link','POST')).status,405)
  assert.equal((await get('/','GET',appHost,{'x-forwarded-host':host})).status,418)
})
test('expired or invalid expiry does not serve a portal',async t=>{
  for(const value of ['2020-01-01T00:00:00Z','invalid'])assert.equal((await(await run(t,{EXPIRES:value}))('/')).status,410)
})
test('release transform preserves original resources, quota settings and expiry',()=>{
  const o={Id:'existing',DomainName:'example.internal',VpcOriginConfig:{VpcOriginId:'vpc'}},dc={Origins:[o],DefaultCacheBehavior:{TargetOriginId:'existing'}}
  const original={Resources:{Primary:{Type:'AWS::CloudFront::Distribution',Properties:{DistributionConfig:dc}},AppTask:{Type:'AWS::ECS::TaskDefinition',Properties:{
    ContainerDefinitions:[{Environment:[{Name:'TRACEBOARD_PUBLIC_HOST',Value:{'Fn::GetAtt':['Primary','DomainName']}},{Name:'EXPIRES',Value:'original'},{Name:'TRACEBOARD_JUDGE_DAILY_LIMIT',Value:'50'}]}]
  }},Schedule:{Type:'AWS::Scheduler::Schedule',Properties:{ScheduleExpression:'original'}}}}
  const t=withJudgePortal(original),p=t.Resources.JudgePortalDistribution.Properties.DistributionConfig
  assert.equal(Object.keys(original.Resources).length,3);assert.equal(Object.keys(t.Resources).length,4)
  assert.deepEqual(t.Resources.Primary,original.Resources.Primary);assert.deepEqual(t.Resources.Schedule,original.Resources.Schedule)
  assert.deepEqual(p.Origins,[o]);assert.deepEqual(p.DefaultCacheBehavior.AllowedMethods,['GET','HEAD'])
  assert.equal(p.DefaultCacheBehavior.ViewerProtocolPolicy,'https-only');assert.deepEqual(t.Outputs.JudgePortalOrigin.Value,originValue)
  const newEnv=t.Resources.AppTask.Properties.ContainerDefinitions[0].Environment
  assert.deepEqual(newEnv.slice(0,-1),original.Resources.AppTask.Properties.ContainerDefinitions[0].Environment)
  assert.deepEqual(newEnv.at(-1),{Name:'TRACEBOARD_JUDGE_PORTAL_ORIGIN',Value:originValue});assert.throws(()=>withJudgePortal(t),/already present/)
})
