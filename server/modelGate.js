import {createHash} from 'node:crypto'
import {ApiError,requireValue} from './errors.js'

// US Geo reference rates, USD per million tokens (2026-12-17). Not a bill.
// https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html
// https://aws.amazon.com/opensearch-service/pricing/ (Nova 2 Lite worked example)
const rates={
  'us.amazon.ergo-1.0':[1,3],
  'us.amazon.nova-2-lite-v1:0':[.30,2.50]
}
function cost(model,input,output) {
  const rate=rates[model]
  if (!rate||input===null||output===null) return null
  return Number(((input*rate[0]+output*rate[1])/1e6).toFixed(8))
}
function count(n) { return Number.isSafeInteger(n)&&n>=0?n:null }
export function modelUsage(model,region,metrics={}) {
  const inputTokens=count(metrics.inputTokens),outputTokens=count(metrics.outputTokens)
  const totalTokens=count(metrics.totalTokens)??(inputTokens!==null&&outputTokens!==null?inputTokens+outputTokens:null)
  return {model,region,inputTokens,outputTokens,totalTokens,estimatedUsd:cost(model,inputTokens,outputTokens),
    estimatedUsdBasis:'US standard on-demand reference, 2026-12-17. Before credits, tax or discounts.'}
}
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const limited=()=>new ApiError('Model request limit reached. Wait a minute or trace the source locally.',429,'MODEL_LIMIT',true)
const cancelled=()=>new ApiError('This request was cancelled. Previously submitted usage may still be billed.',409,'MODEL_CANCELLED',true)

// Idempotency is scoped to one actor and snapshot. We never put responses on
// disk or in a shared cache. A disconnected duplicate is not allowed to cancel
// another still-interested client. This is a single-server, not AWS-wide, cap.
export function createModelGate({now=Date.now,ttl=30_000,maxPerMinute=6,
  budgetUsd=Number(process.env.TRACEBOARD_CODE_VISION_USD??5)}={}) {
  const requests=new Map(),timestamps=[],keys=new Map()
  let reserved=0,spent=0,inFlight=0
  function prune() {
    const time=now()
    for (const [id,row] of requests) if (row.expires<=time) requests.delete(id)
    for (const [id,row] of keys) if (row.expires<=time) keys.delete(id)
    while (timestamps.length&&timestamps[0]+60_000<=time) timestamps.shift()
  }
  function clear(user) {
    for (const [key,row] of requests) if (row.user===user) {row.controller.abort();requests.delete(key)}
    for (const [key,row] of keys) if (row.user===user) keys.delete(key)
  }
  function attach(row,signal,duplicate) {
    row.listeners++
    return new Promise((resolve,reject)=>{
      let closed=false
      function finish(callback,value) {
        if (closed) return
        closed=true
        signal.removeEventListener('abort',stop)
        if (!--row.listeners&&!row.settled) row.controller.abort()
        callback(value)
      }
      function stop() {finish(reject,cancelled())}
      signal.addEventListener('abort',stop,{once:true})
      row.work.then(value=>finish(resolve,duplicate?{...value,reused:true}:value),error=>finish(reject,error))
      if (signal.aborted) stop()
    })
  }
  async function run(user,path,body,signal,execute) {
    if (signal.aborted) throw cancelled()
    requireValue(body.consent===true,'Review and approve this paid request first.',403,'CONSENT_REQUIRED')
    prune()
    const {requestId,...payload}=body
    requireValue(requestId===undefined||typeof requestId==='string'&&/^[A-Za-z0-9_-]{8,96}$/.test(requestId),'Invalid request ID.')
    const key=digest([user,path,Object.keys(payload).sort().map(k=>[k,payload[k]])])
    const token=requestId&&digest([user,requestId])
    if (token && keys.has(token))
      requireValue(keys.get(token).key===key,'That request ID was used for a different input.',409,'IDEMPOTENCY_CONFLICT')
    const prior=requests.get(key)
    if (token && !keys.has(token)) {
      if (keys.size>=500) throw limited()
      keys.set(token,{key,user,expires:now()+ttl+50_000})
    }
    if (prior) {
      if (prior.controller.signal.aborted) throw cancelled()
      return attach(prior,signal,true)
    }
    if (inFlight>=2||[...requests.values()].some(r=>!r.settled&&r.user===user)) throw limited()
    const controller=new AbortController()
    const row={user,controller,listeners:0,expires:Infinity,settled:false}
    let hold=0,called=false,reported=false
    const meter={
      begin(model,system,content,maxTokens) {
        controller.signal.throwIfAborted()
        if (called||timestamps.length>=maxPerMinute) throw limited()
        // Conservative byte-based text allowance plus a bounded image allowance.
        const bytes=content.reduce((n,p)=>n+(p.image?8192:Buffer.byteLength(p.text)),Buffer.byteLength(system)+512)
        const estimate=cost(model,bytes,maxTokens)
        if (estimate==null||!Number.isFinite(budgetUsd)||spent+reserved+estimate>budgetUsd)
          throw new ApiError('Code and sketch allowance reached. Static investigation is still available.',429,'MODEL_BUDGET')
        called=true;timestamps.push(now());hold=estimate;reserved+=hold
      },
      record(usage) {
        if (!called||reported) return
        reported=true
        spent+=usage.estimatedUsd??hold
      }
    }
    requests.set(key,row);inFlight++
    row.work=Promise.resolve().then(()=>execute(controller.signal,meter)).then(result=>{
      controller.signal.throwIfAborted()
      row.expires=now()+ttl
      if (token) keys.set(token,{key,user,expires:row.expires})
      return result
    }).catch(error=>{
      if (requests.get(key)===row) requests.delete(key)
      // A timeout or disconnect is not proof that billing stopped. Retain
      // an estimate unless the request was explicitly refused by the provider.
      if (called&&!reported&&!['MODEL_ACCESS','MODEL_LIMIT','MODEL_CONFIGURATION'].includes(error.code)) spent+=hold
      throw error
    }).finally(()=>{reserved-=hold;inFlight--;row.settled=true})
    return attach(row,signal,false)
  }
  return {run,clear,prune}
}
