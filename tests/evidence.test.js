import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {
  boardOnly, chapterStatus, cleanContext, compare, handoff, identity, parseHandoff,
  trace, validateAnchor, verifyHandoff
} from '../src/evidence.js'

const hash = text => createHash('sha256').update(text,'utf8').digest('hex')
const files = {'src/math.ts':'export const sum = (a,b) =>\n  a + b','check.ts':'// verify sum'}
const repo = {
  name:'team/project', revision:'6ce553a5b2ac', digest:hash(JSON.stringify(files)),
  commit:'1'.repeat(40), snapshotId:'never export me', files,
  nodes:Object.keys(files).map(id=>({id,hash:hash(files[id])}))
}
const anchor = {id:'src/math.ts',line:2}
const step = {...anchor,caption:'Validate overflow here'}
const book = {type:'handoff',version:2,...identity(repo),steps:[step]}
const layer = '[null,null]'
const canvas = {layer,marks:[{type:'arrow',points:[[0,0],[11,-22]],layer,anchor:anchor.id}],
  pins:[{id:anchor.id,x:50,y:20,layer}]}
const proposal = {...anchor,title:'Bounded sums',alternative:'Throw instead',invariant:'x stays finite',
  scenario:'Large inputs',rollback:'Revert implementation',tests:['check.ts']}
const diff = '--- a/src/math.ts\n+++ b/src/math.ts\n@@ -2 +2 @@\n-  a + b\n+  a + b // ✓\n'
const patch = {id:anchor.id,diff,hash:hash(diff)}
const investigation = {question:'Where to check?',steps:[{...anchor,caption:'Read this line',label:'static'}]}

test('equal selected files never imply the same commit; legacy local notebooks stay readable',()=>{
  assert.deepEqual(identity(repo),{name:repo.name,revision:repo.revision,digest:repo.digest,commit:repo.commit})
  assert.equal(handoff(repo,book)[0].hash,repo.nodes[0].hash)
  for(const commit of [null,undefined,'2'.repeat(40),'HEAD',repo.commit.slice(0,7)]) {
    assert.throws(()=>parseHandoff(repo,{...book,commit}),/commit/i)
  }
  for(const changed of [{digest:hash('other')},{digest:undefined},{revision:'gone'},{name:'elsewhere'}]) {
    assert.throws(()=>parseHandoff(repo,{...book,...changed}))
  }
  const v1 = {type:'handoff',version:1,name:repo.name,revision:repo.revision,steps:[step]}
  assert.throws(()=>handoff(repo,v1),/commit/i)
  assert.deepEqual(handoff({...repo,commit:null},v1),[step])
  assert.throws(()=>handoff({...repo,commit:null},book),/commit/i)
})

test('source anchors and historical status never move an old claim onto new code',()=>{
  for(const bad of [{id:'constructor',line:1},{...anchor,line:0},{...anchor,line:1.5},{...anchor,line:3},null]) {
    assert.equal(validateAnchor(repo,bad),false)
  }
  const old = parseHandoff(repo,book).steps[0]
  assert.throws(()=>parseHandoff(repo,{...book,steps:[{...old,hash:hash('different')}]}),/file version/)
  assert.equal(chapterStatus(repo,old),'File unchanged')
  assert.equal(chapterStatus({...repo,nodes:[{id:old.id,hash:hash('new')}]},old),'Needs review')
  assert.equal(chapterStatus({...repo,files:{}},old),'Removed or moved')
  assert.equal(chapterStatus(repo,step),'Check source')
  for(const bad of [{seconds:1},{seconds:61},{kind:'observed'},{caption:' '},{caption:'a'.repeat(1501)}]) {
    assert.throws(()=>parseHandoff(repo,{...book,steps:[{...step,...bad}]}))
  }
})

test('design-only notebooks are allowed without inventing a chapter; decisions need attribution',()=>{
  const design = parseHandoff(repo,{...book,steps:[],context:{canvas,proposal}})
  assert.equal(design.steps.length,0)
  assert.deepEqual(design.context,{canvas,proposal})
  assert.throws(()=>parseHandoff(repo,{...book,steps:[]}),/chapter/)
  assert.throws(()=>parseHandoff(repo,{...book,brief:{confirmed:true,title:'Guess'}}),/author/)
  const brief = {author:'Reviewer',title:'Check sums',why:'Overflow',next:'Add boundary test',confirmed:true}
  const confirmed = parseHandoff(repo,{...book,steps:[],brief})
  assert.equal(confirmed.brief.confirmed,true)
  assert.equal(confirmed.brief.next,brief.next)
  assert.throws(()=>parseHandoff(repo,{...book,brief:{checks:'password='+'not_a_real_password'}}),/credential/)
})

test('only allowlisted fields survive; save subsets omit source, credentials, model output and patches',()=>{
  const raw = {...book,files,snapshotId:repo.snapshotId,steps:[{...step,body:'SOURCE'}],brief:{debug:'SECRET'},
    context:{canvas:{...canvas,marks:[{...canvas.marks[0],html:'UNTRUSTED'}]},proposal,patch,investigation,
      answer:'MODEL',files,runId:'ID'}}
  const clean = parseHandoff(repo,raw)
  assert.doesNotMatch(JSON.stringify(clean),/never export me|SOURCE|SECRET|UNTRUSTED|MODEL|runId|export const/)
  assert.deepEqual(boardOnly(clean.context),{canvas,proposal})
  raw.context.canvas.marks[0].points[0][0] = 90
  assert.equal(clean.context.canvas.marks[0].points[0][0],0)
  raw.context.canvas.marks[0].points[0][0] = 0
})

