import test from 'node:test'
import assert from 'node:assert/strict'
import {folder} from '../server/import.js'
import {canvasViews} from '../src/canvasActions.js'
import {repositoryProfile,projectView,layoutView} from '../src/repoViews.js'
import {place} from '../src/board.js'

const make = files => folder({name:'unknown fixture',files})
const cases = [
  ['web',{'app/page.tsx':"import React from 'react'\nimport Card from './Card'\nexport default ()=><Card/>",'app/Card.tsx':'export default ()=> <article />'}],
  ['web',{'package.json':'{"dependencies":{"next":"latest"}}','pages/index.js':'export const page = 1'}],
  ['api',{'app.py':'from fastapi import FastAPI\nfrom service import get_user\napp=FastAPI()\n@app.get("/users")\ndef users():return get_user()','service.py':'def get_user(): pass'}],
  ['api',{'server.js':"const express = require('express')\nconst app=express()\napp.get('/users', handler)"}],
  ['spring',{'Main.java':'import org.springframework.boot.SpringApplication;\n@SpringBootApplication\nclass Main {}','EntryController.java':'@RestController\nclass EntryController {}','ItemRepository.java':'@Repository\nclass ItemRepository {}'}],
  ['ml',{'train.py':'# training\nimport torch\nfrom model import GPT\noptimizer.step()','model.py':'class Block(nn.Module):\n    def forward(self): pass','sample.py':'from model import GPT\nmodel.generate()','data/prepare.py':'import tiktoken'}],
  ['services',{'services/catalog/main.go':'package main','services/billing/main.go':'package main','compose.yml':'services:\n  catalog:\n    image: catalog\n  billing:\n    image: billing'}],
  ['database',{'schema.sql':'CREATE TABLE users(id int);','get.sql':'SELECT * FROM users;'}],
  ['compiler',{'lexer.cpp':'struct Lexer {};','parser.cpp':'struct Parser {};','emit.cpp':'void emitPTX(){}'}],
  ['game',{'Game.cs':'using UnityEngine;\nclass Game : MonoBehaviour {}','physics.cs':'class Physics {}'}],
  ['monorepo',{'package.json':'{"workspaces":["packages/*"]}','packages/one/package.json':'{"name":"one"}','packages/two/package.json':'{"name":"two"}'}],
  ['structural',{'README.md':'# import torch\nSDL_PollEvent()','thing.py':'# from fastapi import FastAPI\nx=1','tests/dummy.py':'import torch'}]
]

test('presentation adapts to real indexed signals, not names or documentation',()=>{
  for (const [expected,files] of cases) {
    const repo=make(files), profile=repositoryProfile(repo)
    assert.equal(profile.strategy,expected,Object.keys(files).join(', '))
    if (expected!=='structural') assert.ok(profile.evidence.length)
    for (const {id,line} of [...profile.evidence,...profile.stages]) {
      assert.ok(Object.hasOwn(files,id))
      assert.ok(line>=1&&line<=files[id].split('\n').length)
    }
    assert.equal(profile.stages.length,new Set(profile.stages.map(e=>e.label)).size)
    assert.equal(projectView(repo).presentation.strategy,expected)
  }
  const staged=repositoryProfile(make(cases.find(([k])=>k==='ml')[1]))
  assert.ok(staged.stages.some(s=>s.label==='Training'&&s.id==='train.py'))
  assert.ok(staged.stages.some(s=>s.label==='Attention & blocks'&&s.id==='model.py'))
  assert.equal(staged.evidence.find(e=>e.id==='train.py').line,2)
})

test('re-indexing removes lost signals and keeps conflicting monorepo evidence',()=>{
  const first=make({'package.json':'{"dependencies":{"react":"19"}}','index.js':'export const x=0'})
  const after=make({'index.js':first.files['index.js']})
  assert.equal(repositoryProfile(first).strategy,'web')
  assert.equal(repositoryProfile(after).strategy,'structural')
  const mixed=make({'package.json':'{"workspaces":["apps/*"]}','apps/a/index.jsx':"import React from 'react'","apps/b/main.py":'import torch'})
  const result=repositoryProfile(mixed)
  assert.equal(result.strategy,'monorepo')
  assert.deepEqual(result.alternatives.map(a=>a.strategy),['ml','web'])
})

test('SQL links preserve reference lines and reject comments, strings and ambiguous names',()=>{
  const repo=make({
    'users.sql':'CREATE TABLE public.Users(id int);\ncreate table invoices(id int);',
    'receipts.sql':'create TABLE receipts(account integer REFERENCES public.users(id))',
    'query.sql':"-- FROM invoices\n/* FROM invoices\n   JOIN invoices */\nSELECT 'from invoices' as note, *\nFROM public.Users;\n",
    'note.sql':'SELECT $$FROM invoices$$ AS text; SELECT "from invoices";',
    'cte.sql':'WITH invoices as (SELECT 1) SELECT * FROM invoices;',
    'other.sql':'CREATE TABLE invoices(id int);',
    'ambiguous.sql':'SELECT * FROM invoices'
  })
  assert.deepEqual(repo.edges,[
    {source:'query.sql',target:'users.sql',kind:'inferred',line:5},
    {source:'receipts.sql',target:'users.sql',kind:'inferred',line:1}
  ])
  assert.ok(repo.notices.some(msg=>msg.includes('Ambiguous SQL')))
})

