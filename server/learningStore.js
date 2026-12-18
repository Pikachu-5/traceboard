import {createHash,randomUUID} from 'node:crypto'
import {PutItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb'
import {grantRequest,hosted} from './cloud.js'
import {sensitive} from '../src/investigation.js'
import {ApiError,requireValue,unavailable} from './errors.js'

const DAY=86_400_000,LIMIT=16,empty=()=>({enabled:false,facts:[],available:true,epoch:null})
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const userId=/^[\w-]{1,128}$/
const canUseSource=repo=>!!repo&&repo.access!=='installation'&&repo.connector!=='github-app'
const value=S=>({S})
const keyOf=(user,repo)=>({
  pk:value('learn#'+user),
  sk:value('v1#'+createHash('sha256').update(JSON.stringify([
    repo.connector??repo.mode??'folder',repo.access??null,repo.name,repo.scope??'',
    repo.revision,repo.digest,repo.commit??null
  ])).digest('hex'))
})
const unavailableStorage=()=>unavailable('Hosted memory is unavailable. No new note was confirmed as saved.')
const conflict=()=>new ApiError('Memory changed in another tab. Refresh its state and try again.',409,'STALE_LEARNING',true)

function durableFact(repo,row){
  if(!row||typeof row.text!=='string'||!row.text.trim()||row.text.length>240||!row.text.isWellFormed()||
    sensitive(row.text)||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(row.text)||
    /(?:https?:\/\/|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\s)(?:[a-z]:\\|\/home\/|\/Users\/)|\x60|\b(?:AKIA|ASIA|eyJ)[\w-]{12,}|\b[A-Za-z0-9+/_=-]{45,}\b|\b(?:secret|password|token|api[_-]?key)\s*[:=])/i.test(row.text)||
    typeof row.id!=='string'||row.id.length>512||sensitive(row.id)||!Object.hasOwn(repo.files,row.id)||
    !Number.isSafeInteger(row.line)||row.line<1)return null
  const line=repo.files[row.id].split('\n')[row.line-1]?.trim(),text=row.text.trim()
  // Save observations, not source excerpts, session transcript, link, user
  // account detail, or credentials. The confirmed reading still lives on the
  // pinned snapshot and must be reviewed before returning to the model.
  if(!line||line.length>=12&&text.includes(line))return null
  return {id:row.id,line:row.line,text}
}
function merge(repo,old,added){
  const m=new Map()
  for(const raw of [...old,...added]){
    const fact=durableFact(repo,raw)
    if(!fact)continue
    const k=JSON.stringify([fact.id,fact.line])
    m.delete(k);m.set(k,fact)
  }
  return [...m.values()].slice(-LIMIT)
}

