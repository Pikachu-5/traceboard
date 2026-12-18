import test from 'node:test'
import assert from 'node:assert/strict'
import {checkedFacts,compatibleFacts,entryAnchor,loadLearning,mergeFacts,saveLearning} from '../src/repoLearning.js'
import {approvedBody,approvalSignature,readHandoff,reportPacks} from '../src/nativeTurnData.js'
const repo={hosted:false,digest:'abc',snapshotId:'session',revision:'r1',commit:null,name:'Example',files:{'src/main.js':'import x from "./f.js"\nx()','src/f.js':'export default () => 2'},nodes:[{id:'src/f.js'},{id:'src/main.js'}],edges:[{source:'src/main.js',target:'src/f.js',line:1}]}
const fact={text:'Main imports the helper.',id:'src/main.js',line:1}
const packs=reportPacks(repo,[{status:'done',steps:[fact]}],[],null)
test('memory requires Bedrock, a matching immutable pin, approved lines and a static citation; strips extra content',()=>{
  const base={provenance:{provider:'bedrock'},revision:'r1',digest:'abc',commit:null,learningFacts:[{...fact,rawTranscript:'never store this'}, {...fact,line:2}, {...fact,text:'Reach alice@example.com'}]}
  assert.deepEqual(checkedFacts(repo,base,packs,[{...fact,label:'static'}]),[fact])
  for(const extra of [{provenance:{provider:'index'}},{digest:'different'}])assert.deepEqual(checkedFacts(repo,{...base,...extra},packs,[{...fact,label:'static'}]),[])
  assert.deepEqual(checkedFacts(repo,base,packs,[{...fact,label:'hypothesis'}]),[])
})
test('browser memory stays scoped to exact project/revision; hosted sources and corrupt storage fail closed',()=>{
  const m=new Map(),store={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)}
  assert(saveLearning(repo,{enabled:true,facts:[fact]},store))
  assert.deepEqual(loadLearning({...repo,snapshotId:'new tab'},store).facts,[fact])
  for(const r of [{...repo,revision:'other'},{...repo,hosted:true},{...repo,name:'other'}])assert.deepEqual(loadLearning(r,store).facts,[])
  assert.equal(saveLearning({...repo,hosted:true},{enabled:true,facts:[fact]},store),false)
  assert(saveLearning(repo,{enabled:false,facts:[fact]},store));assert.deepEqual(loadLearning(repo,store),{enabled:false,facts:[]})
  assert.equal(saveLearning(repo,{enabled:true,facts:[]},{getItem:()=>null,setItem(){throw Error('quota')}}),false)
  assert.equal(mergeFacts([],Array.from({length:25},(_,i)=>({...fact,text:'Fact '+i}))).length,16)
})
test('exact approval excludes implicit memory/history; no duplicate remembered anchors sent back',()=>{
  const r={question:'Explain',packs,history:[{role:'user',text:'private question'}],facts:[fact],focus:null,selection:[],includeLinks:false}
  assert.deepEqual(compatibleFacts([fact,{...fact,text:'Refined observation.'}],packs),[{...fact,text:'Refined observation.'}])
  assert.equal(approvedBody(repo,r).learningContext,undefined)
  assert.deepEqual(approvedBody(repo,{...r,includeLearning:true}).learningContext,[fact])
  assert.equal(approvedBody(repo,{...r,includeLearning:true}).history,undefined)
  assert.notEqual(approvalSignature(repo,r),approvalSignature(repo,{...r,selection:[fact.id]}))
  assert.deepEqual(entryAnchor(repo),{id:'src/main.js',line:1,neighbors:['src/f.js']})
})
test('handoff is a Bedrock report, not template prose or unreviewed citations',()=>{
  const doc={title:'Start in main',sections:[{heading:'Start here',items:[{text:fact.text,citations:[{id:fact.id,line:1}]}]}]}
  const wire={provenance:{provider:'bedrock'},revision:'r1',digest:'abc',commit:null,handoff:doc}
  assert.equal(readHandoff(repo,wire,packs),doc)
  assert.throws(()=>readHandoff(repo,{...wire,provenance:{provider:'index'}},packs))
  assert.throws(()=>readHandoff(repo,wire,[]))
  assert.deepEqual(reportPacks(repo,[],[],null),[])
})
