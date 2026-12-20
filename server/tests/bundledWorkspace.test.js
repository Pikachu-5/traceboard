import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {prepareBundledWorkspace,workspace} from '../import.js'
import {snapshotCache} from '../snapshots.js'

test('the bundled index gives each actor an independent graph and handle while local reads stay fresh',async t=>{
  const previous=process.cwd()
  const root=await mkdtemp(join(tmpdir(),'traceboard-bundle-'))
  t.after(async()=>{
    process.chdir(previous)
    await rm(root,{recursive:true,force:true})
  })
  await mkdir(join(root,'src'))
  const file=join(root,'src','main.js')
  const initial="import './lib.js'\nexport const answer=42"
  await writeFile(file,initial)
  await writeFile(join(root,'src','lib.js'),'export const total=1')
  process.chdir(root)
  const load=await prepareBundledWorkspace()
  const expected=await workspace()
  await writeFile(file,'export const changed=1')
  assert.notEqual((await workspace()).digest,expected.digest)

  const cache=snapshotCache()
  const a=cache.remember('first',load())
  const graph=cache.get('first',a)
  assert.deepEqual(graph,expected)
  graph.files['src/main.js']='private change'
  graph.nodes[0].symbols.length=0
  graph.coverage.selected=0
  graph.edges.length=0
  const b=cache.remember('second',load())
  assert.notEqual(a.snapshotId,b.snapshotId)
  assert.throws(()=>cache.get('first',b),e=>e.code==='SNAPSHOT_EXPIRED')
  assert.deepEqual(cache.get('second',b),expected)
  assert.deepEqual(load(),expected)
})