// Actor and pinned source are supplied by the HTTP server, never the body.
// A memory epoch changes on explicit enable/clear/disable. A separate write
// version serializes merges across containers without notably changing consent.
export function createLearningStore({send=grantRequest,table=process.env.TABLE,
  expiresAt=process.env.EXPIRES,now=Date.now,configured=hosted&&process.env.TRACEBOARD_GOVERNANCE!=='1'}={}){
  const deadline=Math.floor(Date.parse(expiresAt)/1000)
  const epochNow=()=>Math.floor(now()/1000)
  const available=user=>configured&&!!table&&Number.isSafeInteger(deadline)&&epochNow()<deadline&&
    typeof user==='string'&&userId.test(user)&&user!=='local'
  const supported=(user,repo)=>available(user)&&canUseSource(repo)&&
    /^[a-f0-9]{12}$/.test(repo.revision)&&/^[a-f0-9]{64}$/.test(repo.digest)
  async function read(key,repo,signal){
    const {Items}=await send(new QueryCommand({TableName:table,Limit:1,ConsistentRead:true,
      KeyConditionExpression:'pk = :pk AND sk = :sk',ExpressionAttributeValues:{':pk':key.pk,':sk':key.sk}}),signal)
    const row=Items?.[0]
    if(!row)return {active:null,version:null}
    const epoch=row.epoch?.S,version=row.version?.S,expires=Number(row.expires?.N),enabled=row.enabled?.BOOL
    if(row.pk?.S!==key.pk.S||row.sk?.S!==key.sk.S||!uuid.test(epoch)||!uuid.test(version)||
      !Number.isSafeInteger(expires)||expires>deadline||typeof enabled!=='boolean')throw unavailableStorage()
    if(expires<=epochNow())return {active:null,version}
    let parsed
    try{parsed=row.facts.S.length<=24_000?JSON.parse(row.facts.S):null}catch{}
    if(!Array.isArray(parsed)||parsed.length>LIMIT)throw unavailableStorage()
    return {active:{epoch,expires,enabled,facts:enabled?merge(repo,[],parsed):[]},version}
  }
  async function write(key,next,previous,signal,liveOnly=false){
    const version=randomUUID(),Item={...key,epoch:value(next.epoch),version:value(version),expires:{N:String(next.expires)},
      enabled:{BOOL:next.enabled},facts:value(JSON.stringify(next.facts))}
    const expected=previous.version
    const condition=expected?{
      ConditionExpression:'#rev = :rev'+(liveOnly?' AND #ttl > :now':''),
      ExpressionAttributeNames:{'#rev':'version',...(liveOnly?{'#ttl':'expires'}:{})},
      ExpressionAttributeValues:{':rev':value(expected),...(liveOnly?{':now':{N:String(epochNow())}}:{})}
    }:{ConditionExpression:'attribute_not_exists(pk)'}
    await send(new PutItemCommand({TableName:table,Item,...condition}),signal)
  }
  const view=row=>row?{available:true,enabled:row.enabled,facts:row.facts,epoch:row.epoch}:empty()
  async function operate(user,repo,{op,epoch:expected},signal){
    requireValue(canUseSource(repo),'Hosted memory is unavailable for private GitHub App repositories.',403,'SOURCE_ACCESS')
    requireValue(supported(user,repo),'Hosted memory is not configured for this snapshot.',503,'UNAVAILABLE')
    requireValue(['get','enable','disable','clear'].includes(op),'Unknown memory action.')
    requireValue(expected===undefined||expected===null||typeof expected==='string'&&uuid.test(expected),'Invalid memory epoch.')
    const key=keyOf(user,repo)
    let row=await read(key,repo,signal)
    for(let attempt=0;attempt<3;attempt++){
      const current=row.active
      if(op==='get')return view(current)
      if(expected!==undefined&&expected!==(current?.epoch??null))throw conflict()
      if(op==='enable'&&current?.enabled)return view(current)
      if(!current&&op!=='enable')return empty()
      const next={epoch:randomUUID(),facts:[],enabled:op==='enable'||op==='clear'&&current?.enabled===true,
        expires:op==='enable'?Math.min(deadline,Math.floor((now()+3*DAY)/1000)):current.expires}
      try{await write(key,next,row,signal);return view(next)}
      catch{
        const latest=await read(key,repo,signal)
        if(latest.active?.epoch===next.epoch)return view(latest.active) // an acknowledged write may have timed out
        if(row.version===latest.version)throw unavailableStorage()
        row=latest
      }
    }
    throw conflict()
  }
  async function capture(user,repo,signal){
    if(!supported(user,repo))return {status:'off'}
    try{
      const key=keyOf(user,repo),{active}=await read(key,repo,signal)
      return active?.enabled?{key,epoch:active.epoch}:{status:'off'}
    }catch{return {status:'unavailable'}}
  }
  async function remember(user,repo,ticket,result,signal){
    // Never use body.learningContext or body.facts. Canvas grounding has
    // already checked quotes; confirm the correct result and open revision.
    if(ticket.status)return {status:ticket.status}
    if(signal?.aborted)return {status:'stale'}
    const added=result?.provenance?.provider==='bedrock'&&result.revision===repo.revision&&result.digest===repo.digest&&
      (result.commit??null)===(repo.commit??null)&&Array.isArray(result.learningFacts)?
      result.learningFacts.slice(0,3).filter(f=>result.steps?.some(s=>s.label==='static'&&s.id===f?.id&&s.line===f?.line)):null
    if(!added)return {status:'stale'}
    const kept=merge(repo,[],added)
    if(!kept.length)return {status:'unchanged'}
    try{
      const key=keyOf(user,repo)
      if(key.pk.S!==ticket.key?.pk?.S||key.sk.S!==ticket.key?.sk?.S)return {status:'stale'}
      let row=await read(key,repo,signal)
      for(let attempt=0;attempt<3;attempt++){
        if(signal?.aborted||!row.active?.enabled||ticket.epoch!==row.active.epoch)return {status:'stale'}
        const next={...row.active,facts:merge(repo,row.active.facts,kept)}
        if(JSON.stringify(next.facts)===JSON.stringify(row.active.facts))return {status:'unchanged'}
        try{await write(key,next,row,signal,true);return {status:'saved'}}
        catch{
          const latest=await read(key,repo,signal)
          if(row.version===latest.version)return {status:'unavailable'}
          row=latest
        }
      }
    }catch{}
    return {status:'unavailable'}
  }
  return {available,supported,operate,capture,remember}
}
