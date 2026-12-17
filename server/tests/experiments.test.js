// No imported code or Docker daemon is invoked here. The real controller runs
// against bounded, synthetic guest observations and an inspected fake transport.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import {sha256} from '../analyze.js'
import {folder} from '../import.js'
import {editPreview} from '../../src/workspace.js'
import {programs} from '../experiment-harness.js'
import {guestArguments,localDocker,verifyGuest} from '../isolated-docker.js'
import {classify,experimentService} from '../experiments.js'

const image='sha256:'+'2'.repeat(64)
const env={TRACEBOARD_RUNNER:'1',TRACEBOARD_NODE_IMAGE:image,TRACEBOARD_PYTHON_IMAGE:image}
const repo=folder({name:'plain',files:{
  'math.mjs':'export function add(a,b) {return a-b}\n',
  'test/math.test.mjs':'// Example test\n',
  'package.json':'{"type":"module"}',
  'notes.md':'Not a source input.', 'numbers.py':'def add(a,b): return a-b\n',
  'test_numbers.py':'# Example test\n'
}})
function proposal(id='math.mjs',other=repo){
  const after=other.files[id].replace('a-b','a+b')
  return {id,after,hash:sha256(other.files[id]),patchHash:sha256(editPreview(other,id,after).diff),
    digest:other.digest,revision:other.revision,commit:other.commit,snapshotId:'test-snapshot',symbol:'add',
    args:[2,3],expected:5,seconds:3,scenario:'Two inputs',invariant:'Return their sum.'}
}
const observed=value=>({code:0,stdout:JSON.stringify({kind:'return',value}),stderr:''})
function service(overrides={}){
  const calls=[],checks=[]
  const runner={check:async image=>checks.push(image),execute:async args=>{
    calls.push(args)
    return observed(calls.length===1?-1:5)
  }}
  return {...experimentService({env,runner,...overrides}),calls,checks}
}
async function authorize(s,body=proposal(),r=repo){
  const reviewed=await s.review('owner',r,body)
  assert.equal(reviewed.state,'ready',reviewed.reason)
  return {...body,approved:true,token:reviewed.token,approvalDigest:reviewed.approvalDigest}
}

test('local execution is opt-in, immutable images required, hosted runs always blocked',async()=>{
  for (const options of [{env:{}},{env:{...env,TRACEBOARD_NODE_IMAGE:'node:latest',TRACEBOARD_PYTHON_IMAGE:''}},{hosted:true}]) {
    const s=service(options)
    assert.equal(s.configured,false)
    const result=await s.review('owner',repo,proposal())
    assert.equal(result.state,'blocked')
    assert.equal(result.manifest.patchHash,proposal().patchHash)
    assert(!result.token)
    assert.deepEqual(s.checks,[])
    assert.deepEqual(s.calls,[])
  }
})

test('review never executes; same controlled fixture, different disposable source and one-use approval',async()=>{
  for (const id of ['math.mjs','numbers.py']) {
    const s=service()
    const request=await authorize(s,proposal(id))
    assert.equal(s.calls.length,0)
    await assert.rejects(s.run('another',repo,request),{code:'APPROVAL_REQUIRED'})
    await assert.rejects(s.run('owner',repo,{...request,approved:false}),{code:'APPROVAL_REQUIRED'})
    const result=await s.run('owner',repo,request)
    assert.equal(result.state,'finished')
    assert.deepEqual(result.runs.map(r=>r.status),['fail','pass'])
    assert.equal(result.comparable,true)
    assert.equal(result.changed,true)
    assert.equal(result.runs[0].actual,-1)
    assert.equal(result.runs[1].actual,5)
    assert.notEqual(result.runs[0].sourceHash,result.runs[1].sourceHash)
    assert.equal(result.manifest.candidateHash,sha256(request.after))
    assert.equal(result.manifest.imageDigest,image)
    assert(!JSON.stringify(result).includes(request.token))
    assert(!JSON.stringify(result).includes(request.snapshotId))
    assert.equal(s.calls.length,2)
    const [base,changed]=s.calls.map(x=>x.payload)
    assert.equal(Object.fromEntries(base.files)[id],repo.files[id])
    assert.equal(Object.fromEntries(changed.files)[id],request.after)
    for (const x of [base,changed]) {
      assert.equal(x.expected,undefined)
      assert.equal(x.token,undefined)
      assert.deepEqual(x.args,[2,3])
      assert(x.files.every(([name])=>name===id||name==='package.json'))
    }
    assert.equal(repo.files[id].includes('a-b'),true)
    await assert.rejects(s.run('owner',repo,request),{code:'APPROVAL_REQUIRED'})
  }
})

