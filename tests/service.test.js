import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {trusted,permit} from '../server/cloud.js'
import {startEvents} from '../server/voice.js'
import {ask,sketch} from '../server/bedrock.js'
import {layout} from '../src/layout.js'
import {folder} from '../server/import.js'
import {spawnSync} from 'node:child_process'

test('loopback rejects foreign host and origin',()=>{
  const valid={host:'localhost:4140',origin:'http://localhost:4140'}
  assert(trusted({headers:valid},4140))
  assert(!trusted({headers:{...valid,origin:'https://unrelated.example'}},4140))
  assert(!trusted({headers:{host:'example.org'}},4140))
  assert(permit('test',1))
  assert(!permit('test',1))
})
test('hosted mode refuses missing settings and missing credentials',()=>{
  const options={encoding:'utf8',env:{...process.env,TRACEBOARD_HOSTED:'1',POOL:''}}
  const run=()=>spawnSync(process.execPath,['--input-type=module','-e',`import {actor} from './server/cloud.js';console.log(await actor({headers:{}}))`],options)
  assert.match(run().stderr,/Incomplete hosted environment/)
  Object.assign(options.env,{TRACEBOARD_HOST_REGION:'us-east-1',TRACEBOARD_PUBLIC_HOST:'fixture.cloudfront.net',POOL:'us-east-1_Example',CLIENT:'test',TABLE:'test',BUCKET:'test',QUEUE:'test',WORKFLOW:'test',EXPIRES:'2030-01-01T00:00:00Z'})
  assert.equal(run().stdout.trim(),'null')
  options.env.TRACEBOARD_HOST_REGION='ap-southeast-2'
  assert.match(run().stderr,/Cognito pool must be in the hosting region/)
})
test('model calls disabled by default',async()=>{
  await assert.rejects(ask({question:'test',context:'test'}),/disabled/)
  await assert.rejects(sketch({image:''}),/disabled/)
})
test('voice request sequence keeps the prompt ID and sample rates',()=>{
  const events=startEvents('sample','prompt','audio')
  assert.equal(events[1].promptStart.audioOutputConfiguration.sampleRateHertz,24000)
  assert.equal(events.at(-1).contentStart.audioInputConfiguration.sampleRateHertz,16000)
  for(const e of events.slice(1))assert.equal(Object.values(e)[0].promptName,'prompt')
})
test('nested diagram preserves evidence and orthogonal sections across groups',async()=>{
  const graph=await layout(folder({name:'test',files:{'lib/a.js':"import '../src/b.js'",'src/b.js':'export const b=2'}}))
  assert.equal(graph.groups.length,2)
  assert.equal(graph.links[0].line,1)
  const section=graph.links[0].sections[0]
  const points=[section.startPoint,...section.bendPoints||[],section.endPoint]
  points.slice(1).forEach((p,i)=>assert(p.x===points[i].x||p.y===points[i].y))
})
test('synthesized demo has private ingress, no registration, budget and scoped expiry',async()=>{
  const template=JSON.parse(await readFile('cdk.out/TraceboardDemo.template.json'))
  const find=type=>Object.values(template.Resources).find(r=>r.Type==='AWS::'+type).Properties
  assert.equal(find('ElasticLoadBalancingV2::LoadBalancer').Scheme,'internal')
  assert.equal(find('Cognito::UserPool').AdminCreateUserConfig.AllowAdminCreateUserOnly,true)
  assert.equal(find('Budgets::Budget').Budget.BudgetLimit.Amount,15)
  assert.match(find('Scheduler::Schedule').Target.Arn,/cloudformation:deleteStack/)
  assert.match(JSON.stringify(find('Scheduler::Schedule').Target.Input),/AWS::StackId/)
  assert.equal(find('S3::Bucket').PublicAccessBlockConfiguration.BlockPublicPolicy,true)
})
