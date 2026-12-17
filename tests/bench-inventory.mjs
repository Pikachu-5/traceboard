// Run manually: node tests/bench-inventory.mjs [--paths=50000]
// Synthetic metadata only; never selects a real folder, reads file contents,
// loads an application server or contacts a provider.
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {inventoryFolder,reviewPage} from '../src/inventory.js'

const arg=process.argv[2]||'--paths=50000'
if (!/^--paths=\d+$/.test(arg)) throw Error('Expected --paths=N')
const count=Number(arg.slice(8))
if (!Number.isSafeInteger(count)||count<1024||count>100000) throw Error('Use 1,024 to 100,000 paths.')
let reads=0
const files=Array.from({length:count},(_,i)=>{
  const n=count-i
  return {size:80+(n%200),arrayBuffer(){reads++;throw Error('Unexpected file content access')},
    webkitRelativePath:'benchmark/'+(n%37===0?'.git/':n%13===0?'dist/':'package-'+(n%200)+'/src/')+
      'module-'+n+(n%29===0?'.png':'.js')}
})
const cpu=process.cpuUsage(),heap=process.memoryUsage().heapUsed
const start=performance.now()
let last=start,longest=0,yields=0
const result=await inventoryFolder(files,{yieldControl:async()=>{
  longest=Math.max(longest,performance.now()-last)
  yields++
  await new Promise(resolve=>setImmediate(resolve))
  last=performance.now()
}})
const done=performance.now()
longest=Math.max(longest,done-last)
assert.equal(result.items.length+result.reasons.reduce((sum,[,n])=>sum+n,0),count)
const pages=reviewPage(result.items,0).pages
let visited=0,previous=null
for (let index=0;index<pages;index++) {
  const {items}=reviewPage(result.items,index)
  assert.ok(items.length>0&&items.length<=200)
  for (const item of items) {
    if (previous!==null) assert.ok(previous.localeCompare(item.id)<0)
    previous=item.id;visited++
  }
}
assert.equal(visited,result.items.length)
const controller=new AbortController(),cancelStart=performance.now()
let canceledAt=0,reviewed=0
await assert.rejects(inventoryFolder(files,{signal:controller.signal,
  progress:({done})=>{reviewed=done},
  yieldControl:async()=>{canceledAt=performance.now();controller.abort()}
}),{name:'AbortError'})
const stopped=performance.now()
assert.ok(canceledAt>=cancelStart && reviewed>0 && reviewed<count)
assert.equal(reads,0)
const round=ms=>Math.round(ms*100)/100
console.log(JSON.stringify({
  scope:'synthetic folder metadata; excludes file bytes, DOM, server, cloud, inference and index construction',
  runtime:process.version,platform:process.platform,paths:count,eligible:result.items.length,
  excluded:Object.fromEntries(result.reasons),reviewPages:pages,visited,contentReads:reads,
  inventoryMs:round(done-start),longestMeasuredSliceMs:round(longest),cooperativeYields:yields,
  canceledAtPath:reviewed,abortResponseMs:round(stopped-canceledAt),
  cpuMicrosecondsIncludingAssertions:process.cpuUsage(cpu),heapDeltaBytes:process.memoryUsage().heapUsed-heap
},null,2))