test('every material change invalidates an authorization and no guest starts',async()=>{
  const s=service()
  for(const mutation of [
    {seconds:8},{scenario:'different'},{invariant:'different'},{expected:0},{args:[1,2]},
    {symbol:'other'},{hash:'bad'},{patchHash:'x'},{digest:'changed'},{revision:'bad'},
    {snapshotId:'different'},{commit:'f'.repeat(40)},{after:'different'}, {approvalDigest:'tampered'}
  ]){
    const a=await authorize(s)
    await assert.rejects(s.run('owner',repo,{...a,...mutation}),e=>['STALE_APPROVAL','STALE_PATCH','STALE_SOURCE'].includes(e.code))
    await assert.rejects(s.run('owner',repo,a),{code:'APPROVAL_REQUIRED'})
  }
  assert.equal(s.calls.length,0)
})

test('expiry, unsupported inputs and secret screening fail closed',async()=>{
  let now=0
  const s=service({now:()=>now})
  const a=await authorize(s)
  now=300000
  await assert.rejects(s.run('owner',repo,a),{code:'APPROVAL_REQUIRED'})
  for (const bad of [{symbol:'x()'},{testId:'notes.md'},{testId:'math.mjs'},{args:'not an array'},
    {seconds:600},{expected:undefined},{expected:Array(130).fill(1)},{scenario:'Bearer abcdefghijklmnop'}])
    await assert.rejects(s.review('owner',repo,{...proposal(),...bad}))
  const secretRepo=folder({name:'sensitive',files:{...repo.files,'config.js':'const key = "Bearer abcdefghijklmnop"'}})
  assert.equal((await s.review('owner',secretRepo,proposal('math.mjs',secretRepo))).state,'blocked')
  assert.equal(s.calls.length,0)
})

test('only a complete, safe JSON observation can earn an assertion',()=>{
  for (const [raw,status] of [
    [{code:0,stdout:'OK'},'error'],[{code:0,stdout:'{"kind":"return"}'},'error'],
    [{...observed(5),code:42},'blocked'],[{...observed(5),code:1},'error'],
    [{...observed(5),stop:'output-limit'},'error'],[{...observed(5),stop:'timed-out'},'timed-out'],
    [{...observed(5),stop:'cancelled'},'cancelled'],[observed('Bearer abcdefghijklmnop'),'error']
  ]) {
    const r=classify(raw,{expected:5})
    assert.equal(r.status,status)
    assert.equal(r.assertions,0)
  }
  assert.equal(classify({...observed(null),stderr:'Bearer abcdefghijklmnopqrstuvwxyz'},{expected:null}).log,
    '[Potentially sensitive output withheld]')
})

test('a suite has a separate guest-reported state and can never self-certify a pass',async()=>{
  const check={testId:'test/math.test.mjs'}
  const raw=value=>({code:0,stdout:JSON.stringify({kind:'suite',ok:true,total:2,skipped:0,failed:0,errors:0,...value})})
  for(const [changes,status] of [[{total:0},'skipped'],[{skipped:2},'skipped'],[{failed:1},'fail'],
    [{errors:1},'error'],[{},'reported']]) {
    const result=classify(raw(changes),check)
    assert.equal(result.status,status)
    assert.equal(result.assertions,0)
  }
  const s=service({runner:{check:async()=>{},execute:async({payload})=>{
    assert.deepEqual(payload.files.map(([id])=>id),['math.mjs','package.json',check.testId])
    return raw({})
  }}})
  const a=await authorize(s,{...proposal(),...check})
  const result=await s.run('owner',repo,a)
  assert.equal(result.comparable,false)
  assert.equal(result.changed,null)
})

test('one active pair only; cancellation and errors release the slot',async()=>{
  let release
  const pause=new Promise(resolve=>{release=resolve})
  const s=service({runner:{check:async()=>{},execute:async()=>{await pause;return observed(1)}}})
  const first=await authorize(s), second=await authorize(s)
  const run=s.run('owner',repo,first)
  await assert.rejects(s.run('owner',repo,second),{code:'RUNNER_BUSY'})
  release()
  await run
  const aborted=AbortSignal.abort()
  await assert.rejects(s.run('owner',repo,await authorize(s),aborted),{name:'AbortError'})
  assert.equal((await s.run('owner',repo,await authorize(s))).runs.length,2)
})

const fakeId='d'.repeat(64)
function fixtureGuest(){
  const args=guestArguments('example','node',image,3)
  return {
    Image:image,State:{Status:'created'},Mounts:[],Config:{User:'65534:65534',WorkingDir:'/',
      Entrypoint:['/usr/bin/timeout'],Env:['TZ=UTC','HOME=/work'],Cmd:args.slice(args.indexOf(image)+1)},
    HostConfig:{
      Privileged:false,ReadonlyRootfs:true,AutoRemove:true,NetworkMode:'none',IpcMode:'none',
      LogConfig:{Type:'none'},CapDrop:['ALL'],SecurityOpt:['no-new-privileges'],
      PidsLimit:32,Memory:268435456,MemorySwap:268435456,NanoCpus:500000000,
      Tmpfs:{'/work':'rw,noexec,nosuid,nodev,size=16m,mode=1777'}
    }
  }
}

