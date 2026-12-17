import {restore,resetPublications} from './cloud.js'
import {ApiError,requireValue} from './errors.js'
import {audit,auditPage,epoch,isId,lifetime,one,outcome,ownedSave,page,purge,schedule,statusOf,write} from './governanceStore.js'

// The authenticated Cognito subject is the only workspace selector. Clients
// cannot nominate another member, alter their deployment role, or supply keys.
export const governanceEnabled=process.env.TRACEBOARD_HOSTED==='1'&&process.env.TRACEBOARD_GOVERNANCE==='1'
const roles=['owner','editor','approver','viewer']
const durations=[1,6,24,48,72]
const switches=['models','sharing','runs','sync','exports']
const options=()=>({hours:24,version:0,...Object.fromEntries(switches.map(k=>[k,true]))})
const policyKey=user=>'governance#'+user
const roleError=()=>new ApiError('This action is disabled by your workspace policy.',403,'WORKSPACE_POLICY')
function roleFor(user) {
  const raw=process.env.TRACEBOARD_WORKSPACE_ROLES
  // Only governed deployments reach this branch. A missing mapping grants
  // no write access unless an operator explicitly set a different fallback.
  let role=process.env.TRACEBOARD_WORKSPACE_ROLE||'viewer'
  if(raw) {
    let users
    try{users=JSON.parse(raw)}catch{throw roleError()}
    if(!users||typeof users!=='object'||Array.isArray(users))throw roleError()
    if(Object.hasOwn(users,user))role=users[user]
  }
  if(!roles.includes(role))throw roleError()
  return role
}
const runsEnabled=()=>process.env.TRACEBOARD_RUN_APPROVER==='1'
function permissions(role,p) {
  const editor=role!=='viewer',owner=role==='owner'
  return {manage:owner,save:editor,models:editor&&p.models,sharing:owner&&p.sharing,
    live:editor&&p.sharing,runs:(owner||role==='approver')&&p.runs&&runsEnabled(),
    sync:editor&&p.sync,exports:editor&&p.exports}
}
function validPolicy(p) {
  return durations.includes(p.hours)&&Number.isSafeInteger(p.version)&&p.version>=0&&
    switches.every(k=>typeof p[k]==='boolean')
}
async function policyFor(user,signal) {
  if(!isId(user)||epoch()>=lifetime)throw roleError()
  const role=roleFor(user)
  const row=await one(policyKey(user),'policy',signal)
  const policy=row?{hours:Number(row.hours?.N),version:Number(row.version?.N),
    ...Object.fromEntries(switches.map(k=>[k,row[k]?.BOOL]))}:options()
  if(!validPolicy(policy))throw roleError()
  return {role,policy,can:permissions(role,policy)}
}
export const sharingAllowed=async(owner,signal)=>!governanceEnabled||(await policyFor(owner,signal)).can.sharing

