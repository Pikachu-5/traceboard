// node tests/browser/canvas.mjs
// Rebuild the real app in memory and intercept every request. No test
// dependencies, model calls, local repositories or microphone input are sent.
import assert from 'node:assert/strict'
import {build} from 'vite'
import {chromium} from 'playwright'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {folder} from '../../server/import.js'
import {investigate} from '../../server/investigate.js'

const api='src/api.js',client='src/client.js',db='src/db.js',docs='docs/readme.md'
const repo={...folder({name:'catalog',files:{
  [api]:"import {lookup} from './client.js'\nexport const load=()=>lookup()\n",
  [client]:"import {records} from './db.js'\nexport const lookup=()=>records.length",
  [db]:'export const records=[]',[docs]:'Documentation'
}}),snapshotId:'fixture',capabilities:{text:false,voice:false,sketch:false}}
const actions=[
  {type:'focus',id:api,text:'Start with the request handler.'},
  {type:'highlight',ids:[api,client]},{type:'dim',ids:[docs]},
  {type:'trace',ids:[api,client,db]},{type:'circle',id:client},
  {type:'annotate',id:client,text:'Reads the record count.'},
  {type:'connect',source:api,target:db,text:'Proposed direct lookup'},
  {type:'openSource',id:client,line:2},
  {type:'switchView',view:'sequence'}, {type:'expand',id:client},
  {type:'collapse'},{type:'compare'},{type:'restore'}
]
const bundle=await build({configFile:false,logLevel:'error',build:{write:false,emptyOutDir:false}})
const assets=new Map(bundle.output.map(a=>['/'+a.fileName,a.code||a.source]))
const origin='http://127.0.0.1:4140'
const browser=await chromium.launch({headless:true,
  channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
const issues=[],calls=[]
const page=await browser.newPage({viewport:{width:1366,height:820}})
page.setDefaultTimeout(7000)
page.on('pageerror',e=>issues.push(e.message))
page.on('dialog',d=>d.accept())
await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),path=url.pathname
  if (url.origin!==origin) {issues.push('Unexpected external request');return route.abort()}
  if (path==='/api/workspace') return route.fulfill({json:repo})
  if (path==='/api/investigate') {
    const body=route.request().postDataJSON()
    calls.push(body.question)
    const result=investigate(repo,body)
    if (body.question==='Guided test') result.plan={revision:repo.revision,digest:repo.digest,commit:null,actions}
    if (body.question==='Invalid') result.plan={revision:'stale',commit:null,actions}
    return route.fulfill({json:result})
  }
  if (path==='/favicon.ico') return route.fulfill({status:204})
  const body=assets.get(path==='/'?'/index.html':path)
  if (!body) {issues.push('Unexpected request: '+path);return route.abort()}
  return route.fulfill({body,contentType:path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css'})
})
const button=name=>page.getByRole('button',{name,exact:true})
const ask=async text=>{
  await page.getByLabel('Ask about this map').fill(text)
  await button('Investigate map').click()
}
const active=page.getByRole('group',{name:'Canvas walkthrough'})
const diagram=page.locator('svg.diagram')
async function shot(name) {
  if (process.env.TRACEBOARD_SCREENSHOTS==='1') {
    const path=join(tmpdir(),'traceboard-canvas-'+name+'.png')
    await page.screenshot({path})
    console.log(path)
  }
}
async function next(n) {
  await button('Next action').click()
  await active.locator('strong').filter({hasText:new RegExp('^'+n+' / ')}).waitFor()
  await diagram.waitFor()
}
try {
  await page.goto(origin)
  await page.getByLabel('Workspace options',{exact:true}).click()
  await page.getByRole('button',{name:'Explore repo',exact:true}).click()
  await diagram.waitFor()
  const rect=await diagram.boundingBox()
  const draw=async()=>{
    const b=await diagram.boundingBox()
    await button('Workspace tools').click()
    await button('Draw box').click()
    await page.mouse.move(b.x+11,b.y+12)
    await page.mouse.down()
    await page.mouse.move(b.x+43,b.y+47,{steps:5})
    await page.mouse.up()
    await button('Select or move files').click()
  }
  assert(rect.width>400)
  await draw()
  await page.locator('svg.diagram > rect').waitFor()
  const original=await diagram.getAttribute('viewBox')
  await ask('Guided test')
  await page.locator('.box.ai-focus').waitFor()
  await button('Stop walkthrough').click()
  const paused=await diagram.getAttribute('viewBox')
  await page.waitForTimeout(1230)
  assert.equal(await diagram.getAttribute('viewBox'),paused)
  assert.equal(await active.locator('strong').innerText(),'1 / 13')
  await button('Resume walkthrough').click()
  await active.locator('strong').filter({hasText:'2 / 13'}).waitFor()
  await button('Stop walkthrough').click()
  assert.equal(await page.locator('.box.ai-highlight').count(),2)
  await next(3)
  assert.equal(await page.locator('.box.ai-dim').count(),1)
  await next(4)
  assert.equal(await page.locator('.wire.ai-trace').count(),2)
  await next(5)
  await page.locator('.guide-overlay .ai-circle').waitFor()
  await next(6)
  await page.locator('.guide-overlay .ai-note').waitFor()
  await next(7)
  await page.locator('.guide-overlay .ai-proposal').waitFor()
  await page.waitForTimeout(420)
  await shot('proposal')
  await next(8)
  await page.getByLabel('Source opened by walkthrough').getByText('src/client.js:2').waitFor()
  await next(9)
  await page.getByRole('combobox',{name:'Canvas view: Sequence',exact:true}).waitFor()
  await next(10)
  await diagram.locator('desc').filter({hasText:'Files near '+client+'.'}).waitFor({state:'attached'})
  await next(11)
  await diagram.locator('desc').filter({hasText:'Repository overview.'}).waitFor({state:'attached'})
  await next(12)
  await page.getByRole('combobox',{name:'Canvas view: Compare',exact:true}).waitFor()
  await next(13)
  await page.getByRole('combobox',{name:'Canvas view: Architecture',exact:true}).waitFor()
  assert.equal(await diagram.getAttribute('viewBox'),original)
  assert.equal(await page.locator('svg.diagram > rect').count(),1)
  await button('Replay walkthrough').click()
  await page.locator('.box.ai-focus').waitFor()
  await button('Stop walkthrough').click()
  await draw()
  assert.equal(await button('Follow path').getAttribute('aria-pressed'),'false')
  await button('Undo canvas turn').click()
  await active.waitFor({state:'detached'})
  await diagram.waitFor()
  assert.equal(await page.locator('svg.diagram > rect').count(),2)
  assert.equal(await diagram.getAttribute('viewBox'),original)
  assert.equal(await page.locator('.guide-overlay').count(),0)
  assert.deepEqual(calls,['Guided test'])
  await button('Close panel').click()
  await ask('Invalid')
  await page.getByRole('alert').filter({hasText:'another revision'}).waitFor()
  assert.equal(await active.count(),0)
  await button('Dismiss walkthrough error').click()
  await button('Close panel').click()
  await ask('Walk me through the request flow')
  await active.waitFor()
  await button('Stop walkthrough').click()
  await page.setViewportSize({width:390,height:844})
  await diagram.waitFor()
  const board=await diagram.boundingBox(),panel=await page.locator('.inspector').boundingBox()
  assert(board.height>120&&board.y+board.height<=panel.y,'Trace must leave the map and Stop control visible')
  await shot('phone-trace')
  await button('Close panel').click()
  for(const width of [320,360,390,768,1024,1366]) {
    await page.setViewportSize({width,height:760})
    await diagram.waitFor()
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.guide,.guide-actions,.board,.map-head,.rv-row')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className||n.nodeName))
    assert.deepEqual(overflow,[],'Unexpected overflow at '+width+': '+overflow.join(', '))
    if (width===390) await shot('phone')
  }
  await page.evaluate(()=>window.dispatchEvent(new Event('traceboard:clear-guide')))
  await active.waitFor({state:'detached'})
  assert.deepEqual(issues,[])
  console.log('PASS: all 13 actions, pause/resume/replay, independent undo, free view, revision rejection, static planner, responsive controls and revocation')
} catch (e) {
  await shot('failed')
  console.error({issues,calls,alerts:await page.getByRole('alert').allTextContents(),
    guide:await page.locator('.guide-summary').allTextContents()})
  throw e
} finally {
  await browser.close()
}
