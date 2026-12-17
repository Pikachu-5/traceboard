// Offline planning arithmetic. These are editable assumptions, not a
// live price lookup, bill, spending cap or entitlement check.
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

export const examplePlan = {
  name:'72-hour low-traffic scenario',
  basis:'Recorded Sydney and US reference assumptions in infra/README.md and server/modelGate.js; allowances are not quoted rates.',
  targetUsd:15,ceilingUsd:25,
  lines:[
    {name:'Fargate CPU',quantity:36,unit:'vCPU-hours',usdPerUnit:0.04856},
    {name:'Fargate memory',quantity:72,unit:'GiB-hours',usdPerUnit:0.00532},
    {name:'Internal load balancer',quantity:72,unit:'hours',usdPerUnit:0.0252},
    {name:'Public task IPv4',quantity:72,unit:'hours',usdPerUnit:0.005},
    {name:'Load balancer traffic',quantity:72,unit:'LCU-hours',usdPerUnit:0.008},
    {name:'Ergo input',quantity:0.30,unit:'million tokens',usdPerUnit:1},
    {name:'Ergo output',quantity:0.06,unit:'million tokens',usdPerUnit:3},
    {name:'Nova Lite input',quantity:0.04,unit:'million tokens',usdPerUnit:0.30},
    {name:'Nova Lite output',quantity:0.012,unit:'million tokens',usdPerUnit:2.5},
    {name:'Sonic speech input',quantity:50,unit:'thousand audio tokens',usdPerUnit:0.003},
    {name:'Sonic speech output',quantity:50,unit:'thousand audio tokens',usdPerUnit:0.012},
    {name:'Unpriced voice text, storage, logs, egress and build reserve',quantity:1,unit:'allowance',usdPerUnit:2},
    {name:'Optional fixture jobs reserve',quantity:1,unit:'allowance',usdPerUnit:1},
    {name:'Contingency reserve',quantity:1,unit:'allowance',usdPerUnit:2}
  ]
}
const bounded=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1_000_000_000
const round=value=>Math.round(value*10000)/10000
export function estimate(plan) {
  if(!plan||typeof plan.basis!=='string'||!plan.basis.trim()||!bounded(plan.targetUsd)||
    !bounded(plan.ceilingUsd)||plan.targetUsd<=0||plan.ceilingUsd<plan.targetUsd||
    !Array.isArray(plan.lines)||!plan.lines.length||plan.lines.length>100)
    throw Error('Provide recorded billing assumptions, a target, a ceiling and up to 100 line items.')
  const lines=plan.lines.map(line=>{
    if(!line||typeof line.name!=='string'||!line.name.trim()||typeof line.unit!=='string'||!line.unit.trim()||
      !bounded(line.quantity)||!bounded(line.usdPerUnit))throw Error('Invalid usage or price assumption.')
    return {...line,estimatedUsd:round(line.quantity*line.usdPerUnit)}
  })
  const grossUsd=round(lines.reduce((sum,line)=>sum+line.estimatedUsd,0))
  const decision=grossUsd>plan.ceilingUsd?'STOP: over planning ceiling':
    grossUsd>=plan.targetUsd?'PAUSE: reduce optional work before running':'Within modeled target only'
  return {name:plan.name,basis:plan.basis,lines,grossUsd,targetUsd:plan.targetUsd,ceilingUsd:plan.ceilingUsd,decision,
    note:'Before credits or taxes. Reprice, confirm quotas and account-wide spend, and verify actual usage manually.'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const plan=process.argv[2]?JSON.parse((await readFile(process.argv[2],'utf8')).replace(/^\uFEFF/,'')):examplePlan
    console.log(JSON.stringify(estimate(plan),null,2))
  } catch(error) {
    console.error(error.message)
    process.exitCode=1
  }
}
