import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {hostedFixture} from './hostedFixture.js'
import {identity,verifyHandoff} from '../../src/evidence.js'

const input={name:'sample/api',files:{'main.js':'export const answer=1\n'}}
const pin=({snapshotId,revision,digest,commit})=>({snapshotId,revision,digest,commit})
const design=repo=>({type:'handoff',version:2,...identity(repo),steps:[],
  context:{canvas:{marks:[],pins:[],layer:'[null,null]'}}})

test('T12/T14: hosted loopback lifecycle isolates source, forks and receipts across verified subjects',{timeout:15_000},async t=>{
  const {post,actors,invalid,cache,objects,messages,deletes,read}=await hostedFixture(t)
  const repo=await post('owner','folder',input)
  const editor=await post('editor','folder',input)
  const other=await post('secondOwner','folder',input)
  const viewer=await post('viewer','folder',input)
  const send=(who,body,status)=>post(who,'walkthrough',body,status)
  const gov=(who,body,status)=>post(who,'governance',body,status)
  const policy=(await gov('owner',{op:'status'})).policy
  const applied=await gov('owner',{op:'policy',approved:true,policy:{...policy,hours:1,models:false}})
  assert.equal(applied.receipt.state,'completed')
  assert.equal((await post('owner','ask',{...pin(repo),consent:true},403)).code,'WORKSPACE_POLICY')
  await post('viewer','save',{...pin(viewer),approved:true},403)
  await post('editor','save',pin(repo),410)
  const save={...pin(repo),notebook:design(repo)}
  const {id}=await post('owner','save',save)
  assert.equal((await post('owner','save',save)).id,id)
  assert.equal(messages.length,1)
  assert.equal(objects.size,1)
  assert.equal((await post('secondOwner','history')).items.length,0)
  const [metadata]=(await post('owner','history')).items
  assert.equal(metadata.id,id)
  const target={id,time:metadata.time}
  await post('secondOwner','restore',target,404)
  await gov('secondOwner',{op:'export-save',...target,approved:true},404)
  await gov('secondOwner',{op:'delete',...target,confirmId:id,approved:true},404)
  assert.equal(deletes.length,0)
  const restored=await post('owner','restore',target)
  assert.deepEqual(restored.files,input.files)
  assert.notEqual(restored.snapshotId,repo.snapshotId)
  assert.deepEqual(restored.notebook.context,save.notebook.context)
  const issue={...pin(restored),op:'issue',notebook:restored.notebook,recipient:actors.editor,
    approved:true,allowFork:true,requestId:randomUUID()}
  const {grant}=await send('owner',issue)
  const access={...pin(editor),id:grant.id,op:'open'}
  // Identical file bytes do not turn an installation-only import into a
  // shareable source. Seed the cache with the protected fixture, not a token.
  const privatePin=actor=>pin(cache.remember(actors[actor],{...repo,connector:'github-app',access:'installation'}))
  const privateOwner=privatePin('owner'),privateEditor=privatePin('editor')
  assert.equal((await post('owner','save',privateOwner,403)).code,'SOURCE_ACCESS')
  assert.equal((await send('owner',{...issue,...privateOwner,requestId:randomUUID()},403)).code,'PRIVATE_SOURCE')
  for(const op of ['open','check','fork']) {
    assert.equal((await send('editor',{...access,...privateEditor,op,approved:true},403)).code,'PRIVATE_SOURCE')
  }
  assert.equal(messages.length,1)
  assert.equal(read('walkthrough#'+actors.owner).length,1)
  const book=(await send('editor',access)).notebook
  assert.deepEqual(await verifyHandoff(editor,book),book)
  assert.equal(book.steps.length,0,'a design-only handoff needs no source chapter')
  await send('secondOwner',{...access,...pin(other)},403)
  await send('editor',{...access,op:'fork',approved:false},403)
  const fork=(await send('editor',{...access,op:'fork',approved:true})).notebook
  fork.brief.title='Changed in independent copy'
  const copy=await post('editor','save',{...pin(editor),notebook:fork})
  assert.notEqual(copy.id,id)
  assert.deepEqual((await send('editor',access)).notebook,book)
  assert.deepEqual((await post('owner','restore',target)).notebook,book)
  const diff='--- a/main.js\n+++ b/main.js\n@@ -1 +1 @@\n-export const answer=1\n+export const answer=2\n'
  const patch={id:'main.js',diff,hash:createHash('sha256').update(diff).digest('hex')}
  const amended={...book,context:{...book.context,patch}}
  const patchGrant=(await send('owner',{...issue,notebook:amended,requestId:randomUUID()})).grant
  const viewPatch={...access,id:patchGrant.id}
  const reviewed=await verifyHandoff(editor,(await send('editor',viewPatch)).notebook)
  assert.equal(reviewed.context.patch.hash,patch.hash)
  assert.equal((await send('editor',{...viewPatch,op:'fork',approved:true})).notebook.context.patch.diff,diff)
  // Removing only the recipient's authorized source must block all hosted reads,
  // even though the sharing grant is still active and its owner is unaffected.
  cache.clear(actors.editor)
  for(const op of ['open','check','fork'])await send('editor',{...viewPatch,op,approved:true},410)
  const newSource=await post('editor','folder',input)
  assert.equal((await send('editor',{...viewPatch,...pin(newSource),op:'check'})).active,true)
  invalid.add('editor')
  await send('editor',{...viewPatch,...pin(newSource)},401)
  invalid.delete('editor')
  const paused=await gov('owner',{op:'policy',approved:true,policy:{...applied.policy,sharing:false}})
  await send('editor',{...viewPatch,...pin(newSource)},403)
  for(const g of [grant,patchGrant])await send('owner',{id:g.id,op:'revoke',approved:true})
  await gov('owner',{op:'policy',approved:true,policy:{...paused.policy,sharing:true}})
  for(const op of ['open','check','fork'])await send('editor',{...viewPatch,...pin(newSource),op,approved:true},403)
  assert.equal(read('walkthrough#'+actors.owner).filter(row=>row.manifest||row.live).length,0)
  const deleted=await gov('owner',{...target,op:'delete',confirmId:id,approved:true})
  assert.equal(deleted.status,'completed')
  assert.equal(deleted.receipt.action,'delete')
  assert.equal(deleted.receipt.saveId,id)
  assert.equal((await gov('owner',{op:'saves'})).items[0].completedAt,deleted.completedAt)
  assert.equal(deletes.length,1)
  await post('owner','save',pin(restored),410)
  await post('owner','restore',target,404)
  await gov('owner',{...target,op:'export-save',approved:true},410)
  assert.equal((await post('editor','restore',{id:copy.id})).notebook.brief.title,fork.brief.title)
  const audit=await gov('owner',{op:'audit'})
  assert(audit.items.some(r=>r.id===deleted.receipt.id&&r.state==='completed'))
  assert(audit.items.some(r=>r.action==='revoke'&&r.state==='completed'))
  assert((await gov('editor',{op:'audit'})).items.some(r=>r.action==='fork'&&r.state==='completed'))
  for(const field of [actors.editor,patch.diff,input.files['main.js'],copy.id])assert(!JSON.stringify(audit).includes(field))
})
