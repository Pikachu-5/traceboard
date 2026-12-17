import test from 'node:test'
import assert from 'node:assert/strict'
import {folder} from '../server/import.js'
import {handoff,changes,trace,compare} from '../src/evidence.js'

const make=files=>folder({name:'fixture',files})
const a=make({'index.ts':"import {add} from './math'\nadd(1)",'math.ts':'export function add(x){return x+1}'})
const b=make({'index.ts':"// refactor\nimport {inc} from './lib/count'\ninc(1)",'lib/count.ts':'export function inc(x){return x+1}'})
test('renaming and moving a module refreshes references without stale evidence',()=>{
  assert.deepEqual(a.edges,[{source:'index.ts',target:'math.ts',line:1,kind:'import'}])
  assert.deepEqual(b.edges,[{source:'index.ts',target:'lib/count.ts',line:2,kind:'import'}])
  assert.equal(b.nodes[1].symbols[0].name,'inc')
  assert.notEqual(a.revision,b.revision)
  assert.deepEqual(changes(a,b).map(d=>d.kind),['Changed','Deleted','Added'])
  assert.equal(make(Object.fromEntries(Object.entries(a.files).reverse())).revision,a.revision)
})
test('Python links are distinguished from parsed imports',()=>{
  const repo=make({'app.py':'from model import foo','model.py':'def foo(): pass','notes.md':'# repository'})
  assert.equal(repo.edges[0].kind,'inferred')
  assert.equal(repo.nodes.length,3)
})
test('private and generated files skipped, code stays inert',()=>{
  const r=make({'.env.js':'password','node_modules/pkg/index.js':'foo','safe.js':'throw Error("do not run")','private_key.json':'x'})
  assert.deepEqual(Object.keys(r.files),['safe.js'])
  assert.equal(r.skipped,3)
})
test('handoffs require the same revision and valid lines',()=>{
  const step={id:'math.ts',line:1,caption:'Look here'}
  const data={version:1,type:'handoff',name:a.name,revision:a.revision,steps:[step]}
  assert.deepEqual(handoff(a,data),[step])
  assert.throws(()=>handoff(b,data))
  assert.throws(()=>handoff(a,{...data,steps:[{...step,line:300}]}))
})
const manifest={version:1,type:'trace',origin:'fixture',revision:a.revision,runId:'A',scenario:'test',patchHash:'none',harnessHash:'v1',imageDigest:'node22',fixtureDigest:'sample',adapter:'external',limits:'1s',seed:'7'}
const event={sequence:1,worker:'main',eventId:'one',kind:'write',request:'first',symbol:'add',id:'math.ts',line:1,summary:'1'}
test('external evidence keeps gaps and unknown anchors and rejects duplicate IDs',()=>{
  const t=trace(a,{...manifest,events:[{...event,sequence:2,id:'absent'}]})
  assert(t.gap)
  assert(!t.events[0].mapped)
  assert.throws(()=>trace(a,{...manifest,events:[event,event]}))
})
test('trace comparison rejects changed seed and surfaces changed writes',()=>{
  const first=trace(a,{...manifest,events:[event]})
  const second=trace(a,{...manifest,runId:'B',patchHash:'new',events:[{...event,summary:'2'}]})
  assert.equal(compare(first,second).length,1)
  assert.throws(()=>compare(first,{...second,seed:'8'}),/seed/)
})
