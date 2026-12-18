import React,{useEffect,useRef,useState} from 'react'
import {MessageSquarePlus,Download,FlaskConical,Square} from 'lucide-react'
import {download} from './evidence.js'
import {sensitive} from './investigation.js'
import {suggestedTests} from './workspace.js'
import './experiment.css'

const short = digest => digest?.slice(0,12)
const label = {pass:'Matched',fail:'Failed',blocked:'Blocked',error:'Error',reported:'Reported',skipped:'Skipped',
  'timed-out':'Timed out',cancelled:'Cancelled'}
function save(repo,name,data){
  download('traceboard-'+name+'-'+repo.revision+'.json',JSON.stringify({version:1,type:name,...data},null,2),repo,name)
}

const modes={
  native:'Native check · local Docker',single:'Integer fixture · one check',
  load:'Fixture load',timing:'Fixture delay',fault:'Fixture faults'
}

function Profile({manifest:m}) {
  const f=m.fixture
  if(!f) return null
  return <div className="experiment-profile">
    <strong>{modes[f.kind]}</strong>
    <small>{m.environment.kind==='hosted'?'Hosted · '+(m.environment.region||'region not set'):'Offline'} · {m.adapter}
      {m.environment.version&&m.environment.kind==='hosted'?' · v'+m.environment.version:''}</small>
    {f.targetRps&&<small>{f.samples} attempts per copy · target {f.targetRps}/s
      {f.kind==='timing'?' · '+f.delayMs+' ms delay per sample':''}
      {f.kind==='fault'?' · skip every '+f.every+' attempts':''}</small>}
    <small>Restricted arithmetic, not native code. No service traffic.</small>
  </div>
}

function Measurements({stats:s}) {
  return <div className="experiment-measures">
    {s.targetRps&&<>
      <small>Target {s.targetRps}/s</small>
      <strong>{s.attemptsPerSecond}/s measured</strong>
      <small>{s.successesPerSecond} returns/s · {s.attempts} attempts in {(s.elapsedUs/1000).toFixed(2)} ms</small>
      <small>{s.errors} calculation errors · {s.injected} injected faults</small>
      <small>p95 {(s.p95Us/1000).toFixed(3)} ms · excludes skipped samples</small>
    </>}
    {['then','else'].includes(s.branch)&&<small>Observed {s.branch} branch only</small>}
    <details>
      <summary>Fixture events ({s.events.length})</summary>
      <pre>{s.events.map(e=>'#'+e.sequence+' +'+e.offsetUs+' μs · '+e.kind+' · '+e.durationUs+' μs').join('\n')}</pre>
    </details>
  </div>
}

function Pair({repo,report,note,line}) {
  const {runs,manifest,pairId,coverage,comparable,changed}=report
  const title=comparable ? (changed?'Return value changed':'Same return value') : 'Inconclusive comparison'
  const summary=runs.map(r=>(r.side==='base'?'Base':'Candidate')+': '+r.status+' ('+r.assertions+' checked)').join('. ')
  const measured=runs.filter(r=>r.stats?.targetRps).map(({side,stats:s})=>
    side+': target '+s.targetRps+'/s, measured '+s.attemptsPerSecond+' attempts/s; '+s.errors+' calculation errors, '+s.injected+' injected faults.')
  const caption=[title,summary,...measured,'Diff '+manifest.patchHash,'Pair '+pairId,coverage].join('\n')
  return <section className="experiment-results" aria-label="Experiment evidence">
    <strong role="status">{title}</strong>
    <Profile manifest={manifest}/>
    <div className="experiment-pair">
      {runs.map(r=><section key={r.runId} data-outcome={r.status}>
        <small>{r.side==='base'?'Original':'Proposed'} · {r.durationMs} ms</small>
        <strong>{r.stats&&r.status==='pass'?'Return matched':label[r.status]||'Unknown'}</strong>
        {Object.hasOwn(r,'actual')&&<pre>{JSON.stringify(r.actual,null,2)}</pre>}
        {r.suite&&<small>{r.suite.total} cases · {r.suite.failed} failed · {r.suite.errors} errors · {r.suite.skipped} skipped</small>}
        <small>{r.reason}</small>
        {r.stats&&<Measurements stats={r.stats}/>}
        <small>{manifest.fixture?'':('Exit '+(r.exitCode??'unknown')+' · ')}{r.assertions} checked</small>
        {r.log&&<details><summary>Guest log</summary><pre>{r.log}</pre></details>}
      </section>)}
    </div>
    {runs.length<2&&<p>Stopped before the second copy. No comparison was made.</p>}
    <p>{coverage}</p>
    <div className="row">
      <button className="secondary" onClick={()=>save(repo,'experiment',{pairId,manifest,runs,coverage,comparable,changed})}><Download/>Save evidence</button>
      {note&&<button onClick={()=>note({id:manifest.id,line,caption,kind:'note'})}><MessageSquarePlus/>Discuss result</button>}
    </div>
  </section>
}

