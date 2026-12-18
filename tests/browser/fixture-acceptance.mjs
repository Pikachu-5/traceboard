// npm run build && node tests/browser/fixture-acceptance.mjs
// Local HTTP + real restricted child. No Docker, untrusted code, models or AWS.
// T09 and T10 exercise external, explicitly simulated evidence, NOT native runs.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {applyPatch} from 'diff'
import {chromium} from 'playwright'
import {cases,search,shuttle} from '../trace-fixtures.js'

// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
Object.assign(process.env,{TRACEBOARD_BEDROCK:'0',TRACEBOARD_HOSTED:'0',
  TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'1',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../../server/index.js')
const {experimentService}=await import('../../server/experiments.js')
if(process.env.TRACEBOARD_EXPERIMENT_TEST_ROOT)process.chdir(process.env.TRACEBOARD_EXPERIMENT_TEST_ROOT)
const backend=experimentService()
const errors=[]
let observeRun
const server=createTraceboardServer({experiments:{...backend,run(...args) {
  const executing=backend.run(...args)
  observeRun?.(executing)
  return executing
}}})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const channel=process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)
let browser

async function open(project) {
  const page=await browser.newPage({viewport:{width:1280,height:840},acceptDownloads:true,serviceWorkers:'block'})
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',async d=>{
    if(!/^(Replace run B with this trace|Discard this proposed diff)/.test(d.message())) {
      errors.push('Unexpected dialog: '+d.message())
      return d.dismiss()
    }
    await d.accept()
  })
  let repo,stale=false
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()), path=url.pathname
    if(url.origin!==origin||path.startsWith('/api/')&&!['/api/workspace','/api/experiment/review','/api/experiment/run'].includes(path)) {
      errors.push('Unexpected network request: '+path)
      return route.abort()
    }
    if(path==='/api/workspace'){
      const response=await route.fetch({url:origin+'/api/folder',postData:JSON.stringify(project)})
      repo=await response.json()
      return route.fulfill({response})
    }
    if(stale && path==='/api/experiment/run') {
      stale=false
      return route.continue({postData:JSON.stringify({...route.request().postDataJSON(),hash:'0'.repeat(64)})})
    }
    return route.continue()
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const download=async name=>{
    const event=page.waitForEvent('download')
    await button(name).click()
    return readFile(await (await event).path(),'utf8')
  }
  await page.goto(origin)
  await page.getByRole('button',{name:'Explore repo',exact:true}).click()
  await button('Handoff').first().waitFor()
  assert.equal(repo.capabilities.runner,false)
  assert.equal(repo.capabilities.fixtureRunner,true)
  return {page,repo,button,download,changeHash:()=>{stale=true}}
}

async function patch() {
  const original='export function cost(n, limit) { return n > limit ? n * 2 : n }\n'
  const candidate=original.replace('>','>=')
  const {page,repo,button,download,changeHash}=await open({name:'cost',files:{'cost.mjs':original}})
  await button('cost.mjs').first().click()
  await page.getByRole('group',{name:'Inspector views'}).getByRole('button',{name:'Patch'}).click()
  const field=name=>page.getByLabel(name,{exact:true})
  const approve=button('Approve and run both')
  const box=page.locator('.experiment')
  const proposal=async text=>{
    await field('Proposed source').fill(text)
    await page.getByText('SHA-256 of this diff').waitFor()
    await page.getByText('Compare in isolation',{exact:true}).click()
    await field('Exported function').fill('cost')
    await field('Arguments (JSON array)').fill('[3,3]')
    await field('Expected result (JSON)').fill('6')
  }
  const review=async()=>{
    await button('Review experiment').click()
    await approve.waitFor()
    assert(await approve.isDisabled())
    await page.getByLabel(/I reviewed the diff/).check()
  }
  await proposal(candidate)
  assert.equal(applyPatch(original,await download('Export patch')),candidate)
  assert.equal(applyPatch(candidate,await download('Export reverse diff')),original)
  await review()
  changeHash()
  const rejected=page.waitForResponse(origin+'/api/experiment/run')
  await approve.click()
  const rejection=await rejected
  assert.equal(rejection.status(),409)
  assert.equal((await rejection.json()).code,'STALE_SOURCE')
  await box.getByText(/The base changed/).waitFor()
  await proposal('import {scale} from "missing-dependency"\n'+candidate.replace('n * 2','scale(n)'))
  await button('Review experiment').click()
  await box.getByText(/Not run: .*No imports/).waitFor()
  assert.equal(await approve.count(),0)
  assert.equal(await box.locator('[data-outcome]').count(),0)
  const blocked=JSON.parse(await download('Export test plan'))
  assert.equal(blocked.type,'experiment-plan')
  assert.equal(blocked.manifest.id,'cost.mjs')
  assert(!blocked.token && !blocked.approvalDigest && !blocked.runs)
  console.log('PASS T08: forward + reverse patch, changed hash rejected (409), unsupported import: plan only.')

  await proposal(candidate)
  const mode=box.getByLabel('Execution mode')
  await mode.selectOption('fault')
  await field('Target / second').fill('201')
  const over=page.waitForResponse(origin+'/api/experiment/review')
  await button('Review experiment').click()
  assert.equal((await over).status(),422)
  await box.getByText(/1.200 attempts/).waitFor()
  assert.equal(await approve.count(),0)
  await field('Target / second').fill('40')
  await review()
  await approve.click()
  await box.getByText('Return value changed',{exact:true}).waitFor()
  const report=JSON.parse(await download('Save evidence'))
  assert.equal(report.manifest.environment.kind,'offline')
  assert.equal(report.comparable,true)
  assert.equal(report.changed,true)
  assert.deepEqual(report.runs.map(r=>[r.status,r.actual,r.stats.branch]),[['fail',3,'else'],['pass',6,'then']])
  for(const {stats:s} of report.runs) {
    assert.deepEqual([s.targetRps,s.attempts,s.injected,s.successes,s.errors],[40,20,4,16,0])
    assert.deepEqual(s.events.filter(e=>e.kind==='fault').map(e=>e.sequence),[5,10,15,20])
    assert.equal(s.attemptsPerSecond,Math.round(20e8/s.elapsedUs)/100)
    assert.equal(s.successesPerSecond,Math.round(16e8/s.elapsedUs)/100)
    assert(s.attemptsPerSecond>0&&s.attemptsPerSecond<=40)
  }
  assert.equal(await box.getByText(/0 calculation errors .* 4 injected faults/).count(),2)
  assert(!report.token && !report.approvalDigest && !report.snapshotId)
  console.log('PASS T15 fixture: 201/s blocked; target 40/s, measured attempts/s and returns/s:',
    report.runs.map(r=>[r.stats.attemptsPerSecond,r.stats.successesPerSecond]),'4 injected skips / 0 calculation errors each.')
  await mode.selectOption('load')
  assert.equal(await box.locator('[data-outcome]').count(),0)
  await field('Attempts').fill('4')
  await field('Target / second').fill('1')
  await review()
  const started=Promise.withResolvers(),done=Promise.withResolvers()
  observeRun=task=>{started.resolve();done.resolve(task)}
  await approve.click()
  await Promise.race([started.promise,box.getByRole('alert').waitFor().then(()=>{throw Error('Run was refused before dispatch')})])
  await box.getByRole('button',{name:'Cancel',exact:true}).click()
  await box.getByText(/requested cleanup/).waitFor()
  const cancelled=await done.promise
  observeRun=null
  assert.deepEqual(cancelled.runs.map(r=>r.status),['cancelled'])
  assert.equal(cancelled.comparable,false)
  await button('Reset to one check').click()
  await review()
  await approve.click()
  await box.getByText('Return value changed',{exact:true}).waitFor()
  const reset=JSON.parse(await download('Save evidence'))
  assert.equal(reset.manifest.fixture.kind,'single')
  assert.deepEqual(reset.runs.map(r=>[r.stats.attempts,r.stats.injected,r.actual]),[[1,0,3],[1,0,6]])
  await button('Discard').click()
  await page.getByRole('region',{name:'Source lines'}).getByText(/return n > limit/).waitFor()
  assert.equal(repo.files['cost.mjs'],original)
  console.log('PASS cancelled in-flight local worker, no candidate run; new single check succeeded, base preserved.')
  await page.close()
}

