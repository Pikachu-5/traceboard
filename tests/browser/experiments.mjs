// npm run build && node tests/browser/experiments.mjs
// Real browser + HTTP + snapshot/approval controller, mocked Docker transport.
// Only the synthetic values below are used. No model, mic, AWS, or guest runs.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {applyPatch} from 'diff'
import {chromium} from 'playwright'
import {experimentService} from '../../server/experiments.js'
// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
process.env.TRACEBOARD_BEDROCK='0'
process.env.TRACEBOARD_HOSTED='0'
const {createTraceboardServer}=await import('../../server/index.js')
if(process.env.TRACEBOARD_EXPERIMENT_TEST_ROOT)process.chdir(process.env.TRACEBOARD_EXPERIMENT_TEST_ROOT)
const observations=[],errors=[]
const original='export function add(a,b){return a-b}\n'
const candidate=original.replace('a-b','a+b')
const experiments=experimentService({
  env:{TRACEBOARD_RUNNER:'1',TRACEBOARD_NODE_IMAGE:'sha256:'+'2'.repeat(64)},
  runner:{async check(){},async execute({payload}){
    assert(!Object.hasOwn(payload,'expected'))
    const source=Object.fromEntries(payload.files)['math.mjs']
    observations.push(source)
    return {code:0,stdout:JSON.stringify({kind:'return',value:source===original?-1:5}),stderr:'Fixture diagnostic.'}
  }}
})
const server=createTraceboardServer({experiments})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const channel=process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)
let browser
try {
  browser=await chromium.launch({channel,headless:true})
  const page=await browser.newPage({viewport:{width:1280,height:760},acceptDownloads:true})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',d=>d.accept())
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin || /\/api\/(?:ask|patch|sketch|github)$/.test(url.pathname)){
      errors.push('Unexpected network request: '+url.pathname)
      return route.abort()
    }
    if(url.pathname==='/api/workspace'){
      const response=await route.fetch({url:origin+'/api/folder',postData:JSON.stringify({
        name:'math',files:{'math.mjs':original,'tests/math.test.mjs':'// Synthetic test\n'}
      })})
      return route.fulfill({response})
    }
    return route.continue()
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const download=async name=>{
    const done=page.waitForEvent('download')
    await button(name).click()
    return readFile(await (await done).path(),'utf8')
  }
  await page.goto(origin)
  await page.getByLabel('Workspace options',{exact:true}).click()
  await page.getByRole('button',{name:'Explore repo',exact:true}).click()
  await button('math.mjs').first().click()
  await page.getByRole('group',{name:'Inspector views'}).getByRole('button',{name:'Patch'}).click()
  await page.getByLabel('Proposed source').fill(candidate)
  await page.getByText('SHA-256 of this diff').waitFor()
  assert.equal(applyPatch(original,await download('Export patch')),candidate)
  assert.equal(applyPatch(candidate,await download('Export reverse diff')),original)
  await page.getByText('Compare in isolation',{exact:true}).click()
  await page.getByLabel('Exported function').fill('add')
  await page.getByLabel('Arguments (JSON array)').fill('[2,3]')
  await page.getByLabel('Expected result (JSON)').fill('5')
  await button('Review experiment').click()
  const approve=button('Approve and run both')
  await approve.waitFor()
  assert(await approve.isDisabled())
  await page.getByLabel(/I reviewed the diff/).check()
  await page.getByLabel('Time limit per copy').selectOption('3')
  assert.equal(await approve.count(),0)
  assert.equal(observations.length,0)
  await button('Review experiment').click()
  await approve.waitFor()
  assert(await approve.isDisabled())
  await page.getByLabel(/I reviewed the diff/).check()
  await approve.click()
  await page.getByText('Return value changed',{exact:true}).waitFor()
  assert.deepEqual(observations,[original,candidate])
  const report=JSON.parse(await download('Save evidence'))
  assert.equal(report.manifest.limits.seconds,3)
  assert(!report.token && !report.snapshotId && !report.approvalDigest)
  assert.deepEqual(report.runs.map(r=>r.status),['fail','pass'])
  await page.setViewportSize({width:360,height:760})
  await page.getByRole('region',{name:'Experiment evidence'}).waitFor()
  assert(await page.locator('.patch').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await page.getByLabel('Proposed source').fill(candidate+'// more\n')
  assert.equal(await page.getByText('Return value changed',{exact:true}).count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS local browser: reversible diff, explicit approval, reset, pair, export, mobile layout; mocked Docker transport.')
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
