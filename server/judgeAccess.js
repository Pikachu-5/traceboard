// Judge passes are deliberately not Cognito principals: private APIs and both
// WebSocket implementations continue to require a verified Cognito identity.
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {DynamoDBClient,QueryCommand,PutItemCommand} from '@aws-sdk/client-dynamodb'
import {ApiError} from './errors.js'

const key={pk:{S:'judge-access#v1'},sk:{S:'pass'}}
const cookie='__Host-trace-judge'
const tokenRE=/^[A-Za-z0-9_-]{43}$/
const sha=s=>createHash('sha256').update(s).digest('hex')
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const same=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'))
const denied=()=>new ApiError('The judge invitation is invalid or expired.',403,'JUDGE_INVITE')
const unavailable=()=>new ApiError('Judge access is temporarily unavailable. Try again shortly.',503,'JUDGE_BUSY',true)
const full=()=>new ApiError('All judge passes for this event have been claimed.',429,'JUDGE_SEATS')
const exhausted=()=>new ApiError("Today's shared judge AI allowance is used. It resets at midnight IST. You can still explore the workspace.",429,'JUDGE_BUDGET')
const seatExhausted=n=>new ApiError('Your '+n+'-call judge AI allowance is used. You can still explore the workspace.',429,'JUDGE_SESSION_LIMIT')
export const judgeScope=()=>new ApiError('This feature is available to a signed-in workspace account, not a judge pass.',403,'JUDGE_SCOPE')

