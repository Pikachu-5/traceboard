import test from 'node:test'
import assert from 'node:assert/strict'
import {compare} from '../src/micro/rewrite.js'
import {tokenAt,fileToken,mentionedFiles} from '../src/micro/mentions.js'
import {starterPlan} from '../src/nativeTurnData.js'
import {neighborhoodLayout} from '../src/neighborhood.js'
import {layoutView} from '../src/repoViews.js'
import {folder} from '../server/import.js'
import {place,recognizeSelection} from '../src/board.js'

test('word review preserves whitespace, unicode, deletions and large literal replacements',()=>{
  for(const [original,suggestion] of [
    ['const n = 1\r\nconst m = 2\r\n','const amount = 1\r\nconst m = 3\r\n'],
    ['\tvalue','    value'],['x',''],['','ñ 🙂'],['same','same'],
    ['x=>x+1','(amount) => amount * 10'],['foo '.repeat(3000),'bar '.repeat(3000)]
  ]){
    const {parts,count}=compare(original,suggestion)
    assert.equal(parts.map(p=>p.before).join(''),original)
    assert.equal(parts.map(p=>p.after).join(''),suggestion)
    assert.deepEqual(parts.filter(p=>p.id>=0).map(p=>p.id),Array.from({length:count},(_,i)=>i))
  }
})

test('the neighborhood keeps cross-links, source lines, and link selection after pinning',async()=>{
  const repo=folder({name:'example',files:{
    'index.js':"import './lib.js'\nimport './b.js'",
    'lib.js':"import './b.js'",'b.js':'export const x=1',
    'test.js':"import './index.js'",'test2.js':"import './index.js'"
  }})
  const graph=await layoutView(repo,'index.js',null)
  assert.equal(graph.nodes.find(n=>n.kind==='hub').id,'index.js')
  assert.equal(graph.links.filter(e=>e.secondary).length,1)
  assert.equal(graph.links.length,repo.edges.length)
  for(const e of graph.links){
    assert(repo.edges.some(original=>original.source===e.source&&original.target===e.target&&original.line===e.line))
  }
  for(const n of graph.nodes){
    assert(n.x>=0&&n.x+n.width<=graph.width&&n.y>=0&&n.y+n.height<=graph.height)
    assert(!graph.nodes.some(m=>m!==n&&m.x<n.x+n.width&&m.x+m.width>n.x&&m.y<n.y+n.height&&m.y+m.height>n.y))
  }
  const moved=place(graph,[{id:'index.js',x:240,y:390}])
  const edge=moved.links.find(e=>e.target==='lib.js')
  const [{startPoint:a,endPoint:b}]=edge.sections
  const x=(a.x+b.x)/2,y=(a.y+b.y)/2
  const hit=recognizeSelection(moved.nodes,[edge],[[x-4,y-4],[x+4,y+4]],'box')
  assert.equal(hit.edge.source,'index.js')
  assert.equal(hit.edge.line,1)
})

test('a requested second hop falls back to the general layout',()=>{
  const nodes=['hub','a','b','c'].map(id=>({id}))
  const edges=[{source:'hub',target:'a'},{source:'hub',target:'b'},{source:'b',target:'c'}]
  assert.equal(neighborhoodLayout({nodes,edges,presentation:{view:'architecture'}},'hub'),null)
})
test('mentions retain quoted paths, ignore missing files and keep the order of unique references',()=>{
  const ids=['src/main.js','ui/New Tab.jsx','docs/a"b.md','tests/@v2.js','test.bundle.js']
  const files=Object.fromEntries(ids.map(id=>[id,'']))
  const text=ids.map(fileToken).join(' ')+' @src/main.js @does-not-exist @__proto__ @toString'
  assert.deepEqual(mentionedFiles(text,files),ids)
  assert.deepEqual(mentionedFiles('Read @src/main.js, then @test.bundle.js?',files),['src/main.js','test.bundle.js'])
  assert.deepEqual(mentionedFiles('name@src/main.js @"broken',files),[])
  assert.equal(tokenAt('foo@src',7),null)
  assert.equal(tokenAt('/src/index',10),null)
  assert.deepEqual(tokenAt('Show @SRC/ma next',12),{kind:'at',query:'src/ma',start:5,end:12})
  assert.deepEqual(tokenAt('How\n/Tr',7),{kind:'slash',query:'tr',start:4,end:7})
})

test('the starter walkthrough uses direct indexed connections in either direction',()=>{
  const repo=folder({name:'example',files:{
    'index.js':"import './lib.js'",'lib.js':'export const x=1','extra.js':'export const y=2'
  }})
  const first={id:'index.js',line:1}
  const plan=starterPlan(repo,first,'lib.js')
  assert.equal(plan.revision,repo.revision)
  assert.deepEqual(plan.actions.map(a=>a.type),['highlight','trace','highlight'])
  assert.deepEqual(plan.actions[1].ids,['index.js','lib.js'])
  assert.deepEqual(starterPlan(repo,{id:'lib.js'},'index.js').actions[1].ids,['lib.js','index.js'])
  assert.equal(starterPlan(repo,first).actions[0].type,'focus')
  assert.throws(()=>starterPlan(repo,first,'extra.js'),/missing repository link/)
  assert.throws(()=>starterPlan(repo,first,'absent.js'),/distinct indexed files/)
})

test('portrait and wide maps preserve direction and leave file cards separate on both sides',()=>{
  for(const view of ['architecture','impact','compare']){
    for(const compact of [false,true]){
      const ids=Array.from({length:11},(_,i)=>'file'+i+'.js')
      const nodes=['main.js',...ids].map(id=>({id}))
      const edges=ids.map((id,i)=>view==='architecture'&&i%2===0?
        {source:'main.js',target:id,line:i+1}:{source:id,target:'main.js',line:i+1})
      const graph=neighborhoodLayout({nodes,edges,groups:new Map(),presentation:{view,anchor:'main.js'}},'main.js',compact)
      assert.equal(graph.links.length,11)
      const contains=(n,p)=>p.x>=n.x&&p.x<=n.x+n.width&&p.y>=n.y&&p.y<=n.y+n.height
      const byId=id=>graph.nodes.find(n=>n.id===id)
      for(const e of graph.links){
        assert(contains(byId(e.source),e.sections[0].startPoint))
        assert(contains(byId(e.target),e.sections[0].endPoint))
      }
      for(const n of graph.nodes){
        assert(n.x>=0&&n.x+n.width<=graph.width&&n.y>=0&&n.y+n.height<=graph.height)
        assert(!graph.nodes.some(m=>m!==n&&m.x<n.x+n.width&&m.x+m.width>n.x&&m.y<n.y+n.height&&m.y+m.height>n.y))
      }
    }
  }
})
