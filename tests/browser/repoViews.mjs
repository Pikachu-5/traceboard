// node tests/browser/repoViews.mjs -- production bundle, indexed synthetic
// source only, no credentials, remote requests or executed imported code.
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build} from 'vite'
import {chromium} from 'playwright'
import {folder} from '../../server/import.js'

const input=folder({name:'model-lab',files:{
  'train.py':'# small fixture\nimport torch\nfrom model import Net\nfrom data import batch\noptimizer.step()\n',
  'model.py':'import torch\nfrom attention import Block\nclass Net(nn.Module):\n    def forward(self, tokens): pass',
  'attention.py':'class Block(nn.Module): pass',
  'data.py':'import tiktoken\ndef batch(): pass',
  'sample.py':'from model import Net\nmodel.generate()'
}})
const {output}=await build({logLevel:'error',build:{write:false}})
const bundle=new Map(output.map(o=>[o.fileName,o.code??o.source]))
const browser=await chromium.launch({headless:true,channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
const errors=[],unexpected=[]
const page=await browser.newPage({viewport:{width:1366,height:820}})
page.setDefaultTimeout(6000)
page.on('pageerror',err=>errors.push(err.message))
page.on('dialog',dialog=>dialog.accept())
const origin='http://localhost:45376'
await page.route('**/*',route=>{
  const {origin:host,pathname}=new URL(route.request().url())
  if (host===origin) {
    if (pathname==='/api/workspace') return route.fulfill({json:input})
    const name=pathname==='/'?'index.html':pathname.slice(1)
    const body=bundle.get(name)
    if (body) return route.fulfill({body,contentType:name.endsWith('.css')?'text/css':name.endsWith('.js')?'application/javascript':'text/html'})
    if (name==='favicon.ico') return route.fulfill({status:204})
  }
  unexpected.push(pathname);return route.abort()
})
const modes=page.getByRole('group',{name:'Visualization',exact:true})
const button=name=>page.getByRole('button',{name,exact:true})
const shot=async name=>{
  if(process.env.TRACEBOARD_SCREENSHOTS==='1') {
    const path=join(tmpdir(),'traceboard-views-'+process.pid+'-'+name+'.png')
    await page.screenshot({path})
    console.log(path)
  }
}
const ready=async mode=>{
  const native=page.locator('select.rv-picker')
  await native.waitFor({state:'attached'})
  const glide=page.locator('.rv-glide').getByRole('combobox',{name:'Visualization'})
  if (await native.isVisible()) await native.selectOption(mode)
  else if(await glide.isVisible()){
    await glide.click()
    await page.getByRole('option',{name:mode[0].toUpperCase()+mode.slice(1),exact:true}).click()
  }else await modes.getByRole('button',{name:mode[0].toUpperCase()+mode.slice(1),exact:true}).click()
  await page.locator('.rv-modes button[aria-pressed="true"]').filter({hasText:new RegExp('^'+mode+'$','i')}).waitFor({state:'attached'})
  await page.locator('svg.diagram .box').first().waitFor()
}
try {
  await page.goto(origin)
  await modes.waitFor()
  await shot('architecture')
  await button('View source evidence').click()
  await page.getByRole('region',{name:'Source evidence for this view'}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.rv-evidence').count(),0)
  await ready('flow')
  assert.ok(await page.locator('svg.diagram .wire').count())
  await ready('sequence')
  await page.locator('.rv-note').waitFor()
  await shot('sequence')
  await button('View source evidence').click()
  await page.locator('.rv-evidence li button').first().click()
  await page.locator('.source-code .current').filter({hasText:'from model import Net'}).waitFor()
  await button('Close panel').click()
  await ready('dependencies')
  await button('model.py').click()
  await page.getByRole('button',{name:/Inspect selected source model\.py/}).click()
  await button('Open full file').click()
  await button('What if?').click()
  await page.getByLabel('Proposed change').selectOption('insert')
  await page.getByLabel('New component or route').fill('Cache')
  await button('Close panel').click()
  await ready('impact')
  await page.locator('.rv-note').waitFor()
  await ready('compare')
  await page.locator('.rv-pair').filter({hasText:'Cache'}).waitFor()
  assert.equal(await page.locator('svg.diagram .box[aria-label="Cache"]').count(),0)
  await shot('compare')
  for (const width of [320,390,768,1024,1366]) {
    await page.setViewportSize({width,height:760})
    await ready('architecture')
    await ready('compare')
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.rv-row,.rv-pair,.repo-views,.map-head')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className||n.nodeName))
    assert.deepEqual(overflow,[],'Overflow at '+width+': '+overflow)
    if (width===390) await shot('phone')
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(unexpected,[])
  console.log('PASS: all map modes, line jumps, proposed component, 320–1366 px, no external requests')
} catch (e) {
  console.error({errors,unexpected})
  await shot('failure')
  throw e
} finally {await browser.close()}
