// Opt-in paid check. Keep this outside automatic test and browser globs.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {cp, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright'

if (process.argv[2] !== '--approve-synthetic-turn') {
  throw Error('One paid US Ergo turn on synthetic files requires --approve-synthetic-turn')
}
Object.assign(process.env, {
  TRACEBOARD_HOSTED:'0', TRACEBOARD_BEDROCK:'1', TRACEBOARD_GUIDE:'0',
  TRACEBOARD_RUNNER:'0', TRACEBOARD_FIXTURE_RUNNER:'0', TRACEBOARD_CODE_VISION_USD:'0.10'
})
const {createTraceboardServer}=await import('../server/index.js')
const server=createTraceboardServer()
const root=process.cwd()
const fixture=await mkdtemp(join(tmpdir(),'traceboard-live-'))
let browser
try {
  await cp(join(root,'dist'),join(fixture,'dist'),{recursive:true})
  await mkdir(join(fixture,'src'))
  await writeFile(join(fixture,'src','handler.js'),"import {get} from './store.js'\nexport const handle = () => get()")
  await writeFile(join(fixture,'src','store.js'),'export function get(){return 42}')
  process.chdir(fixture)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER ||
    (process.platform==='win32'?'msedge':undefined)})
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route(url=>url.origin!==origin,route=>route.abort())
  await page.goto(origin)
  const button=name=>page.getByRole('button',{name,exact:true})
  await button('src/handler.js').click()
  await page.getByRole('group',{name:'Inspector views'}).getByRole('button',{name:'Trace',exact:true}).click()
  await page.getByLabel('Investigation question').fill('Trace the flow from handler.js to store.js. Highlight the path and explain the return value.')
  await button('Review for AI').click()
  const response=page.waitForResponse(origin+'/api/ask',{timeout:60000})
  await page.getByRole('button',{name:/Send \d+ to Bedrock/}).click()
  const res=await response
  const report=await res.json()
  assert.equal(res.status(),200,report.error || 'Investigation failed')
  assert.equal(report.provenance.orchestration,'strands-graph')
  assert.equal(report.provenance.actions,'model')
  assert.equal(report.budget.modelCalls,1)
  assert.ok(report.plan.actions.length)
  assert.ok(report.steps.every(s=>['src/handler.js','src/store.js'].includes(s.id)))
  const guide=page.getByRole('group',{name:'Canvas walkthrough'})
  await guide.waitFor()
  await button('Undo AI turn').click()
  await guide.waitFor({state:'hidden'})
  assert.deepEqual(errors,[])
  console.log('Live canvas and undo passed',report.plan.actions.map(a=>a.type),report.usage)
} finally {
  await browser?.close()
  if(server.listening)await new Promise(resolve=>server.close(resolve))
  process.chdir(root)
  await rm(fixture,{recursive:true,force:true})
}
