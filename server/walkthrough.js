import {PutItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb'
import {sha256} from './analyze.js'
import {EventEmitter} from 'node:events'
import {sharingAllowed} from './governance.js'
import {applyEdit,emptyBoard} from './liveInk.js'
import {grantRequest,hosted,permit} from './cloud.js'
import {ApiError,requireValue} from './errors.js'
import {identity,verifyHandoff} from '../src/evidence.js'

// The invite is a locator, not a bearer credential. An invited Cognito sub
// must independently open the same snapshot through its own authorized import.
// No S3 key, source file map, service credentials or other user's snapshot ID
// ever enters the grant. Revocation replaces the entire record with a tombstone.
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const isId=id=>typeof id==='string' && uuid.test(id)
const deny=()=>new ApiError('This walkthrough is unavailable, expired or not shared with this account and source.',403,'GRANT_DENIED')
const partition=owner=>({S:'walkthrough#'+owner})
const source=repo=>sha256(JSON.stringify(identity(repo)))
const limit=192*1024
const active=row=>row && !row.revoked?.BOOL && Number(row.expires?.N)*1000>Date.now()
const options=()=>({TableName:process.env.TABLE})
const metadata=['pk','sk','recipient','revision','expires','allowFork','allowLive','revoked','source','digest','issued']
const projection={
  ProjectionExpression:metadata.map(k=>'#'+k).join(','),
  ExpressionAttributeNames:Object.fromEntries(metadata.map(k=>['#'+k,k]))
}
function receipt(owner,row) {
  return {id:owner+'.'+row.sk.S,recipient:row.recipient.S,revision:row.revision.S,
    allowFork:row.allowFork.BOOL,allowLive:row.allowLive?.BOOL===true,expiresAt:new Date(Number(row.expires.N)*1000).toISOString(),issued:row.issued.S}
}
async function read(owner,id,include,signal) {
  const result=await grantRequest(new QueryCommand({...options(),ConsistentRead:true,
    KeyConditionExpression:'pk = :p AND sk = :s',ExpressionAttributeValues:{':p':partition(owner),':s':{S:id}},
    Limit:1,...(!include ? projection : {})
  }),signal)
  const row=result.Items?.[0]
  return row?.pk?.S===partition(owner).S && row?.sk?.S===id ? row : null
}
async function list(owner,cursor,signal) {
  requireValue(cursor==null || isId(cursor),'Invalid page.')
  const pk=partition(owner)
  const result=await grantRequest(new QueryCommand({...options(),ConsistentRead:true,...projection,
    KeyConditionExpression:'pk = :p',ExpressionAttributeValues:{':p':pk},Limit:24,
    ...(cursor?{ExclusiveStartKey:{pk,sk:{S:cursor}}}:{})
  }),signal)
  const items=(result.Items||[]).filter(row=>row.pk?.S===pk.S && active(row)).map(row=>receipt(owner,row))
  return {items,cursor:result.LastEvaluatedKey?.sk?.S||null}
}
async function checked(repo,book) {
  try {
    requireValue(book?.version===2 && Buffer.byteLength(JSON.stringify(book))<=limit,
      'A shared walkthrough must be a version 2 handoff under 192 KiB. Remove optional evidence first.')
    return await verifyHandoff(repo,book)
  } catch (error) {
    if(error instanceof ApiError) throw error
    throw new ApiError('Review the walkthrough, source references and sensitive text before sharing.',422,'INVALID_GRANT')
  }
}
async function issue(owner,body,repo,signal) {
  const {recipient,requestId,allowFork,allowLive=false}=body
  requireValue(body.approved===true && typeof allowFork==='boolean' && typeof allowLive==='boolean','Review the exact handoff and permissions before sharing.',403,'CONSENT_REQUIRED')
  requireValue(isId(recipient) && recipient!==owner && isId(requestId),'Use the account ID of another invited member and a valid sharing request.')
  if(!permit('issue:'+owner,8)) throw new ApiError('Too many sharing requests. Wait a minute.',429,'RATE_LIMIT',true)
  const payload=JSON.stringify(await checked(repo,body.notebook))
  requireValue(Buffer.byteLength(payload)<=limit,'The shared walkthrough exceeds 192 KiB.')
  const expires=Math.floor(Math.min(Date.now()+24*60*60*1000,Date.parse(process.env.EXPIRES))/1000)
  const row={pk:partition(owner),sk:{S:requestId},recipient:{S:recipient},allowFork:{BOOL:allowFork},allowLive:{BOOL:allowLive},
    issued:{S:new Date().toISOString()},expires:{N:String(expires)},source:{S:source(repo)},
    revision:{S:repo.revision},digest:{S:sha256(payload)},manifest:{S:payload}}
  if(!active(row))throw deny()
  try {
    await grantRequest(new PutItemCommand({...options(),Item:row,ConditionExpression:'attribute_not_exists(pk)'}),signal)
  } catch(error) {
    // A timeout may mean the write succeeded. Never replace a revoked grant
    // or reuse the same request for new material, another viewer or new rights.
    if(signal?.aborted) throw error
    const existing=await read(owner,requestId,false,signal)
    if(!existing)throw error
    if(!active(existing) || existing.digest.S!==row.digest.S || existing.recipient.S!==recipient ||
      existing.allowFork.BOOL!==allowFork || !!existing.allowLive?.BOOL!==allowLive || existing.source.S!==row.source.S) throw deny()
    return {grant:receipt(owner,existing)}
  }
  return {grant:receipt(owner,row)}
}
const events=new EventEmitter()
export function onWalkthroughRevoked(listener) {
  events.on('revoked',listener)
  return ()=>events.off('revoked',listener)
}

// The same row is both the ACL and the live board: one conditional write,
// no dangling ink partition, no race that can overwrite a revoke tombstone.
// This function is server-only. Never return a raw row to either participant.
export async function liveGrant(user,id,repo,signal,{edit,check=false}={}) {
  if(!hosted || !isId(user) || !repo || repo.access==='installation' || repo.connector==='github-app' || typeof id!=='string' || id.length!==73)throw deny()
  const [owner,key]=id.split('.')
  if(!isId(owner) || !isId(key))throw deny()
  const role=owner===user?'owner':'guest'
  const pinned=source(repo)
  let failed
  for(let attempt=0;attempt<3;attempt++) {
    const row=await read(owner,key,!check,signal)
    if(!active(row) || row.allowLive?.BOOL!==true || row.source?.S!==pinned ||
      (role==='guest' && row.recipient?.S!==user) || !await sharingAllowed(owner,signal))throw deny()
    const expiresAt=Math.min(Number(row.expires.N)*1000,Date.parse(process.env.EXPIRES))
    if(!(expiresAt>Date.now()))throw deny()
    const access={role,expiresAt}
    if(check)return access
    if(!row.manifest?.S || sha256(row.manifest.S)!==row.digest?.S)throw deny()
    const board=row.live?.S ? JSON.parse(row.live.S) : emptyBoard()
    if(board.revision!==Number(row.liveVersion?.N||0))throw deny()
    if(!edit)return {...access,board}
    const result=applyEdit(board,role,edit)
    if(result.issue || result.replay)return {...access,board,issue:result.issue}
    // If a different writer won, reapply only if the target version still
    // matches. A failed response with an unchanged row is not a conflict.
    if(failed?.revision===board.revision || attempt===2)throw failed.error
    const item={...row,live:{S:JSON.stringify(result.board)},liveVersion:{N:String(result.board.revision)}}
    const condition='attribute_exists(pk) AND attribute_not_exists(#revoked) AND #live = :yes AND #expires > :now '+
      'AND #source = :source AND #digest = :digest AND #recipient = :recipient AND '+
      (board.revision?'#version = :base':'attribute_not_exists(#version)')
    try {
      await grantRequest(new PutItemCommand({...options(),Item:item,ConditionExpression:condition,
        ExpressionAttributeNames:{'#revoked':'revoked','#live':'allowLive','#expires':'expires','#source':'source',
          '#digest':'digest','#recipient':'recipient','#version':'liveVersion'},
        ExpressionAttributeValues:{':yes':{BOOL:true},':now':{N:String(Math.floor(Date.now()/1000))},
          ':source':row.source,':digest':row.digest,':recipient':row.recipient,
          ...(board.revision?{':base':row.liveVersion}:{})}
      }),signal)
      return {...access,board:result.board}
    } catch(error) {
      if(signal?.aborted)throw error
      failed={revision:board.revision,error}
    }
  }
  throw deny()
}

export async function walkthrough(user,body,repo,signal) {
  if(!hosted || !isId(user))throw deny()
  const {op,id}=body
  if(op==='identity')return {memberId:user}
  if(op==='list')return list(user,body.cursor,signal)
  if(op!=='revoke' && (repo?.access==='installation' || repo?.connector==='github-app'))throw deny()
  if(op==='issue' && repo)return issue(user,body,repo,signal)
  if(!['open','check','fork','revoke'].includes(op) || typeof id!=='string' || id.length!==73)throw deny()
  const [owner,key]=id.split('.')
  if(!isId(owner) || !isId(key))throw deny()
  if(op==='revoke') {
    if(owner!==user || body.approved!==true)throw deny()
    const row=await read(owner,key,false,signal)
    if(!row)throw deny()
    if(!row.revoked?.BOOL) {
      const tombstone={pk:partition(owner),sk:{S:key},revoked:{BOOL:true},expires:row.expires}
      await grantRequest(new PutItemCommand({...options(),Item:tombstone,ConditionExpression:'attribute_exists(pk)'}),signal)
    }
    events.emit('revoked',id)
    return {revoked:true}
  }
  if(!repo)throw deny()
  const row=await read(owner,key,op!=='check',signal)
  if(!active(row) || row.recipient?.S!==user || row.source?.S!==source(repo) ||
    op==='fork' && (!row.allowFork?.BOOL || body.approved!==true))throw deny()
  if(!await sharingAllowed(owner,signal))throw deny()
  if(op==='check')return {active:true}
  const payload=row.manifest?.S
  if(!payload || Buffer.byteLength(payload)>limit || sha256(payload)!==row.digest.S)throw deny()
  let notebook
  try { notebook=await checked(repo,JSON.parse(payload)) } catch { throw deny() }
  return {grant:receipt(owner,row),notebook}
}