const routes={
  '/api/save':['save','save'],'/api/restore':['restore',null],
  '/api/ask':['ask','models'],'/api/patch':['patch','models'],'/api/sketch':['sketch','models'],
  '/api/narrate':['voice','models'],'/api/voice':['voice','models'],'/api/agent':['agent','models'],
  '/api/experiment/run':['run','runs'],'/api/experiment/review':[null,'save']
}
function operation(path,{op}={}) {
  if(path==='/api/walkthrough') {
    if(op==='issue')return ['share','sharing']
    if(op==='revoke')return ['revoke',null]
    if(op==='fork')return ['fork','save']
  }
  if(path==='/api/sync') {
    if(op==='unsubscribe')return ['unsubscribe',null]
    if(op==='subscribe'||op==='check')return [op==='check'?'sync':'subscribe','sync']
  }
  if(path==='/api/live')return [op==='join'?'live':null,op==='write'?'live':'participate']
  return routes[path]||[]
}
export async function authorizeOperation(user,path,body,signal) {
  if(!governanceEnabled)return
  const [action,capability]=operation(path,body)
  // Revocation, unsubscribe and sign-out must never depend on policy or
  // telemetry availability. A read-only exploration does not generate writes.
  if(!capability)return
  const policy=await policyFor(user,signal)
  const allowed=capability==='participate'?policy.policy.sharing:policy.can[capability]
  if(!allowed) {
    if(action)await outcome(user,action,'blocked',signal)
    throw roleError()
  }
  if(action&&action!=='sync'&&action!=='live') {
    const approved=(['run','share','fork'].includes(action)&&body.approved===true)||
      (['ask','patch','sketch','voice','agent'].includes(action)&&body.consent===true)
    // This records the submitted intent, not that the operation succeeded.
    await audit(user,action,approved?'approved':'requested',signal)
  }
  return policy
}
export async function recordOperation(user,path,body,result,signal) {
  if(!governanceEnabled||!result||!isId(user))return
  const [action]=operation(path,body)
  if(!action||action==='sync')return
  const state=action==='save'?'queued':action==='voice'||action==='live'?'started':'completed'
  const id=action==='save'&&isId(result.id)?result.id:undefined
  const event=await outcome(user,action,state,signal,id)
  if(event.auditIncomplete&&Object.isExtensible(result))result.auditIncomplete=true
}
export async function prepareRetention(user,id,time,signal) {
  const {can,policy}=await policyFor(user,signal)
  if(!can.save)throw roleError()
  const retireAt=Math.min(lifetime,epoch()+3600*policy.hours)
  await schedule(user,time+'#'+id,retireAt,false,signal)
  return retireAt
}
async function update(user,body,signal,invalidate) {
  const p=body.policy
  requireValue(p&&validPolicy(p)&&Object.keys(p).every(k=>[...switches,'hours','version'].includes(k)),
    'Choose a supported retention window and permissions.')
  await audit(user,'policy','approved',signal)
  try {
    await write({pk:{S:policyKey(user)},sk:{S:'policy'},hours:{N:String(p.hours)},version:{N:String(p.version+1)},
      ...Object.fromEntries(switches.map(k=>[k,{BOOL:p[k]}]))},
    p.version===0?{ConditionExpression:'attribute_not_exists(pk)'}:{
      ConditionExpression:'#v = :v',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':{N:String(p.version)}}
    },signal)
  } catch {
    throw new ApiError('The policy may have changed. Refresh before editing again.',409,'POLICY_CHANGED')
  }
  resetPublications(user)
  invalidate(user)
  return {policy:{...p,version:p.version+1},...await outcome(user,'policy','completed',signal)}
}
function saveSummary(row) {
  return {time:row.sk.S.slice(0,24),id:row.id.S,status:statusOf(row),
    ...(row.revision?.S?{revision:row.revision.S,hasNotebook:!!row.hasNotebook?.BOOL,
      expiresAt:new Date(Number((row.retireAt||row.expires).N)*1000).toISOString()}:{}),
    ...(row.completed?.S?{completedAt:row.completed.S}:{})}
}
const artifacts=new Set(['handoff','patch','reverse','plan','experiment','experiment-plan','diagram','history'])
export async function governance(user,body,signal,invalidate=()=>{}) {
  if(!governanceEnabled||!isId(user))throw roleError()
  const {op,cursor,id,time}=body
  const access=await policyFor(user,signal)
  if(op==='status')return {...access,durations,runEnabled:runsEnabled(),expiresAt:new Date(lifetime*1000).toISOString()}
  if(op==='audit')return auditPage(user,cursor,signal)
  if(op==='saves') {
    const data=await page(user,cursor,signal)
    return {items:data.rows.filter(row=>row.id?.S===row.sk.S.slice(25)).map(saveSummary),cursor:data.cursor}
  }
  requireValue(body.approved===true,'Review and explicitly approve this action first.',403,'CONSENT_REQUIRED')
  if(op==='policy'&&access.can.manage)return update(user,body,signal,invalidate)
  if(op==='export-audit'&&access.can.manage) {
    const data=await auditPage(user,cursor,signal)
    return {...data,receipt:await audit(user,'export-audit','prepared',signal)}
  }
  if(op==='export-artifact'&&access.can.exports&&artifacts.has(body.kind)) {
    // Only the category is sent. The browser may still cancel a prepared download.
    return {receipt:await audit(user,'export-'+body.kind,'prepared',signal)}
  }
  if(op==='export-save'&&access.can.exports&&access.can.manage) {
    const row=await ownedSave(user,time+'#'+id,signal)
    requireValue(statusOf(row)==='available','This save is unavailable.',410,'SNAPSHOT_EXPIRED')
    await audit(user,'export-save','approved',signal,id)
    const {name,revision,digest,commit,files,notebook}=await restore(user,id,signal,time)
    return {archive:{format:'traceboard-private-save@1',name,revision,digest,commit,files,notebook},
      receipt:await audit(user,'export-save','prepared',signal,id)}
  }
  if(op==='delete'&&access.can.manage) {
    requireValue(isId(id)&&typeof time==='string'&&body.confirmId===id,'Confirm the selected save by ID.',403,'CONSENT_REQUIRED')
    const row=await ownedSave(user,time+'#'+id,signal)
    if(row.removal?.S==='completed')return saveSummary(row)
    await audit(user,'delete','approved',signal,id)
    let ticket
    try {ticket=await schedule(user,row.sk.S,epoch(),true,signal)}
    catch {throw new ApiError('Could not confirm the deletion request. Refresh My saves to check its status.',503,'DELETE_UNCONFIRMED')}
    try{return await purge(ticket,signal,invalidate)}
    catch{return {id,time,status:'queued',...await outcome(user,'delete','queued',signal,id)}}
  }
  throw roleError()
}