async function notebook() {
  const {page,repo,button}=await open(cases)
  await button('Handoff').first().click()
  await button('Traces').click()
  const panel=page.getByRole('region',{name:'Handoff notebook'})
  const add=async run=>{
    const chooser=page.waitForEvent('filechooser')
    await button('Import trace').click()
    await (await chooser).setFiles({name:'trace.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(run))})
    await panel.locator('summary').filter({hasText:run.runId}).waitFor()
  }
  return {page,repo,panel,add}
}

async function queries() {
  const {page,repo,panel,add}=await notebook()
  await add(await search(repo,false))
  await panel.getByText(/A: simulated \(reported\)/).waitFor()
  await panel.getByText(/External evidence .*unverified/).waitFor()
  await add(await search(repo,true,43))
  await panel.getByText(/Incompatible runs: different seed/).waitFor()
  assert(await panel.getByRole('button',{name:'Compare',exact:true}).isDisabled())
  await add(await search(repo,true))
  await panel.getByText(/2 different or unmatched events/).waitFor()
  await panel.getByText('FAIL: showing A').waitFor()
  await panel.getByText('PASS: showing B').waitFor()
  const row=panel.locator('.nt-item').filter({hasText:'Skipped stale A; showing B'})
  await row.getByText('Displayed A',{exact:true}).waitFor()
  await row.getByRole('button',{name:'search.mjs:2'}).first().click()
  await page.locator('.source-view h3[title="search.mjs"]').waitFor()
  await page.locator('.source-code .current').getByRole('button',{name:'Select line 2'}).waitFor()
  assert.match(await page.locator('.source-code .current').innerText(),/view\.displayed = query/)
  console.log('PASS T09 external simulation: mismatched seed blocked; guard A -> B, changed write opens search.mjs:2.')
  await page.close()
}

async function bookings(reverse) {
  const {page,repo,panel,add}=await notebook()
  await add(shuttle(repo,true,reverse))
  await add(shuttle(repo,false,reverse,true))
  await panel.getByText(/3 different or unmatched events/).waitFor()
  const first=reverse?'June':'Kai'
  await panel.getByText('Seat: '+first,{exact:true}).waitFor()
  await panel.getByText('Seat: empty',{exact:true}).waitFor()
  for(const status of ['PASS','FAIL'])await panel.getByText(status+': first arrival '+first+' must board').waitFor()
  const gap=panel.locator('.nt-item').filter({hasText:'Unmatched external event'})
  for(const label of ['Missing event','Gap: 1 missing before this event','Unresolved parent span',/Unmapped .*not-indexed/])
    await gap.getByText(label).waitFor()
  assert.equal(await gap.getByRole('button').count(),0)
  console.log('PASS T10 external simulation: FIFO '+first+', no promotion failed, orphan + sequence gap visible.')
  await page.close()
}

try {
  browser=await chromium.launch({headless:true,channel})
  await patch()
  await queries()
  await bookings(false)
  await bookings(true)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