function Review({manifest:m,repo}) {
  const [inspect,setInspect]=useState(m.id)
  return <>
    <p>One change to <b>{m.id}</b>: <code>{short(m.baseHash)}</code> → <code>{short(m.candidateHash)}</code></p>
    <Profile manifest={m}/>
    {m.fixture&&<>
      <small>{m.limits.seconds} seconds per copy · {m.limits.heapMiB} MiB old-generation heap · {m.limits.outputBytes/1024} KiB output</small>
      {m.environment.kind==='hosted'&&<p>Approval sends only the selected source copies and test inputs to the restricted worker. One budget slot covers up to two billed invocations, each capped at {m.limits.invocationSeconds} seconds and {m.limits.memoryMiB} MiB. Cancelling cannot recall a dispatched job.</p>}
    </>}
    <details>
      <summary>Review {m.files.length} input {m.files.length===1?'file':'files'} and limits</summary>
      {!m.fixture&&<p>No network or dependency installs. Each disposable guest gets {m.limits.cpus} CPU, {m.limits.memoryMiB} MiB, {m.limits.pids} processes, {m.limits.seconds} seconds and {m.limits.outputBytes/1024} KiB of output.</p>}
      <pre>{JSON.stringify(m.check,null,2)}</pre>
      <p>The runner receives these files and your test input. Check for secrets before approving.</p>
      <pre>{m.files.map(f=>f.id+' · '+short(f.hash)).join('\n')}</pre>
      <label>Inspect original input
        <select value={inspect} onChange={e=>setInspect(e.target.value)}>
          {m.files.map(f=><option key={f.id} value={f.id}>{f.id}</option>)}
        </select>
      </label>
      <pre>{repo.files[inspect]}</pre>
      {!m.fixture&&<>
        <small>Seed {m.seed} applies to the language's default random generator, not clocks or system randomness.</small>
        <small>Image ID: {m.imageDigest||'Not configured'}</small>
      </>}
      <small>Harness: {m.harnessHash}</small>
      <small>Test fixture: {m.fixtureDigest}</small>
    </details>
    <button className="secondary" onClick={()=>save(repo,'experiment-plan',{manifest:m})}><Download/>Export test plan</button>
  </>
}

