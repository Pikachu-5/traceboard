// Manual synthetic scale gate. Reads no real repo and never starts Docker or AWS.
import {once} from 'node:events'
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'

const count=Number(process.argv[2]||480)
const clients=Number(process.argv[3]||4)
const waves=Number(process.argv[4]||10)
if(!Number.isInteger(count)||count<2||count>1500||!Number.isInteger(clients)||clients<1||clients>8||
   !Number.isInteger(waves)||waves<1||clients*waves>48) {
  throw Error('Usage: node tests/bench-scale.mjs <files 2..1500> <clients 1..8> <waves>, max 48 client turns.')
}
Object.assign(process.env,{
  TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',TRACEBOARD_RUNNER:'0',
  TRACEBOARD_FIXTURES:'0',TRACEBOARD_GOVERNANCE:'0',AWS_EC2_METADATA_DISABLED:'true'
})
const {createTraceboardServer}=await import('../server/index.js')
const server=createTraceboardServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const endpoint='http://127.0.0.1:'+server.address().port+'/api/'
const path=i=>'packages/p'+String(i%20).padStart(2,'0')+'/m'+String(i).padStart(4,'0')+'.js'
const source=Object.fromEntries(Array.from({length:count},(_,i)=>[
  path(i),i===count-1?'export const value = 1\n':"import {value as next} from '../"+path(i+1).split('/').slice(1).join('/')+"'\nexport const value = next + 1\n"
]))
const stats={import:[],trace:[],turn:[]},failed=Object.create(null)
function summary(values) {
  if(!values.length)return {samples:0,p50Ms:null,p95Ms:null}
  const sorted=[...values].sort((a,b)=>a-b)
  const q=p=>Number(sorted[Math.ceil(p*sorted.length)-1].toFixed(2))
  return {samples:values.length,p50Ms:q(.5),p95Ms:q(.95)}
}
async function call(path,body,label) {
  const start=performance.now()
  const response=await fetch(endpoint+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(30_000)})
  const data=await response.json()
  if(!response.ok)throw new Error(label+':'+response.status+':'+String(data.code||'UNKNOWN'))
  stats[label].push(performance.now()-start)
  return data
}
const start=performance.now()
try {
  for(let wave=0;wave<waves;wave++){
    const batches=Array.from({length:clients},(_,i)=>(async()=>{
      const turn=performance.now()
      const repo=await call('folder',{name:'synthetic-'+wave+'-'+i,files:source},'import')
      assert.equal(repo.nodes.length,count,'Index reported partial scope')
      const traced=await call('investigate',{snapshotId:repo.snapshotId,revision:repo.revision,
        id:path(0),line:1,question:'Follow the dependency chain of the indexed modules'},'trace')
      assert(traced.steps?.length,'No source evidence returned')
      stats.turn.push(performance.now()-turn)
    })())
    for(const result of await Promise.allSettled(batches)){
      if(result.status==='rejected') {
        const name=String(result.reason?.message||'UNKNOWN').slice(0,140)
        failed[name]=(failed[name]||0)+1
      }
    }
  }
  const elapsed=(performance.now()-start)/1000
  console.log(JSON.stringify({
    mode:'synthetic single-process loopback, reviewed source text only',
    files:count,concurrentClients:clients,waves,attemptedTurns:clients*waves,
    successfulTurns:stats.turn.length,observedSuccessfulTurnsPerSec:Number((stats.turn.length/elapsed).toFixed(2)),
    elapsedSec:Number(elapsed.toFixed(2)),failed,
    import:summary(stats.import),trace:summary(stats.trace),successfulTurn:summary(stats.turn),
    excludes:['provider network','cloud','browser paint','inference','code execution']
  },null,2))
  if(Object.keys(failed).length)process.exitCode=1
}finally{await new Promise(resolve=>server.close(resolve))}
