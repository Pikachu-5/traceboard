import test from 'node:test'
import assert from 'node:assert/strict'
import {folder} from '../server/import.js'
import {actionTargets,blankOverlay,canvasViews,frameTargets,projectAction,validateActionPlan} from '../src/canvasActions.js'
import {boardReducer,initialCamera,initBoard,onLayer} from '../src/board.js'
import {cleanContext} from '../src/evidence.js'

const a='src/api.js',b='src/client.js',c='src/db.js',d='docs/about.md'
const repo={...folder({name:'catalog',files:{
  [a]:"import {lookup} from './client.js'\nexport const load=()=>lookup()\n",
  [b]:"import {records} from './db.js'\nexport const lookup=()=>records.length",
  [c]:"export const records=[]",
  [d]:'Documentation'
}}),commit:'7'.repeat(40)}
const plan=(...actions)=>({revision:repo.revision,commit:repo.commit,actions})
const accepted=[
  {type:'focus',id:a},{type:'highlight',ids:[a,b,c]},{type:'dim',ids:[d]},
  {type:'expand',id:b},{type:'collapse'},{type:'trace',ids:[a,b,c]},
  {type:'annotate',id:a,text:'Start with the public API.'},
  {type:'circle',id:b},{type:'connect',source:a,target:c,text:'Proposed direct lookup'},
  {type:'openSource',id:b,line:2},{type:'switchView',view:'sequence'},
  {type:'compare'},{type:'restore'}
]

test('the 13 action types survive a revision-bound replay without sharing mutable objects',()=>{
  const source=plan(...accepted)
  const clean=validateActionPlan(repo,source)
  assert.deepEqual(clean,source)
  const pinned={...source,digest:repo.digest}
  assert.deepEqual(validateActionPlan(repo,pinned),pinned)
  assert.notEqual(clean.actions[0],source.actions[0])
  assert.notEqual(clean.actions[1].ids,source.actions[1].ids)
  for (const view of canvasViews) validateActionPlan(repo,plan({type:'switchView',view}))
  assert.deepEqual(actionTargets(accepted[8]),[a,c])
  // A backwards walk is allowed; it does not reverse the underlying edge.
  validateActionPlan(repo,plan({type:'trace',ids:[c,b,a]}))
  assert.equal(repo.edges[0].source,a)
})

test('reject a whole walkthrough before applying even a valid prefix',()=>{
  const base=plan(accepted[0])
  for (const bad of [null,{},[],{...base,revision:'stale'},{...base,digest:'wrong'},{...base,commit:null},
    {...base,commit:'8'.repeat(40)},{...base,run:'deploy'},plan(),plan(...Array(33).fill(accepted[0]))]) {
    assert.throws(()=>validateActionPlan(repo,bad))
  }
  for (const bad of [null,{}, {type:'constructor'}, {type:'__proto__'},
    {type:'evaluate',text:'anything'}, {type:'focus',id:'made-up.js'},
    {type:'focus',id:a,callback:'run'}, {type:'openSource',id:c,line:0},
    {type:'openSource',id:c,line:1.5},{type:'openSource',id:c,line:2},
    {type:'connect',source:a,target:a},{type:'connect',source:a,target:'imagined'},
    {type:'annotate',id:a,text:' '},{type:'annotate',id:a,text:'a'.repeat(241)},
    {type:'switchView',view:'timeline'}, {type:'highlight',ids:[a,a]},
    {type:'dim',ids:[a,'../../missing']}, {type:'trace',ids:[a,c]},
    {type:'trace',ids:[d,a]}, {type:'trace',ids:[a]}, {type:'trace',ids:[]}, {type:'restore',url:'https://example.invalid'}]) {
    assert.throws(()=>validateActionPlan(repo,plan(accepted[0],bad)))
  }
})

test('a proposal never mutates a repository edge, and overlay rollback leaves human edits untouched',()=>{
  const original=structuredClone(repo.edges)
  const initial=blankOverlay()
  let state=initial
  for (const action of accepted.slice(0,-1)) state=projectAction(state,action)
  assert.equal(state.notes[0].id,a)
  assert.equal(state.connections.length,1)
  assert.deepEqual(state.circles,[b])
  assert.deepEqual(state.trace,[a,b,c])
  assert.deepEqual(initial,blankOverlay())
  assert.deepEqual(projectAction(state,accepted.at(-1)),initial)
  assert.deepEqual(repo.edges,original)
})

test('camera motion has no undo cost; pins and ink survive switching modes and cleaning a handoff',()=>{
  let state=initBoard()
  const act=event=>{state=boardReducer(state,event)}
  const pin={type:'pin',id:a,x:30,y:50,dx:0,dy:0}
  const ink={type:'mark',mark:{type:'pen',anchor:a,points:[[4,8],[20,40]]}}
  act(pin);act(ink)
  act({type:'camera',camera:initialCamera('flow')})
  assert.equal(state.past.length,2)
  assert.equal(state.canvas.pins.filter(x=>onLayer(state.canvas,x)).length,0)
  act(ink);act({...pin,x:70,dx:40})
  assert.equal(state.canvas.pins.length,2)
  assert.deepEqual(state.canvas.marks[0].points[0],[4,8])
  assert.deepEqual(state.canvas.marks[1].points[0],[44,8])
  const clean=cleanContext(repo,{canvas:state.canvas})
  assert.deepEqual(clean.canvas,state.canvas)
  act({type:'reset'})
  assert.equal(state.canvas.marks.length,1)
  assert.equal(state.canvas.pins.length,1)
  act({type:'camera',camera:initialCamera()})
  assert.equal(state.canvas.pins.filter(x=>onLayer(state.canvas,x)).length,1)
})

test('camera framing includes displaced pins and folder members, without inventing missing nodes',()=>{
  const graph={width:700,height:500,nodes:[
    {id:a,x:-100,y:15,width:200,height:60},
    {id:'folder',members:[b,c],x:1600,y:1400,width:200,height:60}
  ]}
  const pose=frameTargets(graph,[a,c])
  assert(pose.x< -100 && pose.y<15)
  assert(pose.x+graph.width/pose.k>1800 && pose.y+graph.height/pose.k>1460)
  assert.equal(frameTargets(graph,['stale']),null)
})
