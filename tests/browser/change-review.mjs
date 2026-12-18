// npm run build && node tests/browser/change-review.mjs
// Default intern workflow with real local source and no model or authoring form.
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
  const composer=page.getByRole('textbox',{name:'Message Traceboard'})
  await composer.waitFor()
  await button(page,'Show me where to start').waitFor()
  assert.equal(await page.getByRole('group',{name:'Inspector views'}).count(),0)
  const first=page.waitForResponse(r=>r.url().endsWith('/api/investigate')&&r.ok())
  await button(page,'Show me where to start').click()
  const outcome=await (await first).json()
  assert(outcome.steps.some(s=>s.id==='src/cart.js'||s.id==='src/orders.js'))
  await page.getByRole('button',{name:/^Open source .*:[0-9]+$/}).first().waitFor()
  await button(page,'Handoff').click()
  const handoff=page.getByRole('dialog',{name:'Engineer handoff'})
  await handoff.getByText('Bedrock is off. No report was generated.',{exact:true}).waitFor()
  assert.equal(await handoff.getByRole('textbox').count(),0,'the handoff is a report, never a manual decision form')
  assert.equal(await page.getByRole('region',{name:'Handoff notebook'}).count(),0)
  await button(handoff,'Close handoff').click()
  await handoff.waitFor({state:'hidden'})
  await composer.waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS: real repo first step and honest no-model handoff, no decision forms or outbound calls')
}finally{
  await browser?.close()
  await new Promise(done=>server.close(done))
}