test('invalid canvas references, fabricated evidence and out-of-bounds records cannot replay',()=>{
  const mark = canvas.marks[0]
  for(const bad of [{layer:'bogus'},{layer:'["missing",null]'},{layer:'[null,"missing"]'},{type:'script'},
    {points:[[0,1],[Infinity,2]]},{points:[[0,1],[50001,2]]},{points:[[0,1]]},{anchor:'no.ts'},{text:'a'.repeat(101)}]) {
    assert.throws(()=>cleanContext(repo,{canvas:{...canvas,marks:[{...mark,...bad}]}}))
  }
  for(const bad of [
    {canvas:{...canvas,pins:[{id:'unknown',x:4,y:2,layer}]}},
    {canvas:{...canvas,marks:Array(101).fill(mark)}},
    {proposal:{...proposal,tests:['fake.test.js']}},
    {investigation:{...investigation,steps:[{...investigation.steps[0],label:'observed'}]}},
    {investigation:{...investigation,steps:[{...investigation.steps[0],line:4}]}},
    {patch:{...patch,diff:'a'.repeat(125001)}}
  ]) assert.throws(()=>cleanContext(repo,bad))
  const huge = {...mark,points:Array(512).fill([43210.12345,-43210.12345])}
  assert.throws(()=>parseHandoff(repo,{...book,context:{canvas:{...canvas,marks:Array(100).fill(huge)}}}),/512/)
})

test('proposal overlays can only use an existing dependency on the indexed source line',()=>{
  const indexed = {...repo,edges:[{source:anchor.id,target:'check.ts',line:anchor.line}]}
  const plan = {...proposal,operation:'insert',targetId:'check.ts'}
  assert.deepEqual(cleanContext(indexed,{proposal:plan}).proposal,plan)
  assert.throws(()=>cleanContext(repo,{proposal:plan}),/dependency/)
  assert.throws(()=>cleanContext(indexed,{proposal:{...plan,line:1}}),/dependency/)
  assert.throws(()=>cleanContext(indexed,{proposal:{...plan,operation:'modify'}}),/target/)
})

test('reviewed UTF-8 diffs must match their checksum; no patch is executed',async()=>{
  const review = await verifyHandoff(repo,{...book,context:{patch,investigation}})
  assert.deepEqual(review.context,{patch,investigation})
  await assert.rejects(verifyHandoff(repo,{...book,context:{patch:{...patch,diff:diff+'!'}}}),/checksum/)
})

const event = {...anchor,eventId:'a',worker:'0',sequence:1,kind:'write',request:'R1',symbol:'sum',summary:'42'}
const run = {type:'trace',version:1,...identity(repo),origin:'fixture',runId:'A',scenario:'boundary',
  patchHash:'base',harnessHash:'v1',imageDigest:'node',fixtureDigest:'input',adapter:'external',limits:'1s',
  seed:'8',events:[event]}
test('traces retain separate workers, missing evidence and provenance without trusted assertions',()=>{
  const next = trace(repo,{...run,certified:true,events:[{...event,sequence:3,verified:true},
    {...event,eventId:'b',worker:'1',id:'unknown',mapped:true}]})
  assert.equal(next.events[0].missingBefore,2)
  assert.equal(next.events[1].missingBefore,0)
  assert.equal(next.events[1].mapped,false)
  assert.equal(next.certified,undefined)
  assert.equal(next.events[0].verified,undefined)
  assert.equal(next.gap,true)
  assert.throws(()=>trace(repo,{...run,commit:undefined}),/commit/i)
  assert.throws(()=>trace(repo,{...run,events:[event,{...event,eventId:'b'}]}),/sequence/)
  assert.throws(()=>trace(repo,{...run,events:[event,event]}),/duplicate/)
})

test('comparison aligns by request/symbol/kind/occurrence, not global order, and keeps both missing sides',()=>{
  const repeat = {...event,eventId:'b',sequence:2,summary:'43'}
  const other = {...event,eventId:'c',sequence:3,request:'R2'}
  const left = trace(repo,{...run,events:[event,repeat,other]})
  const right = trace(repo,{...run,runId:'B',patchHash:'candidate',events:[
    {...other,sequence:1},{...event,sequence:2},{...repeat,sequence:3,kind:'call'}]})
  const pairs = compare(left,right)
  assert.deepEqual(pairs.map(([a,b])=>[a?.kind,b?.kind]),[['write',undefined],[undefined,'call']])
  for(const key of ['seed','harnessHash','fixtureDigest','imageDigest','adapter','limits','origin','scenario','digest','commit']) {
    assert.throws(()=>compare(left,{...right,[key]:'different'}),new RegExp(key))
  }
  assert.throws(()=>compare(left,left),/distinct/)
})

test('external traces preserve caller-reported timing, span gaps and mode without upgrading trust',()=>{
  const first = {...event,span:'leaf',parent:'missing',offsetMs:10}
  const enriched = trace(repo,{...run,mode:'simulated',redacted:true,events:[first]})
  assert.equal(enriched.events[0].missingParent,true)
  assert.equal(enriched.events[0].offsetMs,10)
  assert.equal(enriched.mode,'simulated')
  assert.throws(()=>compare(enriched,trace(repo,{...run,runId:'B',events:[first]})),/mode/)
  assert.throws(()=>trace(repo,{...run,events:[first,{...event,eventId:'b',sequence:2,offsetMs:8}]}),/offset/)
  assert.throws(()=>trace(repo,{...run,events:[{...event,runId:'different'}]}),/run/)
})

test('concurrent repetitions remain unmatched rather than suggesting a causal order',()=>{
  const events = [event,{...event,worker:'w2',eventId:'b'}]
  const pairs = compare(trace(repo,{...run,events}),trace(repo,{...run,runId:'B',events}))
  assert.equal(pairs.length,4)
  assert(pairs.every(([a,b])=>(a || b).ambiguous && (!a || !b)))
})
