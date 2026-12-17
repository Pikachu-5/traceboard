import test from 'node:test'
import assert from 'node:assert/strict'
import {dismissContinuity,quietContinuity,recallPatterns,revisionNotice} from '../src/continuity.js'

const ref={id:'src/cache.js',line:2,hash:'known'}
const repo={name:'sample',revision:'abc',digest:'full-digest',commit:null,nodes:[{id:ref.id,lines:3,hash:ref.hash}],
  delta:[{id:ref.id,kind:'Changed'},{id:'src/old.js',kind:'Deleted'}]}
const entry={origin:'decision',summary:'Cache invalidation after dependency updates',question:'Where is the cache used?',references:[ref]}
const memory={name:repo.name,revision:repo.revision,digest:repo.digest,commit:null,patterns:[entry]}

test('quiet by default and revision notice explains deduplicated observed changes',()=>{
  const quiet=quietContinuity()
  assert.equal(quiet.notes,false);assert.equal(quiet.changes,false)
  const cue=revisionNotice(repo,ref.id)
  assert.equal(cue.total,2);assert.equal(cue.active.id,ref.id)
  assert.match(cue.why,/previous loaded revision/)
  const state=dismissContinuity(dismissContinuity(quiet,cue.key),cue.key)
  assert.deepEqual(state.dismissed,[cue.key])
  assert.equal(revisionNotice({...repo,delta:[]}),null)
})

test('only relevant, current, unchanged cited patterns are recalled',()=>{
  assert.match(recallPatterns(repo,memory,{focus:ref.id})[0].why,/selected a file/)
  assert.match(recallPatterns(repo,memory,{question:'How does cache invalidation work?'})[0].why,/cache/)
  assert.deepEqual(recallPatterns(repo,memory,{question:'Show me the layout'}),[])
  assert.deepEqual(recallPatterns({...repo,commit:'new'},memory,{focus:ref.id}),[])
  assert.deepEqual(recallPatterns({...repo,nodes:[{...repo.nodes[0],hash:'changed'}]},memory,{focus:ref.id}),[])
  assert.deepEqual(recallPatterns(repo,{...memory,patterns:[{...entry,references:[]}]},{focus:ref.id}),[])
})