export function judgeRoute(path,body) {
  return ['/api/workspace','/api/capabilities','/api/investigate','/api/ask','/api/patch','/api/sketch'].includes(path)||
    (path==='/api/login'&&body.logout===true)
}
function readToken(req) {
  const raw=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)
  return raw&&tokenRE.test(raw)?raw:null
}
const setCookie=(res,token,seconds)=>res.setHeader('Set-Cookie',cookie+'='+token+
  '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+seconds)
const number=(x,min,max)=>x&&typeof x.N==='string'&&/^\d{1,15}$/.test(x.N)&&
  Number(x.N)>=min&&Number(x.N)<=max?Number(x.N):NaN
const N=value=>({N:String(value)})
const S=value=>({S:value})
// India currently has no daylight saving. Use UTC methods, not the task host timezone.
const istDay=ms=>new Date(ms+19_800_000).toISOString().slice(0,10)

// One small, operator-seeded, expiring row. A conditional replacement provides
// atomic shared seat + spend limits across all processes, even after restarts.
// No task may create or reset the row; no new IAM actions are required.
function parse(row,seconds,appEnd) {
  if(!row||row.disabled?.BOOL||!hex(row.codeHash?.S))throw denied()
  const n=(field,lo,hi)=>number(row[field],lo,hi)
  const day=istDay(seconds*1000),priorDay=row.usageDay?.S
  const until=n('expires',seconds+1,appEnd),version=n('version',0,999999),calls=n('callLimit',1,50),
    maxSeats=n('seatLimit',1,24),perSeat=n('perSeatLimit',1,15),used=n('used',0,calls)
  if(![until,version,calls,maxSeats,perSeat,used].every(Number.isFinite)||
     typeof priorDay!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(priorDay)||priorDay>day||
     !Array.isArray(row.seats?.L)||row.seats.L.length>maxSeats)throw denied()
  const seats=row.seats.L.map(s=>{
    const p=s.M
    if(!p||!/^judge-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(p.id?.S)||
      !hex(p.hash?.S)||!Number.isFinite(number(p.used,0,perSeat)))throw denied()
    return {id:p.id.S,hash:p.hash.S,used:Number(p.used.N),revoked:p.revoked?.BOOL===true}
  })
  if(seats.reduce((sum,s)=>sum+s.used,0)<used || new Set(seats.map(s=>s.id)).size!==seats.length ||
     new Set(seats.map(s=>s.hash)).size!==seats.length)throw denied()
  // A v1 pass is retired for new admissions. Existing guest cookies still
  // work. Operator-issued and public-portal invitations share these quotas.
  const invites=row.invites?.L??[]
  if(!Array.isArray(invites)||invites.length>128)throw denied()
  return {invites,row,until,version,calls,maxSeats,perSeat,used:day===priorDay?used:0,seats,day}
}
const pack=s=>({M:{id:S(s.id),hash:S(s.hash),used:N(s.used),...(s.revoked?{revoked:{BOOL:true}}:{})}})

export function createJudgeAccess({table=process.env.TABLE,region=process.env.TRACEBOARD_HOST_REGION,
  expires=process.env.EXPIRES,now=Date.now,send,
  enabled=process.env.TRACEBOARD_HOSTED==='1'&&process.env.TRACEBOARD_GOVERNANCE!=='1'}={}) {
  const appEnd=Math.floor(Date.parse(expires)/1000)
  const supported=enabled&&table&&Number.isFinite(appEnd)
  let db,flight,last
  const invoke=send??((cmd,signal)=>(db??=new DynamoDBClient({region,maxAttempts:1})).send(cmd,{abortSignal:signal}))
  const bounded=signal=>AbortSignal.any([AbortSignal.timeout(2500),...(signal?[signal]:[])])
  async function read(signal) {
    if(!supported||Math.floor(now()/1000)>=appEnd)throw denied()
    let response
    try {
      response=await invoke(new QueryCommand({TableName:table,ConsistentRead:true,Limit:1,
        KeyConditionExpression:'pk = :p AND sk = :s',ExpressionAttributeValues:{':p':key.pk,':s':key.sk}}),bounded(signal))
    }catch{throw unavailable()}
    return parse(response.Items?.[0],Math.floor(now()/1000),appEnd)
  }
  // Only a brief, coalesced cache for ordinary display. Every operation that
  // can admit a new guest or consume an AWS model invocation re-reads the row.
  async function current() {
    if(last&&now()-last.at<1500) {
      if(last.error)throw last.error
      if(last.value.until*1000>now())return last.value
    }
    if(!flight)flight=read().then(value=>{last={at:now(),value};return value},error=>{
      last={at:now(),error};throw error
    }).finally(()=>{flight=null})
    return flight
  }
  async function change(edit,signal) {
    for(let attempt=0;attempt<5;attempt++) {
      const s=await read(signal),result=edit(s)
      if(!result.changed)return result
      const r=s.row
      try {
        await invoke(new PutItemCommand({TableName:table,Item:{...r,version:N(s.version+1),used:N(s.used),usageDay:S(s.day),seats:{L:s.seats.map(pack)}},
          ConditionExpression:'#v = :v AND #hash = :hash AND #ttl = :ttl AND #ttl > :now AND attribute_not_exists(#disabled) AND #seat = :sl AND #call = :cl AND #per = :ps AND #day = :day',
          ExpressionAttributeNames:{'#v':'version','#ttl':'expires','#hash':'codeHash','#disabled':'disabled','#seat':'seatLimit','#call':'callLimit','#per':'perSeatLimit','#day':'usageDay'},
          ExpressionAttributeValues:{':v':r.version,':hash':r.codeHash,':ttl':r.expires,':now':N(Math.floor(now()/1000)),':sl':r.seatLimit,':cl':r.callLimit,':ps':r.perSeatLimit,':day':r.usageDay}}),bounded(signal))
        last=null
        return result
      } catch(err) {
        if(err?.name!=='ConditionalCheckFailedException')throw unavailable()
      }
    }
    throw unavailable()
  }
  const find=(s,digest)=>s.seats.find(p=>!p.revoked&&same(p.hash,digest))
  async function identify(req) {
    const token=readToken(req)
    if(!supported||!token)return null
    const hash=sha(token)
    try{const seat=find(await current(),hash);return seat?{id:seat.id,hash}:null}
    catch(error){if(error.code==='JUDGE_INVITE')return null;throw error}
  }
  function pending(s,digest) {
    if(s.row.paused!==undefined)throw denied()
    const matches=s.invites.filter(i=>same(i?.M?.hash?.S,digest))
    const invite=matches[0]?.M
    if(matches.length!==1||invite.revoked||invite.claimed||invite.seat||
       !Number.isFinite(number(invite.expires,Math.floor(now()/1000)+1,s.until)))throw denied()
    return invite
  }
  // No identity or IP is collected. The browser supplies a locally random
  // retry secret. Binding the returned bearer to both it and a server UUID
  // lets a lost response be retried without storing any recoverable bearer.
  async function issue(requestId,signal) {
    if(typeof requestId!=='string'||!tokenRE.test(requestId))throw new ApiError('Invalid link request.',400,'BAD_REQUEST')
    const requestKey=sha('portal-request:'+requestId)
    const makeCode=id=>createHash('sha256').update('portal-invite:'+id+':'+requestId).digest('base64url')
    const ttl=3600,publicReserve=4,maxPending=8,maxPerMinute=4
    const issued=await change(s=>{
      if(s.row.paused!==undefined)throw new ApiError('Judge links are paused.',403,'JUDGE_PAUSED')
      const at=Math.floor(now()/1000)
      const entries=s.invites.map(v=>v?.M),isPublic=v=>v?.source?.S==='portal'
      const live=v=>v&&!v.claimed&&!v.revoked&&!v.seat&&hex(v.hash?.S)&&Number(v.expires?.N)>at
      const mine=entries.find(v=>isPublic(v)&&same(v.requestKey?.S,requestKey)&&(v.claimed||v.revoked||live(v)))
      if(mine){
        if(mine.claimed||mine.seat)throw new ApiError('This link has already opened a workspace.',409,'JUDGE_LINK_USED')
        if(mine.revoked)throw denied()
        const code=makeCode(mine.id?.S)
        if(!same(sha(code),mine.hash?.S))throw denied()
        return {changed:false,code,expiresAt:new Date(Number(mine.expires.N)*1000).toISOString()}
      }
      const reserved=entries.filter(live),activePublic=entries.filter(v=>isPublic(v)&&(v.claimed||live(v))).length
      if(s.seats.length+reserved.length>=s.maxSeats||activePublic>=s.maxSeats-publicReserve)throw full()
      if(reserved.filter(isPublic).length>=maxPending)
        throw new ApiError('All available judge links are currently reserved. Try again later.',429,'JUDGE_PENDING')
      if(entries.filter(v=>isPublic(v)&&Number(v.created?.N)>at-60).length>=maxPerMinute)
        throw new ApiError('Please wait one minute before creating another judge link.',429,'RATE_LIMIT',true)
      // Keep private, claimed and revoked records for owner controls and
      // analytics. Compact only unclaimed expired public rows under pressure.
      const records=s.invites.length>=120?s.invites.filter(({M:v})=>!isPublic(v)||v.claimed||v.revoked||live(v)):s.invites
      if(records.length>=124)throw full()
      const id=randomUUID(),code=makeCode(id),until=Math.min(s.until,at+ttl)
      records.push({M:{id:S(id),source:S('portal'),requestKey:S(requestKey),hash:S(sha(code)),created:N(at),expires:N(until),opens:N(0)}})
      s.row.invites={L:records}
      return {changed:true,code,expiresAt:new Date(until*1000).toISOString()}
    },signal)
    return {code:issued.code,expiresAt:issued.expiresAt}
  }
  async function opened(code,signal) {
    if(!supported||typeof code!=='string'||!tokenRE.test(code))throw denied()
    const digest=sha(code)
    await change(s=>{
      const invite=pending(s,digest)
      const views=number(invite.opens,0,9999)
      if(!Number.isFinite(views)||views>=9999)return {changed:false}
      invite.opens=N(views+1)
      invite.opened=N(Math.floor(now()/1000))
      return {changed:true}
    },signal)
  }
  async function redeem(req,res,code,signal) {
    if(!supported||typeof code!=='string'||!tokenRE.test(code))throw denied()
    const existing=readToken(req),prior=existing&&sha(existing),digest=sha(code),raw=randomBytes(32).toString('base64url')
    // Use a consistent read so a different task can redeem a just-minted
    // link immediately. Invalid guesses still perform no writes.
    const added=await change(s=>{
      const invite=pending(s,digest)
      if(prior&&find(s,prior))throw new ApiError('This browser already has judge access.',409,'JUDGE_ACTIVE')
      if(s.seats.length>=s.maxSeats)throw full()
      const id='judge-'+randomUUID()
      // Claim and allocate the seat in the same version-checked write.
      invite.claimed=N(Math.floor(now()/1000))
      invite.seat=S(id)
      delete invite.hash
      s.seats.push({id,hash:sha(raw),used:0})
      return {changed:true,id,token:raw,until:s.until}
    },signal)
    setCookie(res,added.token,Math.max(0,added.until-Math.floor(now()/1000)))
    return {id:added.id,created:added.changed}
  }
  async function reserve(guest,signal) {
    const reserved=await change(s=>{
      const seat=find(s,guest.hash)
      if(!seat||seat.id!==guest.id)throw denied()
      if(s.used>=s.calls)throw exhausted()
      if(seat.used>=s.perSeat)throw seatExhausted(s.perSeat)
      seat.used++;s.used++;return {changed:true,day:s.day,until:s.until}
    },signal)
    // A reservation that completed on the far side of midnight or expiry
    // must not issue a request from the previous day's allowance.
    if(istDay(now())!==reserved.day||now()>=reserved.until*1000)throw unavailable()
  }
  async function logout(res,guest,signal) {
    setCookie(res,'',0)
    await change(s=>{
      const seat=find(s,guest.hash)
      if(!seat||seat.id!==guest.id)return {changed:false}
      seat.revoked=true;return {changed:true}
    },signal)
  }
  return {identify,issue,opened,redeem,reserve,logout}
}
