import test from 'node:test'
import assert from 'node:assert/strict'
import {folder} from '../server/import.js'
import {decodeSnapshot,encodeSnapshot} from '../server/published.js'
import {parseHandoff,identity} from '../src/evidence.js'
import {currentMemory,emptySession,freshness,referencesFor,replayPlan,summarize,withSession,withoutSession} from '../src/session.js'
import {projectAction,blankOverlay} from '../src/canvasActions.js'

const files={'router.js':"import './db.js'\nexport const route=()=>42\n",'db.js':'// sensitive fixture source\n'}
const repo={...folder({name:'fixture/board',files}),commit:'c'.repeat(40)}
const anchor={id:'router.js',line:2}
const refs=referencesFor(repo,[anchor,anchor,{id:'missing',line:1}])
const plan={revision:repo.revision,commit:repo.commit,actions:[
  {type:'focus',id:anchor.id},{type:'trace',ids:['router.js','db.js']},
  {type:'annotate',id:anchor.id,text:'The selected path'},{type:'openSource',...anchor}
]}
const time='2026-12-17T10:00:00.000Z'
const brief={confirmed:true,confirmedAt:time,author:'Developer',title:'Keep a queue',
  alternatives:'Polling',why:'Avoid duplicate work',references:refs}
const entry={...summarize(repo,{kind:'Model interpretation',question:'Where is the handler?',
  steps:[{...anchor,caption:'RAW MODEL ANSWER'}]},plan),reviewed:true,time}
const session={version:1,entries:[entry],decisions:[brief],cursor:refs[0]}
const layer='[null,null]'
const canvas={layer,camera:{view:'flow',x:10,y:0,k:2},
  marks:[{view:'flow',layer,type:'box',points:[[0,0],[50,40]]}],pins:[{view:'flow',layer,id:anchor.id,x:90,y:12}]}
const base={type:'handoff',version:2,...identity(repo),steps:[],context:{canvas}}

test('reviewed sessions round trip privately with camera, speaker-safe actions, anchors and history',()=>{
  const book=parseHandoff(repo,withSession(base,{...session,audio:'NEVER',entries:[{...entry,raw:'TRANSCRIPT',snapshotId:'SECRET'}]}))
  const {bytes,digest}=encodeSnapshot(repo,book)
  const restored=decodeSnapshot(bytes,{revision:repo.revision,commit:repo.commit,digest,hasNotebook:true})
  assert.deepEqual(restored.notebook,book)
  assert.equal(refs.length,1)
  assert.deepEqual(book.context.canvas,canvas)
  assert.deepEqual(book.session.cursor,refs[0])
  assert.doesNotMatch(JSON.stringify(book),/sensitive fixture|RAW MODEL ANSWER|TRANSCRIPT|SECRET|NEVER/)
  assert.equal(withoutSession(book).session,undefined)
  assert.equal(withSession(book,emptySession()).session,undefined)
  const memory=currentMemory(repo,book)
  assert.equal(memory.decisions.length,1)
  assert.equal(memory.decisions[0].title,'Keep a queue')
  assert.match(memory.summary,/router\.js:2/)
})

test('playback uses only checked action data and stays deterministic, including when no model plan exists',()=>{
  const replay=replayPlan(repo,entry)
  assert.deepEqual(replay,plan)
  replay.actions[1].ids[0]='untrusted'
  const project=()=>replayPlan(repo,entry).actions.reduce(projectAction,blankOverlay())
  assert.deepEqual(project(),project())
  assert.deepEqual(project().trace,['router.js','db.js'])
  assert.deepEqual(replayPlan(repo,{...entry,plan:null}).actions,[{type:'focus',id:anchor.id},{type:'openSource',...anchor}])
  assert.equal(replayPlan(repo,{...entry,references:[],plan:null}),null)
  assert.throws(()=>replayPlan({...repo,commit:'d'.repeat(40)},entry),/revision/)
})

test('stale decisions never enter recall, while historical citations retain file-level freshness',()=>{
  const book=parseHandoff(repo,{...base,brief})
  assert.equal(currentMemory({...repo,commit:'d'.repeat(40)},book),null)
  assert.equal(currentMemory({...repo,digest:'f'.repeat(64)},book),null)
  assert.equal(currentMemory({...repo,name:'other'},book),null)
  assert.equal(currentMemory(repo,{...book,brief:{...brief,confirmed:false}}).decisions.length,0)
  const changed=folder({name:repo.name,files:{...files,'router.js':'// changed'}})
  const same=folder({name:repo.name,files:{...files,'db.js':'// changed'}})
  assert.match(freshness(changed,book.brief),/Needs review/)
  assert.match(freshness(same,book.brief),/unchanged/)
  assert.match(freshness(folder({name:repo.name,files:{'other.js':'// moved'}}),book.brief),/removed/)
})

test('reject invalid camera, fabricated actions, unconfirmed records, credentials, bad anchors and oversized history',()=>{
  for (const invalid of [
    {...session,decisions:[{...brief,confirmed:false}]},{...session,cursor:{...anchor,hash:'a'.repeat(64)}},
    {...session,entries:Array(13).fill(entry)},...[
      {reviewed:false},{time:'not a date'},{references:[{...anchor,line:100}]},{origin:'observed'},
      {summary:'password=not_a_real_password'},{plan:{...plan,actions:[{type:'shell'}]}},
      {plan:{...plan,actions:[{type:'focus',id:'missing.js'}]}},
      {plan:{...plan,actions:[{type:'annotate',id:anchor.id,text:'password=not_a_real_password'}]}}
    ].map(patch=>({...session,entries:[{...entry,...patch}]}))
  ]) assert.throws(()=>parseHandoff(repo,{...base,session:invalid}))
  for(const invalid of [{camera:{...canvas.camera,k:0}},{camera:{...canvas.camera,y:Infinity}},
    {marks:[{...canvas.marks[0],view:'runtime'}]},{pins:[{...canvas.pins[0],view:'runtime'}]}])
    assert.throws(()=>parseHandoff(repo,{...base,context:{canvas:{...canvas,...invalid}}}))
})
