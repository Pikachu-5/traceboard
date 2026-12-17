import test from 'node:test'
import assert from 'node:assert/strict'
import {applyPatch} from 'diff'
import {folder} from '../server/import.js'
import {layout} from '../src/layout.js'
import {boardReducer,emptyCanvas,frame,initBoard,place,recognizeSelection} from '../src/board.js'
import {digest,editPreview,layerName,previewFolder,readFolder,searchFiles,suggestedTests} from '../src/workspace.js'
import {cleanContext} from '../src/evidence.js'
import {evidence} from '../src/investigation.js'

const repo=folder({name:'sample',files:{
  'src/app.js':"import {total} from './orders.js'\r\nexport const bill = items => total(items)\r\n",
  'src/orders.js':'export function total(items) { return items.length }\n',
  'tests/orders.test.js':"import '../src/orders.js'\n",
  'docs/readme.md':'Check this change.'
}})

function file(name,content='hello') {
  const bytes=content instanceof Uint8Array?content:new TextEncoder().encode(content)
  return {webkitRelativePath:'example/'+name,size:bytes.length,arrayBuffer:async()=>bytes.buffer}
}

test('picker excludes unsupported, generated, credential-like and non-text input before upload',async()=>{
  const names=['.env.js','password.json','secret.js','a/passwords.txt','id_rsa.py','private-key.json','lib/.token.js',
    'out/start.js','node_modules/a.js','obj/data.css','pnpm-lock.yaml','app.min.js','x/../stray.js','c:/temp.js',
    'model.bin','Dockerfile','go.mod','Makefile','README','src/data.csproj','src/install.js']
  const preview=previewFolder([...names.map(n=>file(n)),file('large.js','a'.repeat(180001)),
    file('null.txt','a\0b'),file('bad.txt',new Uint8Array([0xff])),file('lfs.txt','version https://git-lfs.github.com/spec/v1')])
  const {body,omitted}=await readFolder(preview,preview.items,new AbortController().signal,()=>{})
  assert.deepEqual(Object.keys(body.files).sort(),['Dockerfile','Makefile','README','go.mod','src/data.csproj','src/install.js'])
  assert.equal(omitted,preview.total-6)
  assert.deepEqual(Object.keys(folder(body).files).sort(),Object.keys(body.files).sort())
})

test('cancelled and over-budget selections do not read further files',async()=>{
  const a=previewFolder([file('a.js')])
  const c=new AbortController()
  c.abort()
  await assert.rejects(readFolder(a,a.items,c.signal,()=>{}),{name:'AbortError'})
  await assert.rejects(readFolder(a,Array(1501).fill(a.items[0]),new AbortController().signal,()=>{}),/1,500/)
})

test('search supports path, symbol, language and source line filters',()=>{
  assert.equal(searchFiles(repo,'total','JavaScript','symbol')[0].id,'src/orders.js')
  assert.equal(searchFiles(repo,'bill','','code')[0].line,2)
  assert.equal(searchFiles(repo,'readme','','path')[0].id,'docs/readme.md')
  assert.equal(searchFiles(repo,'total','Markdown','symbol').length,0)
  assert.equal(suggestedTests(repo,'src/orders.js')[0],'tests/orders.test.js')
})

test('review packs include selected targets but exclude likely credentials',()=>{
  const sample=folder({name:'mixed',files:{'main.js':'hello','lib.js':'plain','unsafe.js':"const token='Bearer abcdefghijklmnopqrstuvwxyz'"}})
  const packs=evidence(sample,'main.js',1,'token',['lib.js','unsafe.js'])
  assert.deepEqual(packs.map(p=>p.id),['main.js','lib.js'])
  assert(!JSON.stringify(packs).includes('Bearer'))
})

test('reversible edits preserve CRLF and hash the exact diff without changing indexed text',async()=>{
  const id='src/app.js',original=repo.files[id]
  const preview=editPreview(repo,id,original.replace(/\r\n/g,'\n')+'// Check arguments\n')
  assert.equal(preview.after,original+'// Check arguments\r\n')
  assert.equal(applyPatch(original,preview.diff),preview.after)
  assert.equal(repo.files[id],original)
  assert.equal(preview.added,1)
  assert.equal(preview.removed,0)
  assert.match(await digest(preview.diff),/^[0-9a-f]{64}$/)
  assert.equal(editPreview(repo,id,original).diff,'')
  assert.match(editPreview(repo,'../file.js','changed').issue,/safe/)
})

test('drawing with anchored labels, movement, reset, undo and redo stays layer specific',()=>{
  const id='src/app.js'
  let state=initBoard()
  const act=action=>{state=boardReducer(state,action)}
  act({type:'mark',mark:{type:'label',text:'in',points:[[20,22]],anchor:id}})
  act({type:'pin',id,x:40,y:32,dx:20,dy:10})
  assert.deepEqual(state.canvas.marks[0].points,[[40,32]])
  act({type:'undo'})
  assert.deepEqual(state.canvas.marks[0].points,[[20,22]])
  act({type:'redo'})
  act({type:'layer',layer:layerName(id)})
  act({type:'mark',mark:{type:'arrow',points:[[10,10],[20,20]]}})
  act({type:'reset'})
  assert.equal(state.canvas.marks.length,1)
  assert.equal(state.canvas.pins.length,1)
  assert.deepEqual(cleanContext(repo,{canvas:state.canvas}).canvas,state.canvas)
  act({type:'restore',canvas:emptyCanvas()})
  assert.equal(state.past.length,0)
})

test('lasso selects boxes and resolves the correct cited edge when only a wire is circled',()=>{
  const nodes=[{id:'left',x:0,y:0,width:20,height:20},{id:'right',x:140,y:0,width:20,height:20}]
  const edge={source:'left',target:'right',line:5,offset:{x:20,y:10},sections:[{startPoint:{x:0,y:0},endPoint:{x:120,y:0}}]}
  const box=recognizeSelection(nodes,[edge],[[-2,-2],[22,22]],'box')
  assert.deepEqual(box.targets,['left'])
  const selected=recognizeSelection(nodes,[edge],[[65,0],[85,0],[85,20],[65,20],[65,0]],'lasso')
  assert.equal(selected.edge.line,5)
  assert.deepEqual(selected.targets,['left','right'])
})

test('a mark touching adjacent wires returns choices without guessing from drawing order',()=>{
  const edge=(target,y)=>({source:'input',target,line:y,offset:{x:0,y:0},
    sections:[{startPoint:{x:0,y},endPoint:{x:100,y}}]})
  const first=edge('one',1),second=edge('two',4),other=edge('far',40)
  for(const wires of [[first,other,second],[second,first,other]]) {
    const selected=recognizeSelection([],wires,[[40,-5],[60,12]],'box')
    assert.equal(selected.edge,null)
    assert.deepEqual(selected.choices.map(e=>e.target).sort(),['one','two'])
  }
})

test('pinning a node reroutes incident links and the fit frame includes moved nodes and marks',async()=>{
  const graph=await layout(repo)
  const pin={id:'src/orders.js',x:5000,y:4000}
  const moved=place(graph,[pin])
  const link=moved.links.find(e=>e.target===pin.id)
  assert(link.sections[0].endPoint.x>=pin.x)
  assert.notEqual(graph.nodes.find(n=>n.id===pin.id).x,pin.x)
  const dimensions=frame(moved,[{type:'pen',points:[[-300,-200]]}])
  assert(dimensions.x<=-300&&dimensions.y<=-200)
  assert(dimensions.width>=5300&&dimensions.height>=4200)
})