const graph=make({
  'index.js':"import './a.js'\nimport './b.js'\n",
  'a.js':"import './store.js'",
  'b.js':'export const b=1',
  'store.js':"import './a.js'",
  'other.js':"import './index.js'",
  'disconnected.js':'export const item=1'
})

test('flow and sequence preserve indexed direction and do not bridge unrelated files',async()=>{
  const path=projectView(graph,{view:'flow',focusId:'index.js'})
  assert.deepEqual(path.nodes.map(n=>n.id),['index.js','a.js','store.js'])
  const reversed=projectView(graph,{view:'flow',targets:['b.js','store.js']})
  assert.deepEqual(reversed.nodes.map(n=>n.id),['b.js','index.js','a.js','store.js'])
  assert.deepEqual(reversed.edges[0],{source:'index.js',target:'b.js',line:2,kind:'import'})
  const sparse=await layoutView(graph,null,null,{view:'sequence',targets:['index.js','b.js','disconnected.js']})
  assert.equal(sparse.links.length,1)
  assert.match(sparse.presentation.description,/gap/)
  assert.match(sparse.links[0].text,/L2/)
  assert.equal(sparse.nodes.length,3)
  assert.ok(sparse.nodes[1].y>sparse.nodes[0].y)
  const anchored=place(sparse,[{id:'index.js',x:487,y:30}])
  assert.ok(anchored.links[0].sections[0].startPoint.x>=487)
})

test('impact includes only direct and two-hop consumers, preserving cycles without duplication',()=>{
  const impact=projectView(graph,{view:'impact',focusId:'store.js'})
  assert.equal(impact.groups.get('store.js'),'Change site')
  assert.equal(impact.groups.get('a.js'),'Direct dependents')
  assert.equal(impact.groups.get('index.js'),'Indirect dependents')
  assert.ok(!impact.groups.has('other.js'))
  assert.equal(impact.nodes.length,3)
  assert.equal(impact.presentation.steps.length,2)
  assert.ok(impact.presentation.steps.every(({id,line})=>graph.edges.some(e=>e.source===id&&e.line===line)))
})

test('compare is a revision-safe overlay, never a fabricated node or a changed base',()=>{
  const prev=JSON.stringify(graph)
  const proposal={id:'index.js',targetId:'b.js',line:2,operation:'insert',alternative:'Cache',revision:graph.revision}
  const project=p=>projectView(graph,{view:'compare',proposal:p})
  const current=project(proposal)
  assert.equal(current.presentation.proposal.alternative,'Cache')
  assert.ok(current.nodes.every(n=>Object.hasOwn(graph.files,n.id)))
  assert.equal(project({...proposal,line:1}).presentation.proposal,null)
  assert.equal(project({...proposal,targetId:'disconnected.js'}).presentation.proposal,null)
  assert.equal(project({...proposal,revision:'obsolete'}).presentation.proposal,null)
  assert.equal(JSON.stringify(graph),prev)
})

test('all six modes render a finite layout on the same snapshot without artificial traces',async()=>{
  const snapshot=JSON.stringify(graph)
  for (const view of canvasViews) {
    const drawn=await layoutView(graph,null,null,{view})
    assert.equal(drawn.presentation.view,view)
    assert.ok(Number.isFinite(drawn.width)&&drawn.width>0&&drawn.height>0)
    assert.ok(drawn.nodes.every(n=>Object.hasOwn(graph.files,n.id)&&Number.isFinite(n.x+n.y)))
    assert.ok(drawn.links.every(link=>graph.edges.some(e=>link.source===e.source&&link.target===e.target&&link.line===e.line)))
    assert.ok(!drawn.presentation.timeline)
  }
  assert.equal(JSON.stringify(graph),snapshot)
  assert.throws(()=>projectView(graph,{view:'runtime'}),/Unsupported/)
})

test('large repository overview stays bounded, gives AI targets priority and expands real folders',async()=>{
  const files=Object.fromEntries(Array.from({length:72},(_,i)=>['lib'+i%3+'/part'+i+'.js','export const value=1']))
  const repo=make(files)
  const targets=repo.nodes.slice(-12).map(n=>n.id)
  for (const view of canvasViews) {
    const p=projectView(repo,{view,targets})
    assert.ok(p.nodes.length<=24)
    for (const id of targets) assert.ok(p.nodes.some(n=>n.id===id),view+': '+id)
  }
  const folders=await layoutView(repo,null,null,{view:'dependencies'})
  assert.deepEqual(folders.nodes.flatMap(n=>n.members).sort(),Object.keys(files).sort())
  const detail=await layoutView(repo,null,'lib1',{view:'dependencies'})
  assert.ok(detail.nodes.every(n=>n.id.startsWith('lib1/')))
})
