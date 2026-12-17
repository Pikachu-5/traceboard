import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

test('production CLI binds locally, imports live source and refuses unreviewed/stale work',{timeout:20_000},async t => {
  const child=spawn(process.execPath,['server/index.js'],{
    windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{...process.env,PORT:'0',TRACEBOARD_BEDROCK:'0',TRACEBOARD_HOSTED:'0',AWS_EC2_METADATA_DISABLED:'true'}
  })
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) {
      const closed=once(child,'close')
      child.kill()
      await closed
    }
  })
  const [output]=await Promise.race([
    once(child.stdout,'data'),once(child,'exit').then(() => { throw Error('CLI exited before listening') })
  ])
  const base=output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert(base)
  const post=async (path,body={},status=200) => {
    const res=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify(body)})
    const value=await res.json()
    assert.equal(res.status,status,value.error)
    assert.equal(res.headers.get('cache-control'),'no-store')
    return value
  }
  assert.equal(await (await fetch(base+'/health')).text(),'ok')
  assert.equal((await fetch(base+'/api/workspace')).status,405)
  assert.equal((await fetch(base+'/api/workspace',{method:'POST',headers:{Origin:'https://other.example'}})).status,403)
  assert.equal((await fetch(base+'/api/workspace',{method:'POST',body:'{}'})).status,415)
  assert.equal((await fetch(base+'/api/workspace',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400)
  assert.equal((await fetch(base+'/server/index.js')).status,404)
  const caps=(await post('capabilities')).capabilities
  assert.equal(caps.providerStatus,'disabled')
  assert.equal(caps.runner,false)
  const actual=await post('workspace')
  assert(actual.nodes.some(n => n.id === 'server/index.js'))
  assert.equal(actual.files['server/index.js'],await readFile('server/index.js','utf8'))
  assert(actual.edges.some(e => e.source === 'server/index.js' && e.target === 'server/import.js'))
  const repo=await post('folder',{name:'inline',files:{'a.js':"import './b.js'",'b.js':'throw Error("inert")'},commit:'1'.repeat(40)})
  assert.equal(repo.commit,null)
  assert.match(repo.nodes[0].hash,/^[0-9a-f]{64}$/)
  const pin={snapshotId:repo.snapshotId,revision:repo.revision}
  const answer=await post('investigate',{...pin,id:'a.js',line:1,targetId:'b.js',question:''})
  assert(answer.steps.some(s => s.caption.includes('imports b.js')))
  assert.equal(answer.digest,repo.digest)
  assert.equal((await post('investigate',{...pin,revision:'changed'},409)).code,'STALE_REVISION')
  assert.equal((await post('investigate',{...pin,snapshotId:'missing'},410)).code,'SNAPSHOT_EXPIRED')
  assert.equal((await post('investigate',{...pin,id:'absent.ts'},422)).code,'INVALID_INPUT')
  assert.equal((await post('save',{...pin},404)).code,'NOT_FOUND')
  for (const route of ['ask','patch','sketch']) {
    assert.equal((await post(route,{...pin,consent:true},503)).code,'UNAVAILABLE')
  }
})

test('synthesized policy grants metered invocation only when individually enabled',async () => {
  const template=JSON.parse(await readFile('cdk.out/TraceboardDemo.template.json'))
  assert.equal(template.Parameters.EnableBedrock.Default,'0')
  assert.deepEqual(template.Conditions.AllowMeteredModels,{'Fn::Equals':[{Ref:'EnableBedrock'},'1']})
  const resources=Object.values(template.Resources)
  const policies=resources.filter(x => JSON.stringify(x).includes('bedrock:InvokeModel'))
  assert.equal(policies.length,1)
  assert.equal(policies[0].Condition,'AllowMeteredModels')
  assert(!JSON.stringify(policies).includes('bedrock:InvokeModelWithBidirectionalStream'))
  const task=resources.find(x => x.Type === 'AWS::ECS::TaskDefinition')
  const config=task.Properties.ContainerDefinitions[0].Environment
  assert.deepEqual(config.find(v => v.Name === 'TRACEBOARD_BEDROCK').Value,{Ref:'EnableBedrock'})
  const table=resources.find(x => x.Type === 'AWS::DynamoDB::Table')
  assert.equal(table.Properties.TimeToLiveSpecification.AttributeName,'expires')
})
