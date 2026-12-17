import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createTraceboardServer} from '../server/index.js'

test('local HTTP routes enforce snapshot pinning and expose only the injected experiment service',async t=>{
  const calls=[]
  const experiments={
    configured:true,
    review(user,repo,body,signal){
      calls.push(['review',user,repo.revision,body.intent,signal.aborted])
      return {status:'fixture-reviewed'}
    },
    run(user,repo,body,signal){
      calls.push(['run',user,repo.revision,body.approval,signal.aborted])
      return {status:'fixture-run'}
    },
  }
  const server=createTraceboardServer({experiments})
  server.listen(0,'127.0.0.1')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  await once(server,'listening')
  const api='http://127.0.0.1:'+server.address().port+'/api/'
  const post=(path,body,headers={})=>fetch(api+path,{
    method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)
  })
  const imported=await post('folder',{name:'fixture',files:{'index.js':'export const answer = 42\n'}})
  assert.equal(imported.status,200)
  const {snapshotId,revision,capabilities}=await imported.json()
  assert.equal(capabilities.runner,true)
  const pin={snapshotId,revision}
  assert.equal((await post('experiment/review',{...pin,revision:'stale'})).status,409)
  assert.equal((await post('experiment/run',{...pin,snapshotId:'unknown'})).status,410)
  assert.equal((await post('experiment/run',pin,{Origin:'https://wrong.example'})).status,403)
  assert.equal((await post('walkthrough',pin)).status,404)
  assert.deepEqual(calls,[])
  assert.equal((await (await post('experiment/review',{...pin,intent:'inspect'})).json()).status,'fixture-reviewed')
  assert.equal((await (await post('experiment/run',{...pin,approval:'single-use-fixture'})).json()).status,'fixture-run')
  assert.deepEqual(calls,[
    ['review','local',revision,'inspect',false],
    ['run','local',revision,'single-use-fixture',false]
  ])
})
