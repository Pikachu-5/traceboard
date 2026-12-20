import test from 'node:test'
import assert from 'node:assert/strict'
import {groundedPlan} from '../server/agentPlans.js'
import {blankOverlay,projectAction,validateActionPlan,frameTargets} from '../src/canvasActions.js'
import {layoutMentorInk,planMentorCue} from '../src/mentorInkLayout.js'

const repo={revision:'v1',digest:'d1',commit:null,nodes:[{id:'http.js'},{id:'store.js'}],files:{'http.js':'save(1)','store.js':'insert(row)'},edges:[]}
const packs=[{key:'E1',id:'store.js',line:1},{key:'E2',id:'http.js',line:1}],steps=[{evidence:'E1',line:1,label:'static',caption:'Insert the new row.'}]
const nodes=[{id:'store.js',x:290,y:145,width:150,height:50},{id:'http.js',x:475,y:145,width:140,height:50}]
const db={type:'drawConcept',id:'E1',shape:'database',text:'Readings store'},service={...db,shape:'service',text:'Query service'}
const note={type:'writeNote',id:'E1',text:'One row per observation.'}
const make=(actions)=>groundedPlan(repo,packs,steps,'How are readings stored?',actions,[])
test('model ink belongs to a reviewed citation; stays separate from source, marks and camera',()=>{
  const plan=make([db,service,note])
  assert.equal(plan.actions[0].id,'store.js')
  const board=plan.actions.reduce(projectAction,blankOverlay())
  assert.equal(board.concepts.length,2);assert.equal(board.writings.length,1)
  const revised=projectAction(board,{...board.writings[0],text:'Updated estimate.'})
  assert.equal(revised.writings.length,1);assert.equal(board.writings[0].text,note.text)
  assert.deepEqual(projectAction(revised,{type:'restore'}),blankOverlay())
  assert.deepEqual(repo.edges,[]);assert.equal(repo.nodes.length,2)
  const diagram=layoutMentorInk(nodes,board)
  assert.equal(diagram.length,3)
  const overlap=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
  for(const m of diagram)assert(![...nodes,...diagram.filter(other=>m!==other)].some(other=>overlap(m,other)))
  const camera=frameTargets({width:740,height:430,nodes:[...nodes,...diagram]},['store.js'])
  for(const m of diagram){
    assert(m.x>=camera.x&&m.y>=camera.y&&m.x+m.width<=camera.x+740/camera.k&&m.y+m.height<=camera.y+430/camera.k)
  }
})
test('unknown shapes, markup, missing citations, raw coordinates and injected content fail closed at both boundaries',()=>{
  for(const a of [{...db,shape:'ellipse'},{...db,shape:'__proto__'},{...db,id:'E2'},{...note,id:'E4'},
      {...db,text:'<svg/>'},{...db,text:'x'.repeat(29)},{...note,text:'x'.repeat(85)},{...db,href:'https://example.org'},
      {...note,text:'one\ntwo'},{...note,text:'javascript:alert(1)'},{...note,text:'https://example.org/x'},
      {...db,text:'order\u2066store'},{...db,x:1},{...db,type:'path',d:'M0 0'}]){
    assert.throws(()=>make([db,a]))
    if(!['E2','E4'].includes(a.id))assert.throws(()=>validateActionPlan(repo,{revision:repo.revision,commit:null,actions:[{...a,id:'store.js'}]}))
  }
  assert.throws(()=>validateActionPlan({...repo,revision:'new'},make([db,note])))
})
test('only grounded short native lesson cues are re-used; explicit writing takes priority',()=>{
  const guide={mentor:true,plan:{actions:[{type:'circle',id:'store.js'}]},cues:['Observed in the code.'],cueSteps:[{id:'store.js',caption:'Observed in the code.'}]}
  assert.equal(planMentorCue(guide,0).text,'Observed in the code.')
  assert.equal(planMentorCue({...guide,mentor:false},0),null)
  assert.equal(planMentorCue({...guide,cues:['<markup>']},0),null)
  assert.equal(planMentorCue({...guide,plan:{actions:[...guide.plan.actions,{...note,id:'store.js'}]}},0),null)
})

