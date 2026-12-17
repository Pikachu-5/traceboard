import {randomUUID} from 'node:crypto'
import {DeleteItemCommand,PutItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb'
import {DeleteObjectCommand} from '@aws-sdk/client-s3'
import {forgetPublication,grantRequest,snapshotRequest} from './cloud.js'
import {ApiError,requireValue} from './errors.js'

const {TABLE:TableName,BUCKET:Bucket,EXPIRES}=process.env
const queue='governance-due'
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export const isId=id=>typeof id==='string'&&uuid.test(id)
export const epoch=()=>Math.floor(Date.now()/1000)
export const lifetime=Math.floor(Date.parse(EXPIRES)/1000)
const ttl={N:String(lifetime)}
const key=(owner,sort)=>({pk:{S:owner},sk:{S:sort}})
export function validKey(value) {
  if(typeof value!=='string'||value.length!==61||value[24]!=='#'||!isId(value.slice(25)))return false
  const time=value.slice(0,24)
  return Number.isFinite(Date.parse(time)) && new Date(time).toISOString()===time
}
const stamp=()=>new Date().toISOString()
export async function one(owner,sort,signal) {
  const {Items}=await grantRequest(new QueryCommand({TableName,ConsistentRead:true,Limit:1,
    KeyConditionExpression:'pk = :p AND sk = :s',ExpressionAttributeValues:{':p':{S:owner},':s':{S:sort}}
  }),signal)
  const row=Items?.[0]
  return row?.pk?.S===owner && row.sk?.S===sort ? row : null
}
export async function page(owner,cursor,signal) {
  requireValue(cursor==null||validKey(cursor),'Invalid workspace page.')
  const data=await grantRequest(new QueryCommand({TableName,ConsistentRead:true,Limit:20,ScanIndexForward:false,
    KeyConditionExpression:'pk = :p',ExpressionAttributeValues:{':p':{S:owner}},
    ...(cursor?{ExclusiveStartKey:key(owner,cursor)}:{})
  }),signal)
  return {rows:(data.Items||[]).filter(row=>row.pk?.S===owner&&validKey(row.sk?.S)),
    cursor:data.LastEvaluatedKey?.sk?.S||null}
}
export const write=(Item,options,signal)=>grantRequest(new PutItemCommand({TableName,Item:{...Item,expires:ttl},...options}),signal)
const fresh={ConditionExpression:'attribute_not_exists(pk)'}

// Only these fixed values and an optional, actor-owned private save UUID may
// enter audit storage. No client objects, IPs, member names, source or prompts.
const actions=new Set(['policy','export-audit','export-save','export-handoff','export-patch','export-reverse','export-plan',
  'export-experiment','export-experiment-plan','export-diagram','export-history','save','restore','delete','expire',
  'share','revoke','fork','live','run','ask','patch','sketch','voice','sync','subscribe','unsubscribe','agent'])
const states=new Set(['requested','approved','blocked','queued','completed','prepared','pending','started','failed'])
export async function audit(owner,action,state,signal,saveId) {
  requireValue(isId(owner)&&actions.has(action)&&states.has(state)&&(!saveId||isId(saveId)),'Invalid audit record.')
  const id=randomUUID(),time=stamp()
  await write({...key('audit#'+owner,time+'#'+id),action:{S:action},state:{S:state},
    ...(saveId?{saveId:{S:saveId}}:{})},fresh,signal)
  return {id,time,action,state,...(saveId?{saveId}:{})}
}
export async function auditPage(owner,cursor,signal) {
  const {rows,cursor:next}=await page('audit#'+owner,cursor,signal)
  const items=rows.filter(r=>actions.has(r.action?.S)&&states.has(r.state?.S)).map(r=>({
    id:r.sk.S.slice(25),time:r.sk.S.slice(0,24),action:r.action.S,state:r.state.S,
    ...(isId(r.saveId?.S)?{saveId:r.saveId.S}:{})}))
  return {items,cursor:next}
}
export async function outcome(owner,action,state,signal,id) {
  // Never report an already-committed mutation as a failed/retryable request.
  try{return {receipt:await audit(owner,action,state,signal,id)}}
  catch{return {auditIncomplete:true}}
}

// A dedicated partition provides a bounded due-time index, not a table scan.
// Reserve cleanup BEFORE upload so a failed S3 -> SFN handoff has a cleanup path.
// The second (manual) ticket is a durable, explicitly confirmed deletion request.
export async function schedule(owner,sort,due,manual,signal) {
  requireValue(isId(owner)&&validKey(sort)&&Number.isSafeInteger(due)&&due<=lifetime,'Invalid private save lifetime.')
  const ticket={...key(queue,new Date(due*1000).toISOString()+'#'+sort.slice(25)),owner:{S:owner},
    sourceKey:{S:sort},manual:{BOOL:manual}}
  await write(ticket,{},signal)
  return ticket
}
async function unschedule(ticket,signal) {
  await grantRequest(new DeleteItemCommand({TableName,Key:key(queue,ticket.sk.S),
    ConditionExpression:'#owner = :owner AND sourceKey = :sort',
    ExpressionAttributeNames:{'#owner':'owner'},ExpressionAttributeValues:{':owner':ticket.owner,':sort':ticket.sourceKey}
  }),signal)
}
const pending='pending',complete='completed'
export const statusOf=row=>row.removal?.S||(
  Number((row.retireAt||row.expires)?.N)<=epoch()?'expired':'available')
export async function ownedSave(owner,sort,signal) {
  requireValue(isId(owner)&&validKey(sort),'Select a private save from this workspace.')
  const row=await one(owner,sort,signal)
  if(row?.id?.S!==sort.slice(25))throw new ApiError('Private save unavailable.',404,'NOT_FOUND')
  return row
}
export async function purge(ticket,signal,invalidate=()=>{}) {
  const owner=ticket.owner?.S,sort=ticket.sourceKey?.S,now=epoch()
  requireValue(ticket.pk?.S===queue&&isId(owner)&&validKey(sort)&&validKey(ticket.sk?.S)&&
    ticket.sk.S.slice(25)===sort.slice(25)&&Date.parse(ticket.sk.S.slice(0,24))<=now*1000&&
    typeof ticket.manual?.BOOL==='boolean','Invalid cleanup request.')
  const id=sort.slice(25),manual=ticket.manual.BOOL
  const row=await one(owner,sort,signal)
  requireValue(row?row.id?.S===id:!manual,'Private save unavailable.')
  const action=row?.cause?.S==='delete'||manual?'delete':'expire'
  const result={id,time:sort.slice(0,24),status:complete}
  if(row?.removal?.S!==complete) {
    const marker={...key(owner,sort),id:{S:id},cause:{S:action},removal:{S:pending},requested:row?.requested||{S:stamp()}}
    if(row?.removal?.S!==pending) {
      // For a timed-out publication there may not be a row yet. Install
      // its tombstone before deleting any data; redelivery cannot revive it.
      requireValue(manual||!row||Number(row.retireAt?.N)<=now,'Retention has not expired.')
      await write(marker,row?{
        ConditionExpression:'#id = :id AND attribute_not_exists(#removal)',
        ExpressionAttributeNames:{'#id':'id','#removal':'removal'},ExpressionAttributeValues:{':id':{S:id}}
      }:fresh,signal)
    }
    forgetPublication(owner,row?.digest?.S)
    invalidate(owner,id)
    try {
      // Key and bucket come solely from the authenticated publication record.
      await snapshotRequest(new DeleteObjectCommand({Bucket,Key:owner+'/'+id+'.json.gz'}),signal)
      const completedAt=stamp()
      await write({...marker,removal:{S:complete},completed:{S:completedAt}},{
        ConditionExpression:'#removal = :pending',ExpressionAttributeNames:{'#removal':'removal'},
        ExpressionAttributeValues:{':pending':{S:pending}}
      },signal)
      Object.assign(result,{completedAt},await outcome(owner,action,'completed',signal,id))
    } catch {
      // The source is already inaccessible. Keep this ticket for worker retries.
      return {...result,status:pending,...await outcome(owner,action,pending,signal,id)}
    }
  } else result.completedAt=row.completed?.S
  try{await unschedule(ticket,signal)}catch{/* already removed or retried on next pass */}
  return result
}
export async function sweep(signal,cursor,invalidate) {
  // Advance even past failed tickets; after reaching the end revisit them.
  const data=await grantRequest(new QueryCommand({TableName,ConsistentRead:true,Limit:8,
    KeyConditionExpression:'pk = :p AND sk <= :cut',
    ExpressionAttributeValues:{':p':{S:queue},':cut':{S:stamp()+'#~'}},
    ...(validKey(cursor)?{ExclusiveStartKey:key(queue,cursor)}:{})
  }),signal)
  for(const ticket of data.Items||[]) {
    if(signal?.aborted||epoch()>=lifetime)break
    try{await purge(ticket,signal,invalidate)}catch{/* durable ticket remains */}
  }
  return data.LastEvaluatedKey?.sk?.S
}
export function startRetention(signal,invalidate) {
  let cursor,active=false
  const tick=async()=>{
    if(active||signal?.aborted||epoch()>=lifetime)return
    active=true
    try{cursor=await sweep(signal,cursor,invalidate)}catch{/* bounded retry on next tick */}
    finally{active=false}
  }
  void tick()
  const timer=setInterval(tick,60_000).unref()
  signal?.addEventListener('abort',()=>clearInterval(timer),{once:true})
}
