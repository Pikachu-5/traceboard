// node tests/bench-local.mjs — local static HTTP benchmark, not a browser or AWS metric.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {performance} from 'node:perf_hooks'

process.env.TRACEBOARD_BEDROCK='0'
process.env.TRACEBOARD_HOSTED='0'
process.env.TRACEBOARD_RUNNER='0'
const {createTraceboardServer}=await import('../server/index.js')
const count=Number(process.argv[2]||96),samples=Number(process.argv[3]||25)
if(!Number.isInteger(count)||count<2||count>1000||!Number.isInteger(samples)||samples<5||samples>40){
  throw Error('Use 2–1,000 synthetic files and 5–40 timed samples.')
}
const safeName=n=>'module'+String(n).padStart(4,'0')
const files=Object.fromEntries(Array.from({length:count},(_,i)=>[
  'src/'+safeName(i)+'.js',
  i===count-1?'export const value = 1\n':
    'import {value as next} from "./'+safeName(i+1)+'.js"\nexport const value = next + 1\n'
]))
const server=createTraceboardServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const endpoint='http://127.0.0.1:'+server.address().port+'/api/'
async function timed(action,body){
  const before=performance.now()
  const response=await fetch(endpoint+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.equal(response.status,200)
  const data=await response.json()
  return [performance.now()-before,data]
}
function quantiles(values){
  const sorted=[...values].sort((a,b)=>a-b)
  return Object.fromEntries([0.5,0.95].map(p=>['p'+Math.round(p*100)+'Ms',Number(sorted[Math.ceil(p*sorted.length)-1].toFixed(2))]))
}
const imports=[],traces=[]
try{
  for(let i=-2;i<samples;i++){
    const [elapsed,repo]=await timed('folder',{name:'Traceboard benchmark',files})
    assert.equal(repo.nodes.length,count)
    const [traced,next]=await timed('investigate',{snapshotId:repo.snapshotId,revision:repo.revision,
      id:'src/'+safeName(0)+'.js',line:1,question:'Follow the value through the indexed modules'})
    assert(next.steps.length>0)
    if(i>=0){imports.push(elapsed);traces.push(traced)}
  }
  console.log(JSON.stringify({mode:'local static, synthetic fixture, loopback HTTP',
    syntheticFiles:count,samples,warmups:2,folderImport:quantiles(imports),sourceTrace:quantiles(traces)},null,2))
} finally {
  await new Promise(resolve=>server.close(resolve))
}
