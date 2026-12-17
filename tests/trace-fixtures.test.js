import test from 'node:test'
import assert from 'node:assert/strict'
import {folder} from '../server/import.js'
import {trace,compare} from '../src/evidence.js'
import {cases,search,shuttle} from './trace-fixtures.js'

const repo=folder(cases)

test('T09: the later search finishes first; a guard prevents the stale write, not the completion',async()=>{
  const base=trace(repo,await search(repo,false)), guarded=trace(repo,await search(repo,true))
  for(const run of [base,guarded]) {
    assert.equal(run.mode,'simulated')
    assert.deepEqual(run.events.filter(e=>e.kind==='call').map(e=>e.request),['A','B'])
    assert.deepEqual(run.events.filter(e=>e.kind==='complete').map(e=>e.request),['B','A'])
  }
  const pairs=compare(base,guarded)
  assert.deepEqual(pairs.map(pair=>pair.map(e=>e.summary)),[
    ['Displayed A','Skipped stale A; showing B'],['FAIL: showing A','PASS: showing B']
  ])
  const write=pairs[0][0]
  assert(write.mapped)
  assert.match(repo.files[write.id].split('\n')[write.line-1],/view\.displayed = query/)
  const other=trace(repo,await search(repo,true,43))
  assert.throws(()=>compare(base,other),/different seed/)
})

test('T10: cancelling promotes the first waiter in either order; missing events never become matches',()=>{
  for(const reverse of [false,true]) {
    const base=trace(repo,shuttle(repo,true,reverse))
    const removed=trace(repo,shuttle(repo,false,reverse,true))
    const first=reverse?'June':'Kai'
    const pairs=compare(base,removed)
    assert.deepEqual(pairs.slice(0,2).map(pair=>pair.map(e=>e.summary)),[
      ['Seat: '+first,'Seat: empty'],
      ['PASS: first arrival '+first+' must board','FAIL: first arrival '+first+' must board']
    ])
    assert.equal(pairs.length,3)
    const [missing,orphan]=pairs[2]
    assert.equal(missing,undefined)
    assert.equal(orphan.mapped,false)
    assert.equal(orphan.missingBefore,1)
    assert.equal(orphan.missingParent,true)
    assert.equal(removed.gap,true)
  }
  assert.throws(()=>compare(trace(repo,shuttle(repo,true)),trace(repo,shuttle(repo,false,true))),/different fixtureDigest/)
})
