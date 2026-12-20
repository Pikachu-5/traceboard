import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {CognitoIdentityProviderClient,InitiateAuthCommand,RespondToAuthChallengeCommand} from '@aws-sdk/client-cognito-identity-provider'
import {S3Client,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3'
import {DynamoDBClient,PutItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb'
import {SQSClient,ReceiveMessageCommand,DeleteMessageCommand} from '@aws-sdk/client-sqs'
import {SFNClient,StartExecutionCommand} from '@aws-sdk/client-sfn'
import {randomUUID} from 'node:crypto'
import {encodeSnapshot,decodeSnapshot} from './published.js'
import {governanceEnabled,prepareRetention} from './governance.js'
import {startRetention,validKey} from './governanceStore.js'
import {ApiError,requireValue,unavailable} from './errors.js'
import {recordActivityAfter} from './usageEvents.js'

const {POOL,CLIENT,TABLE,BUCKET,WORKFLOW,QUEUE,EXPIRES}=process.env
const publicHost=process.env.TRACEBOARD_PUBLIC_HOST
export const hosted=process.env.TRACEBOARD_HOSTED==='1'
if (hosted && (![POOL,CLIENT,TABLE,BUCKET,WORKFLOW,QUEUE].every(Boolean) || !Number.isFinite(Date.parse(EXPIRES)))) throw Error('Incomplete hosted environment')
const verifier=hosted && CognitoJwtVerifier.create({userPoolId:POOL,clientId:CLIENT,tokenUse:'id'})
export const hostingRegion=hosted ? (process.env.TRACEBOARD_HOST_REGION || POOL.split('_')[0]) : null
if(hosted && !POOL.startsWith(hostingRegion+'_'))throw Error('Cognito pool must be in the hosting region')
const config={region:hostingRegion,maxAttempts:2}
const cognito=hosted && new CognitoIdentityProviderClient(config)
const s3=hosted && new S3Client(config), db=hosted && new DynamoDBClient(config)
const sfn=hosted && new SFNClient(config), sqs=hosted && new SQSClient(config)
const counts=new Map()
export function permit(key,max,period=60000) {
  const now=Date.now()
  if (counts.size > 200) for (const [k,v] of counts) if (v.until <= now) counts.delete(k)
  if (!counts.has(key) || counts.get(key).until <= now) counts.set(key,{until:now+period,used:0})
  return ++counts.get(key).used <= max
}
export function trusted(req,port) {
  const host=req.headers.host
  return hosted ? Date.now() < Date.parse(EXPIRES) && host===publicHost && /^[a-z0-9]+\.cloudfront\.net$/.test(host) && (!req.headers.origin || req.headers.origin === 'https://'+host) :
    ['127.0.0.1:'+port,'localhost:'+port].includes(host) && (!req.headers.origin || req.headers.origin === 'http://'+host)
}
// Only a standalone judge portal may POST the invitation exchange. Do not
// expand trusted(): all other APIs and sockets remain strictly same-origin.
export function trustedJudgePortal(req) {
  const origin=process.env.TRACEBOARD_JUDGE_PORTAL_ORIGIN
  const main='https://'+publicHost
  const sameHost=process.env.TRACEBOARD_JUDGE_PORTAL_SAME_HOST==='1'&&req.method==='POST'&&req.headers.origin===main
  const separate=typeof origin==='string'&&/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin)&&
    origin!==main&&req.headers.origin===origin
  return hosted&&!governanceEnabled&&Date.now()<Date.parse(EXPIRES)&&
    req.url==='/api/judge-link'&&['OPTIONS','POST'].includes(req.method)&&
    req.headers.host===publicHost&&/^[a-z0-9]+\.cloudfront\.net$/.test(publicHost)&&
    (sameHost||separate)&&
    req.headers.cookie===undefined&&req.headers.authorization===undefined
}
export async function actor(req) {
  if (!hosted) return 'local'
  const token=req.headers.cookie?.match(/(?:^|; *)__Host-trace=([^;]+)/)?.[1]
  if (!token) return null
  try { return (await verifier.verify(token)).sub } catch { return null }
}
export async function login(body,res) {
  const cookie='; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='
  if (body.logout) {
    res.setHeader('Set-Cookie','__Host-trace='+cookie+'0')
    return {}
  }
  if (!permit('login',10)) throw new ApiError('Too many attempts. Wait one minute.',429,'LOGIN_LIMIT',true)
  requireValue(typeof body.user === 'string' && body.user.length <= 256 && typeof body.password === 'string' && body.password.length <= 256 &&
    (!body.session || typeof body.session === 'string' && body.session.length <= 8192),'Invalid sign-in fields.')
  try {
    const params={ClientId:CLIENT}
    const command=body.session ? new RespondToAuthChallengeCommand({...params,ChallengeName:'NEW_PASSWORD_REQUIRED',Session:body.session,ChallengeResponses:{USERNAME:body.user,NEW_PASSWORD:body.password}}) :
      new InitiateAuthCommand({...params,AuthFlow:'USER_PASSWORD_AUTH',AuthParameters:{USERNAME:body.user,PASSWORD:body.password}})
    const data=await cognito.send(command,{abortSignal:AbortSignal.timeout(12_000)})
    if (data.ChallengeName === 'NEW_PASSWORD_REQUIRED') return {session:data.Session,user:data.ChallengeParameters?.USER_ID_FOR_SRP || body.user}
    const token=data.AuthenticationResult.IdToken
    const verified=await verifier.verify(token)
    res.setHeader('Set-Cookie','__Host-trace='+token+cookie+'3500')
    recordActivityAfter(res,hosted,verified.sub,'account_signed_in')
    return {success:true}
  } catch { throw new ApiError('Sign-in failed. Check the invitation and password.',401,'SIGN_IN') }
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
async function request(client,command,signal) {
  try {
    return await client.send(command,{abortSignal:AbortSignal.any([AbortSignal.timeout(15_000),...(signal ? [signal] : [])])})
  } catch { throw unavailable('Private workspace storage is unavailable. Keep a local copy and retry.') }
}

// Reuse the same region, task credentials, abort handling and sanitized errors.
// Walkthrough permissions use a separate partition, never the snapshot cache.
export const grantRequest = (command,signal) => request(db,command,signal)

export const snapshotRequest = (command,signal) => request(s3,command,signal)

const publications=new Map()
export function resetPublications(user) {
  for(const id of publications.keys())if(id.startsWith(user+':'))publications.delete(id)
}
export function forgetPublication(user,digest) {
  if(digest)publications.delete(user+':'+digest)
}
export async function save(user,repo,notebook,signal) {
  const {bytes,digest,hasNotebook}=encodeSnapshot(repo,notebook)
  const identity=user+':'+digest
  // Coalesce duplicate clicks/network reconnects on exactly the same source +
  // notebook for a short interval. Only the response is cached, not user data.
  if (publications.has(identity)) return publications.get(identity)
  async function publish() {
    const id=randomUUID(), key=user+'/'+id+'.json.gz',time=new Date().toISOString()
    const retireAt=governanceEnabled?await prepareRetention(user,id,time,signal):undefined
    await request(s3,new PutObjectCommand({Bucket:BUCKET,Key:key,Body:bytes,ServerSideEncryption:'AES256',ContentType:'application/gzip'}),signal)
    const input=JSON.stringify({user,id,digest,revision:repo.revision,time,commit:repo.commit,hasNotebook,retireAt})
    await request(sfn,new StartExecutionCommand({stateMachineArn:WORKFLOW,name:id,input}),signal)
    return {id,status:'queued',...(retireAt?{expiresAt:new Date(retireAt*1000).toISOString()}:{})}
  }
  const pending=publish()
  publications.set(identity,pending)
  try {
    const result=await pending
    setTimeout(() => {if(publications.get(identity)===pending)publications.delete(identity)},60_000).unref()
    return result
  } catch (error) {
    if(publications.get(identity)===pending)publications.delete(identity)
    throw error
  }
}

function publicMetadata(item) {
  return {id:item.id.S,revision:item.revision.S,time:item.sk.S.split('#')[0],commit:item.commit?.S ?? null,hasNotebook:item.hasNotebook?.BOOL === true}
}
const visible=(item,user)=>item?.pk?.S===user&&!item.removal&&Number((item.retireAt||item.expires)?.N)*1000>Date.now()
export async function history(user,signal) {
  const items=[]
  let cursor
  for(let page=0;page<4&&items.length<20;page++) {
    const result=await request(db,new QueryCommand({
      TableName:TABLE,KeyConditionExpression:'pk = :u',ExpressionAttributeValues:{':u':{S:user}},
      Limit:20,ExclusiveStartKey:cursor,ScanIndexForward:false,ConsistentRead:true
    }),signal)
    items.push(...(result.Items||[]).filter(row=>visible(row,user)).map(publicMetadata))
    cursor=result.LastEvaluatedKey
    if(!cursor)break
  }
  return {items:items.slice(0,20)}
}
export async function restore(user,id,signal,time) {
  requireValue(typeof id === 'string' && uuid.test(id),'Invalid private snapshot ID.')
  requireValue(time==null||typeof time==='string'&&validKey(time+'#'+id),'Invalid private save timestamp.')
  async function lookup(at) {
    let cursor
    // Exact lookup for the history UI. Older clients without timestamps get
    // bounded compatibility paging, never a partition-wide scan.
    for(let page=0;page<(at?1:4);page++) {
      const condition=at?{
        KeyConditionExpression:'pk = :u AND sk = :sort',ExpressionAttributeValues:{':u':{S:user},':sort':{S:at+'#'+id}},Limit:1
      }:{
        KeyConditionExpression:'pk = :u',FilterExpression:'#id = :id',ExpressionAttributeNames:{'#id':'id'},
        ExpressionAttributeValues:{':u':{S:user},':id':{S:id}},Limit:32
      }
      const result=await request(db,new QueryCommand({
        TableName:TABLE,...condition,ExclusiveStartKey:cursor,ScanIndexForward:false,ConsistentRead:true
      }),signal)
      const row=result.Items?.[0]
      if(visible(row,user)&&row.id.S===id&&(!at||row.sk.S===at+'#'+id))return row
      cursor=result.LastEvaluatedKey
      if(!cursor)break
    }
    throw new ApiError('Private save not found or still indexing. Refresh history and try again.',404,'SAVE_NOT_READY',true)
  }
  const row=await lookup(time)
  const metadata={...publicMetadata(row),digest:row.digest.S}
  const item=await request(s3,new GetObjectCommand({Bucket:BUCKET,Key:user+'/'+id+'.json.gz'}),signal)
  if(!(item.ContentLength<=32_000_000)){
    item.Body?.destroy?.()
    throw new ApiError('Private snapshot is too large.',413,'SNAPSHOT_LIMIT')
  }
  const repo=decodeSnapshot(await item.Body.transformToByteArray(),metadata)
  if(governanceEnabled||row.retireAt) {
    const current=await lookup(metadata.time)
    requireValue(current.digest.S===metadata.digest,'Private save changed. Reopen it.',409,'STALE_REVISION')
    // Only the server-side cache sees this deadline; it is not a grant.
    Object.defineProperty(repo,'privateSave',{value:{id,expiresAt:Number((row.retireAt||row.expires).N)*1000}})
  }
  return repo
}

export function publicationItem(message) {
  const {user,id,digest,revision,time,commit,hasNotebook,retireAt}=message
  requireValue(typeof user === 'string' && /^[\w-]{1,128}$/.test(user) && uuid.test(id) && /^[a-f0-9]{64}$/.test(digest) &&
    /^[a-f0-9]{12}$/.test(revision) && typeof time === 'string' && Number.isFinite(Date.parse(time)) &&
    (retireAt===undefined||Number.isSafeInteger(retireAt)&&retireAt>0&&retireAt*1000<=Date.parse(EXPIRES)&&validKey(time+'#'+id)) &&
    (commit == null || /^[a-f0-9]{40}$/.test(commit)) && (hasNotebook == null || typeof hasNotebook === 'boolean'),'Invalid publication metadata.')
  return {pk:{S:user},sk:{S:time+'#'+id},id:{S:id},digest:{S:digest},revision:{S:revision},
    ...(retireAt?{retireAt:{N:String(retireAt)}}:{}),...(commit ? {commit:{S:commit}} : {}),hasNotebook:{BOOL:!!hasNotebook},expires:{N:String(Math.floor(Date.parse(EXPIRES)/1000))}}
}

export async function consume(signal,invalidate) {
  if(governanceEnabled)startRetention(signal,invalidate)
  while (hosted && !signal?.aborted && Date.now() < Date.parse(EXPIRES)) {
    try {
      const batch=await sqs.send(new ReceiveMessageCommand({QueueUrl:QUEUE,WaitTimeSeconds:15,MaxNumberOfMessages:5}),{abortSignal:signal})
      for (const m of batch.Messages || []) {
        if (signal?.aborted || Date.now()>=Date.parse(EXPIRES)) return
        try {
          // A retry is idempotent: pk+sk come from the original publication, not processing time.
          // A redelivery after deletion must never overwrite a tombstone.
          try {
            await db.send(new PutItemCommand({TableName:TABLE,Item:publicationItem(JSON.parse(m.Body)),
              ConditionExpression:'attribute_not_exists(pk)'}),{abortSignal:signal})
          }catch(error) {
            if(error.name!=='ConditionalCheckFailedException')throw error
          }
          await sqs.send(new DeleteMessageCommand({QueueUrl:QUEUE,ReceiptHandle:m.ReceiptHandle}),{abortSignal:signal})
        } catch { if (!signal?.aborted) console.warn('Snapshot publication deferred') }
      }
    } catch {
      if (signal?.aborted) return
      console.warn('Snapshot worker retry')
      await new Promise(resolve => setTimeout(resolve,5000))
    }
  }
}