export default function Experiment({repo,id,after,patch,proposal,post,note}) {
  const py=id.endsWith('.py')
  const file=repo.nodes.find(n=>n.id===id)
  const tests=[...new Set([...(proposal?.tests||[]),...suggestedTests(repo,id)])]
    .filter(n=>py?n.endsWith('.py'):/\.[cm]?js$/.test(n))
  const symbols=[...new Set((file?.symbols||[]).map(s=>s.name).filter(name=>/^[A-Za-z_]\w{0,79}$/.test(name)))]
  const [selected,setTest]=useState(!symbols.length&&tests.length?tests[0]:'')
  const [mode,setMode]=useState(repo.hosted||repo.capabilities?.fixtureRunner&&!repo.capabilities?.runner?'single':'native')
  const [samples,setSamples]=useState(20),[rate,setRate]=useState(40)
  const [every,setEvery]=useState(5),[delay,setDelay]=useState(10)
  const restricted=mode!=='native',test=restricted?'':selected
  const [symbol,setSymbol]=useState(symbols[0]||(!py?'default':''))
  const [args,setArgs]=useState('[]'),[expected,setExpected]=useState('')
  const [seconds,setSeconds]=useState(8),[approved,setApproved]=useState(false)
  const [busy,setBusy]=useState(''),[issue,setIssue]=useState('')
  const [review,setReview]=useState(null),[report,setReport]=useState(null)
  const request=useRef(null)
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{
    if (review?.state!=='ready') return
    const timer=setTimeout(()=>{
      setReview(null);setApproved(false)
      setIssue('This review expired. Check the current inputs again.')
    },Math.max(0,review.expiresAt-Date.now()))
    return ()=>clearTimeout(timer)
  },[review])
  if (!/\.(?:[cm]?js|py)$/.test(id)||file?.role==='test') return <p>Only small JavaScript and Python implementation files can run. Export the patch to check other projects separately.</p>
  function invalidate(){
    setApproved(false);setIssue('');setReview(null);setReport(null)
  }
  function input(){
    let check={testId:test}
    if(!test){
      try { check={symbol:symbol.trim(),args:JSON.parse(args),expected:JSON.parse(expected)} }
      catch { throw Error('Enter an argument array and an expected value as JSON. Put quotes around strings.') }
      if(!Array.isArray(check.args))throw Error('Arguments must be a JSON array, for example [2, 3].')
    }
    if(restricted) {
      if(!check.args.every(Number.isSafeInteger)||!Number.isSafeInteger(check.expected))
        throw Error('This fixture accepts only safe integer arguments and a safe integer expectation.')
      check.fixture={kind:mode}
      if(mode!=='single')Object.assign(check.fixture,{samples:Number(samples),targetRps:Number(rate)})
      if(mode==='fault')check.fixture.every=Number(every)
      if(mode==='timing')check.fixture.delayMs=Number(delay)
    }
    if(sensitive(after)||sensitive(JSON.stringify(check)))throw Error('Remove possible credentials from the edit and test before review.')
    return {snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null,
      id,hash:file.hash,after,patchHash:patch.hash,seconds,scenario:proposal?.scenario||'',invariant:proposal?.invariant||'',...check}
  }
  async function execute(run) {
    if (request.current || run && (!approved||review?.state!=='ready')) return
    const c=request.current=new AbortController()
    setBusy(run?'Running original and proposed copies.':'Checking the experiment.')
    setIssue('');setReport(null);setReview(null);setApproved(false)
    try {
      const body=input()
      if (run) Object.assign(body,{token:review.token,approvalDigest:review.approvalDigest,approved:true})
      const result=await post(run?'experiment/run':'experiment/review',body,c.signal)
      if (c.signal.aborted) return
      const m=result.manifest
      if (m && (m.id!==id || m.digest!==repo.digest || m.patchHash!==patch.hash || m.baseHash!==file.hash))
        throw Error('The response does not match the current diff. Review it again.')
      if(run && result.state==='finished' && m && Array.isArray(result.runs))setReport(result)
      else if(!run && (result.state==='blocked' || result.state==='ready' && m && result.token && result.approvalDigest))setReview(result)
      else throw Error('No valid comparison was returned.')
    } catch(e) {
      setIssue(c.signal.aborted?(run&&repo.hosted?'Stopped waiting. Any dispatched job remains time-limited and may be billed.':'Stopped waiting and requested cleanup. No result recorded.'):e.message)
    } finally {
      if(request.current===c) { setBusy('');request.current=null }
    }
  }
  return <details className="experiment">
    <summary><FlaskConical/>Compare in isolation</summary>
    <p>{restricted?(repo.capabilities?.fixtureRunner?
      'Only one pure integer function per file, checked in a separate restricted interpreter. This does not run the project.':
      'The restricted worker is unavailable for this account. You can still review and export a test plan.'):
      !repo.capabilities?.runner?'The local runner is off. You can still review and export a test plan.':
      'Use reviewed, trusted projects only. No imported code runs until you approve.'}</p>
    <small>Review sends your edit and check to this Traceboard server, not to a model.</small>
    <fieldset disabled={!!busy} onChange={invalidate}>
      <label>Execution mode
        <select value={mode} onChange={e=>setMode(e.target.value)}>
          {Object.entries(modes).filter(([k])=>!repo.hosted||k!=='native').map(([k,name])=><option key={k} value={k}>{name}</option>)}
        </select>
      </label>
      {restricted?<small>One {py?'def':'export function'} with a single return. Use integers, +, −, *, parentheses or one conditional. No calls, imports or other statements. Up to 4 KiB per file.</small>:<label>Check
        <select value={test} onChange={e=>setTest(e.target.value)}>
          <option value="">Compare a function's return value</option>
          {tests.map(path=><option key={path} value={path}>{path}</option>)}
        </select>
      </label>}
      {restricted&&mode!=='single'&&<>
        <div className="experiment-fields">
          <label>Attempts<input type="number" min="2" max="128" step="1" value={samples} onChange={e=>setSamples(e.target.value)}/></label>
          <label>Target / second<input type="number" min="1" max="200" step="1" value={rate} onChange={e=>setRate(e.target.value)}/></label>
        </div>
        {mode==='fault'&&<label>Skip every Nth attempt<input type="number" min="2" max={samples} value={every} onChange={e=>setEvery(e.target.value)}/></label>}
        {mode==='timing'&&<label>Delay per attempt (ms)<input type="number" min="1" max="50" value={delay} onChange={e=>setDelay(e.target.value)}/></label>}
        <small>Same input each time. Up to 128 attempts, 200/s and 4 seconds of planned pacing. No external traffic.</small>
        <button type="button" className="secondary" onClick={()=>{setMode('single');setSamples(20);setRate(40);setEvery(5);setDelay(10);invalidate()}}>Reset to one check</button>
      </>}
      {test?<p>Runs {py?'Python unittest':'the Node test runner'} with no extra dependencies. Guest counters are diagnostic, not verified assertions.</p>:<>
        <label>Exported function
          <input list="experiment-functions" value={symbol} maxLength={80} onChange={e=>setSymbol(e.target.value)} placeholder="Function name"/>
        </label>
        <datalist id="experiment-functions">{symbols.map(name=><option key={name} value={name}/>)}</datalist>
        <label>Arguments (JSON array)<input value={args} maxLength={4096} onChange={e=>setArgs(e.target.value)} placeholder="[2, 3]"/></label>
        <label>Expected result (JSON)<input value={expected} maxLength={4096} onChange={e=>setExpected(e.target.value)} placeholder={restricted?'5':'5 or "hello"'}/></label>
        <small>One exact check per copy. The expected value stays outside both guests.</small>
      </>}
      <label>Time limit per copy<select value={seconds} onChange={e=>setSeconds(Number(e.target.value))}>
        {[3,8,15].map(n=><option key={n} value={n}>{n} seconds</option>)}
      </select></label>
    </fieldset>
    {busy?<div className="row"><p role="status">{busy}</p><button onClick={()=>request.current?.abort()}><Square/>Cancel</button></div>:
      <button className="secondary" disabled={!test&&(!symbol.trim()||!args.trim()||!expected.trim())} onClick={()=>execute(false)}>Review experiment</button>}
    {issue&&<p role="alert">{issue}</p>}
    {review?.state==='blocked'&&<p className="warning" role="status">Not run: {review.reason}</p>}
    {review?.manifest&&<Review manifest={review.manifest} repo={repo}/>}
    {review?.state==='ready'&&review.manifest.fixture&&<small>Review covers both copies and this exact profile. Any input change requires a new review.</small>}
    {review?.state==='ready'&&<>
      <label className="experiment-consent">
        <input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/>
        I reviewed the diff, test and file list. {repo.hosted?'I authorize the two billed, restricted fixture runs.':'I authorize these two local isolated runs.'}
      </label>
      <button className="primary" disabled={!approved} onClick={()=>execute(true)}>Approve and run both</button>
    </>}
    {report&&<Pair {...{repo,report,note}} line={proposal?.line||1}/>}
  </details>
}
