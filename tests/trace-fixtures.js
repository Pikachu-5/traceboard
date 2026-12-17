// T09 / T10: trusted synthetic cases, outside the app and outside either runner.
// Calls below use ONLY these fixed test functions. The snippets are copied into
// a browser project as data for source jumps; nothing from an import is invoked.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {identity} from '../src/evidence.js'
import {editPreview} from '../src/workspace.js'

const hash=value=>createHash('sha256').update(value).digest('hex')
const harnessHash=hash(readFileSync(new URL(import.meta.url)))
const text=fn=>'export '+fn.toString().replaceAll('\r\n','\n')+'\n'

const unguarded=function write(view,query) {
  view.displayed = query
}
const guarded=function write(view,query) {
  if (query === view.latest) view.displayed = query
}
const withPromotion=function cancel(booking) {
  booking.seat = booking.waiting.shift() ?? null
}
const noPromotion=function cancel(booking) {
  booking.seat = null
}

export const cases={
  name:'acceptance',
  files:{'search.mjs':text(unguarded),'shuttle.mjs':text(withPromotion)}
}

function recorder(repo,id,fn,scenario,inputs,seed) {
  const changed=text(fn)!==cases.files[id]
  if (repo.files[id]!==cases.files[id]) throw Error('Use the synthetic source snapshot.')
  const patchHash=changed ? hash(editPreview(repo,id,text(fn)).diff) : 'base'
  const fixtureDigest=hash(JSON.stringify(inputs))
  const runId=[scenario,fixtureDigest.slice(0,8),seed,changed?'candidate':'base'].join('-')
  const events=[]
  function record(request,kind,summary,line=1) {
    const sequence=events.length+1
    events.push({eventId:runId+'-'+sequence,worker:'fixture',sequence,request,kind,
      symbol:fn.name,id,line,summary})
  }
  return {record,run:{...identity(repo),type:'trace',version:1,origin:'external acceptance fixture',
    mode:'simulated',runId,scenario,patchHash,harnessHash,fixtureDigest,
    imageDigest:'no image: '+process.version+' '+process.platform,adapter:'synthetic-node-v1',
    limits:'two fixed inputs, no I/O',seed:String(seed),events}}
}

// Start A before B but resolve B first. Deliberately avoid wall-clock races.
export async function search(repo,useGuard,seed=42) {
  const write=useGuard?guarded:unguarded
  const {record,run}=recorder(repo,'search.mjs',write,'latest-query',['A','B'],seed)
  const view={displayed:null,latest:null}
  const pending=new Map()
  async function query(key) {
    view.latest=key
    record(key,'call','Started '+key)
    await new Promise(resolve=>pending.set(key,resolve))
    record(key,'complete','Completed '+key)
    const previous=view.displayed
    write(view,key)
    record(key,'write',previous===view.displayed ?
      'Skipped stale '+key+'; showing '+view.displayed : 'Displayed '+view.displayed,2)
  }
  const a=query('A'),b=query('B')
  if (seed%2===0) {
    pending.get('B')();await b
    pending.get('A')();await a
  } else {
    pending.get('A')();await a
    pending.get('B')();await b
  }
  record('latest','assert',(view.displayed===view.latest?'PASS':'FAIL')+': showing '+view.displayed)
  return run
}

export function shuttle(repo,promote,reverse=false,withGap=false) {
  const cancel=promote?withPromotion:noPromotion
  const arrivals=reverse?['June','Kai']:['Kai','June']
  const {record,run}=recorder(repo,'shuttle.mjs',cancel,'shuttle-fifo',arrivals,42)
  const booking={seat:'Sam',waiting:[]}
  for (const name of arrivals) {
    booking.waiting.push(name)
    record(name,'arrival',name+' joined the waitlist')
  }
  record(booking.seat,'cancel','Cancelled '+booking.seat)
  cancel(booking)
  record('seat','write','Seat: '+(booking.seat??'empty'),2)
  const ok=booking.seat===arrivals[0] && booking.waiting.length===1 && booking.waiting[0]===arrivals[1]
  record('seat','assert',(ok?'PASS':'FAIL')+': first arrival '+arrivals[0]+' must board')
  if (withGap) {
    // Deliberately incomplete external record. This is not an observable claim
    // about the app or the simulator: the predecessor and source are absent.
    run.events.push({eventId:'orphan',worker:'external',sequence:2,request:'unmatched',
      symbol:'audit',kind:'notice',summary:'Unmatched external event',parent:'absent',
      id:'not-indexed.mjs',line:1})
  }
  return run
}
