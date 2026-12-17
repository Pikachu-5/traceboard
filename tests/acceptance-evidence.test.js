import test from 'node:test'
import assert from 'node:assert/strict'
import {folder} from '../server/import.js'
import {investigate} from '../server/investigate.js'
import {snapshotCache} from '../server/snapshots.js'
import {validateActionPlan} from '../src/canvasActions.js'
import {advanceShelf} from '../src/revisionShelf.js'

function fixture(name,files){
  return {...folder({name,files}),mode:'folder',hosted:false}
}
function assertAnchor(repo,id,line){
  assert(Object.hasOwn(repo.files,id),'Source ID belongs to the actual snapshot')
  assert(Number.isSafeInteger(line)&&line>0&&line<=repo.files[id].split('\n').length,'Source line exists')
}

test('T03: unrelated repositories cannot reuse map/history; moving a feature rebuilds all anchors',()=>{
  const routes=fixture('routes',{
    'api.ts':'import {lookup} from "./lookup"\nlookup()',
    'lookup.ts':'export function lookup(){ return 2 }'
  })
  const inventory=fixture('inventory',{
    'sync.py':'from model import stock\nstock()',
    'model.py':'def stock():\n    return 4'
  })
  const moved=fixture('routes',{
    'lib/records.ts':'export function readRecords(){ return 2 }',
    'api.ts':'// Then make the request\nimport {readRecords} from "./lib/records"\nreadRecords()'
  })
  assert.deepEqual(advanceShelf([],routes,inventory),[])
  const cache=snapshotCache()
  const old=cache.remember('fixture-run',routes)
  const other=cache.remember('fixture-run',inventory)
  assert.throws(()=>cache.get('fixture-run',{...other,revision:old.revision}),e=>e.status===409)
  const previous=investigate(routes,{id:'api.ts',line:2,question:'Follow lookup'})
  assert.throws(()=>validateActionPlan(inventory,previous.plan),/revision/i)
  const result=investigate(moved,{id:'api.ts',line:3,question:'Follow readRecords'})
  assert(result.steps.some(s=>s.id==='lib/records.ts'))
  assert(!result.steps.some(s=>s.id==='lookup.ts'||s.id==='model.py'))
  assert.equal(moved.edges[0].line,2)
  result.steps.forEach(({id,line})=>assertAnchor(moved,id,line))
  const independent=fixture('routes',Object.fromEntries(Object.entries(moved.files).reverse()))
  assert.deepEqual(independent.edges,moved.edges)
  assert.equal(independent.digest,moved.digest)
})

test('Q05 mechanical gate: every graph edge and 100 deterministic static citations resolve to the indexed source',()=>{
  // Ten held-out shapes with a real source-backed dependency chain. Check
  // every edge/action; cite exactly the first 100 steps for the fixed sample.
  const claims=[]
  let links=0,actions=0
  for(let index=0;index<10;index++){
    const slug='case'+index
    const files=Object.fromEntries(Array.from({length:9},(_,i)=>[
      slug+'/step'+i+'.ts',
      i===8?'export function read(){return 42}':
        'import {read as next} from "./step'+(i+1)+'"\nexport function read(){return next()}'
    ]))
    files[slug+'/docs.md']='# Fixture notes\n[Start](step0.ts)'
    const repo=fixture(slug,files)
    for(const edge of repo.edges){
      assertAnchor(repo,edge.source,edge.line)
      assertAnchor(repo,edge.target,1)
      links++
    }
    for(const i of [0,1,3,5,6]){
      const probe=investigate(repo,{id:slug+'/step'+i+'.ts',line:2,question:'Follow the indexed call chain'})
      const plan=validateActionPlan(repo,probe.plan)
      actions+=plan.actions.length
      for(const step of probe.steps){
        assertAnchor(repo,step.id,step.line)
        claims.push(step)
      }
    }
  }
  assert(links>=80&&actions>=100&&claims.length>=100)
  assert.equal(claims.slice(0,100).length,100)
  // Semantic truth and author intent require the separate human review packet.
})
