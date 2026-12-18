import {Graph,Node,Status} from '@strands-agents/sdk/multiagent'
import {createReader,TOOL_LIMIT} from './agentPlans.js'
import {investigate} from './investigate.js'
import {ApiError,unavailable} from './errors.js'

const TURN_MS=48_000
const READ_CONCURRENCY=2
const interrupted=()=>unavailable('The investigation could not be completed. No actions were applied.')

// A Strands node may appear in a trace. Keep input, output, errors and state
// free of source, prompts, notes and tool results. Per-turn closures (never
// session storage or shared agents) hold the actual data and approved client.
class PrivateNode extends Node {
  #work
  constructor(id,work) {
    super(id,{})
    this.#work=work
  }
  async *handle(_input,_state,{cancelSignal}) {
    return await this.#work(cancelSignal)
  }
}

export async function investigationGraph({invoke,ground,repo,question,decisions,signal}) {
  const timer=AbortSignal.timeout(TURN_MS)
  const cancelSignal=signal?AbortSignal.any([timer,signal]):timer
  const started=performance.now()
  const visited=new Set(),toolResults=[]
  let response,review,report,read,failure
  function check() {
    if (signal?.aborted) throw new ApiError('The request was cancelled. Previously submitted usage may still be billed.',409,'MODEL_CANCELLED',true)
    if (timer.aborted||performance.now()-started>=TURN_MS) throw new ApiError('The investigation timed out.',504,'MODEL_TIMEOUT',true)
  }
  function node(id,run) {
    return new PrivateNode(id,async abort=>{
      try {
        check()
        if (failure||visited.has(id)) return {status:Status.FAILED}
        visited.add(id)
        abort.throwIfAborted()
        await run(abort)
        check()
        return {}
      } catch (error) {
        // Don't let the SDK log raw errors. Fail this edge, and release
        // nothing to the caller until every selected branch has succeeded.
        failure??=error instanceof ApiError?error:interrupted()
        return {status:Status.FAILED}
      }
    })
  }

  // Fixed DAG: only the first node can invoke a provider. A bad citation,
  // action or tool invalidates the entire envelope before any read can start.
  const planner=node('plan',async abort=>{response=await invoke(abort)})
  const validator=node('ground',()=>{review=ground(response.output)})
  const index=node('index',()=>{
    const {steps,requests}=review
    // A free-form turn needn't trigger a second, keyword-based investigation.
    // Materialize the local index report only for a requested read; release
    // no invented source, static action plan or tool result for a clarification.
    if(review.replyKind&&!requests.length){
      report={revision:repo.revision,digest:repo.digest,commit:repo.commit,activity:[],checks:[],gaps:[],
        impact:{upstream:[],downstream:[]},budget:{used:0,limit:TOOL_LIMIT},provenance:{strategy:'reviewed-canvas-turn'}}
      return
    }
    const first=steps[0]
    const targets=[...new Set([...requests,...steps].map(r=>r.id))].filter(id=>id!==first.id)
    report=investigate(repo,{question,id:first.id,line:first.line,targets})
    if (requests.length) read=createReader(repo,report,decisions)
  })
  // The model chooses only allowlisted tool/evidence pairs, never node
  // names, functions or edges. Preserve planner order, not scheduling order.
  const slots=Array.from({length:TOOL_LIMIT},(_,i)=>node('read-'+(i+1),()=>{
    toolResults[i]=read(review.requests[i])
  }))
  const stages=[planner,validator,index]
  const graph=new Graph({
    id:'traceboard-review',nodes:[...stages,...slots],
    edges:[['plan','ground'],['ground','index'],...slots.map(({id},i)=>({
      source:'index',target:id,handler:()=>i<review.requests.length
    }))],
    maxSteps:stages.length+TOOL_LIMIT,maxConcurrency:READ_CONCURRENCY,timeout:TURN_MS
  })
  check()
  let result
  try {
    result=await graph.invoke('reviewed turn',{cancelSignal})
  } catch {
    check()
    throw failure??interrupted()
  }
  check()
  if (failure) throw failure
  if (result.status!==Status.COMPLETED||!report||result.results.length!==stages.length+review.requests.length||
      !review.requests.every((_,i)=>toolResults[i])) throw interrupted()
  return {report,review,usage:response.usage,toolResults,graphSteps:result.results.length}
}