test('Docker command is static, non-root, bounded, offline and pinned; policy drift is denied',()=>{
  new Script(programs.node)
  const args=guestArguments('example','node',image,3)
  for (const option of ['--rm','--pull=never','--read-only','--user=65534:65534','--network=none','--cap-drop=ALL',
    '--security-opt=no-new-privileges','--ipc=none','--log-driver=none','--pids-limit=32','--memory=256m',
    '--memory-swap=256m','--cpus=0.5','--no-healthcheck']) assert(args.includes(option))
  assert(!args.some(s=>/^--(?:volume|mount|device|privileged)(?:=|$)/.test(s)))
  assert.throws(()=>guestArguments('example','node','node:22',3))
  const verify=g=>verifyGuest(g,image,args.slice(args.indexOf(image)+1))
  verify(fixtureGuest())
  for(const mutate of [
    g=>g.HostConfig.NetworkMode='bridge',g=>g.HostConfig.Binds=['data'],g=>g.HostConfig.Privileged=true,
    g=>g.HostConfig.MemorySwap=0,g=>g.HostConfig.NanoCpus=0,g=>g.Config.Env.push('AWS_REGION=test'),
    g=>g.Config.Entrypoint=['unexpected'],g=>g.Config.User='0:0',g=>g.HostConfig.SecurityOpt=[],
    g=>g.Mounts.push({Type:'bind'}),g=>g.Image='other',g=>g.HostConfig.Tmpfs={}
  ]){
    const g=fixtureGuest()
    mutate(g)
    assert.throws(()=>verify(g),{code:'ISOLATION_REQUIRED'})
  }
})

test('inspect before sending any bytes; force cleanup even after policy failure or cancellation',async()=>{
  for(const behavior of ['complete','cancel','unsafe']){
    const calls=[]
    const runner=localDocker({session:async run=>run(async(args,opts)=>{
      calls.push(args[0])
      if(args[0]!=='start') assert(!opts.input)
      if(args[0]==='create')return {code:0,stdout:fakeId}
      if(args[0]==='container'){
        const g=fixtureGuest()
        if(behavior==='unsafe')g.HostConfig.PidsLimit=0
        return {code:0,stdout:JSON.stringify([g])}
      }
      if(args[0]==='start'){
        assert.equal(opts.input,'{"fixture":true}')
        return behavior==='cancel'?{stop:'cancelled'}:observed(1)
      }
      assert.deepEqual(args,['rm','--force','--volumes',fakeId])
      return {code:0}
    })})
    const request=runner.execute({language:'node',image,seconds:3,payload:{fixture:true}})
    if (behavior==='unsafe')await assert.rejects(request,{code:'ISOLATION_REQUIRED'})
    else await request
    assert.deepEqual(calls,behavior==='unsafe'?['create','container','rm']:['create','container','start','rm'])
  }
})

test('local preflight requires supported kernel controls, matching image and no injected secrets or volumes',async()=>{
  function docker(info={},metadata={}) {
    return localDocker({session:async run=>run(async args=>{
      const response=args[0]==='info' ? {
        OSType:'linux',MemoryLimit:true,SwapLimit:true,PidsLimit:true,
        CpuCfsQuota:true,CpuCfsPeriod:true,SecurityOptions:['name=seccomp,profile=builtin'],...info
      } : [{Id:image,Os:'linux',Config:{Env:['NODE_VERSION=22.14.0','PATH=/usr/local/bin:/usr/bin']},...metadata}]
      return {code:0,stdout:JSON.stringify(response)}
    })})
  }
  await docker().check(image)
  for(const wrong of [{OSType:'windows'},{MemoryLimit:false},{PidsLimit:false},{SwapLimit:false},
    {SecurityOptions:[]},{SecurityOptions:['name=seccomp,profile=unconfined']},{CpuCfsQuota:false}])
    await assert.rejects(docker(wrong).check(image),{code:'ISOLATION_REQUIRED'})
  for(const wrong of [{Id:'another'},{Config:{Env:['AWS_REGION=example']}},{Config:{Env:[],Volumes:{'/data':{}}}}])
    await assert.rejects(docker({},wrong).check(image),{code:'ISOLATION_REQUIRED'})
})

test('missing engine only issues an exported plan and cannot authorize either guest',async()=>{
  const s=service({runner:localDocker({session:async run=>run(async()=>({code:1,stdout:'',stderr:'unavailable'}))})})
  const review=await s.review('owner',repo,proposal())
  assert.equal(review.state,'blocked')
  assert(review.manifest.fixtureDigest)
  assert.equal(review.token,undefined)
  await assert.rejects(s.run('owner',repo,{...proposal(),approved:true}),{code:'APPROVAL_REQUIRED'})
})
