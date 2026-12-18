// npm run build && node tests/browser/change-review.mjs
// Exercise the default task-first workflow, not the advanced map entry.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {chromium} from 'playwright'

Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',
  TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../../server/index.js')
const server=createTraceboardServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const fixture={name:'Review sample',files:{
  'src/cart.js':"import {total} from './orders.js'\nexport const count=items=>total(items)\n",
  'src/orders.js':'export function total(items){return items.length}\n',
  'tests/orders.test.js':"import '../src/orders.js'\n"
}}
const button=(root,name)=>root.getByRole('button',{name,exact:true})
const errors=[]
let browser
try{
  browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||
    (process.platform==='win32'?'msedge':undefined),headless:true})
  const page=await browser.newPage({viewport:{width:1366,height:820},reducedMotion:'reduce'})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin){errors.push('Unexpected network: '+url.origin);return route.abort()}
    if(url.pathname==='/api/workspace')return route.fulfill({response:await route.fetch({
      url:origin+'/api/folder',method:'POST',postData:JSON.stringify(fixture)
    })})
    if(url.pathname.startsWith('/api/')&&url.pathname!=='/api/investigate'){
      errors.push('Unexpected service: '+url.pathname);return route.abort()
    }
    return route.continue()
  })
  await page.goto(origin)
  const question=page.getByRole('textbox',{name:'Your question'})
  await question.waitFor()
  assert.equal(await page.getByRole('group',{name:'Inspector views'}).count(),0)
  await question.fill('Where does the cart get its total?')
  const done=page.waitForResponse(r=>r.url().endsWith('/api/investigate')&&r.ok())
  await button(page,'Trace this change').click()
  const outcome=await (await done).json()
  assert(outcome.steps.some(s=>s.id==='src/cart.js'||s.id==='src/orders.js'))
  const citation=page.getByRole('button',{name:/^Open source for step \d+:/}).first()
  await citation.click()
  await page.locator('.source-view').waitFor()
  const stages=page.getByRole('navigation',{name:'Change review stages'})
  await button(stages,'Sketch change').click()
  await page.getByLabel('Proposed change').waitFor()
  await button(stages,'Share handoff').click()
  await page.getByRole('region',{name:'Handoff notebook'}).waitFor()
  await button(page,'Explore repo').click()
  await page.locator('svg.diagram .box').first().waitFor()
  await button(page,'Change review').click()
  await stages.waitFor()
  await button(page,'New question').click()
  await question.waitFor()
  assert.equal(await question.inputValue(),'')
  assert.equal(await question.evaluate(el=>document.activeElement===el),true)
  assert.deepEqual(errors,[])
  console.log('PASS: task-first trace, source citation, proposal, handoff, and full map')
}finally{
  await browser?.close()
  await new Promise(done=>server.close(done))
}
