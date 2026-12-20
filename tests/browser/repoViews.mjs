// node tests/browser/repoViews.mjs -- production bundle, indexed synthetic
// source only, no credentials, remote requests or executed imported code.
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdir} from 'node:fs/promises'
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
const page=await browser.newPage({viewport:{width:1366,height:820},hasTouch:true})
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
const views=page.getByRole('region',{name:'Map views'})
const picker=views.getByRole('combobox',{name:/^Canvas view:/})
const choices=['Architecture','Flow','Dependencies','Sequence','Impact','Compare']
const button=name=>page.getByRole('button',{name,exact:true})
const shot=async name=>{
  if(process.env.TRACEBOARD_SCREENSHOTS==='1') {
    const dir=process.env.TRACEBOARD_VIEW_SHOTS||tmpdir()
    await mkdir(dir,{recursive:true})
    const path=join(dir,'traceboard-views-'+process.pid+'-'+name+'.png')
    await page.screenshot({path})
    console.log(path)
  }
}
const ready=async mode=>{
  const label=choices.find(name=>name.toLowerCase()===mode)
  await picker.click()
  await views.getByRole('option',{name:label,exact:true}).click()
  await views.getByRole('combobox',{name:'Canvas view: '+label,exact:true}).waitFor()
  await page.locator('svg.diagram .box').first().waitFor()
}
async function checkMenu(width){
  assert.equal(await views.getByRole('combobox').count(),1,'one visible picker at '+width)
  assert.equal(await views.getByRole('button',{name:new RegExp('^('+choices.join('|')+')$')}).count(),0)
  await picker.press('Enter')
  const list=views.getByRole('listbox')
  const options=list.getByRole('option')
  assert.deepEqual(await options.allTextContents(),choices)
  assert.equal(await list.getByRole('option',{selected:true}).innerText(),'Architecture')
  await list.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))))
  const blocked=await options.evaluateAll(opts=>opts.filter(el=>{
    const b=el.getBoundingClientRect()
    return !el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
  }).map(el=>el.textContent))
  assert.deepEqual(blocked,[],'each view must be reachable in open menu at '+width)
  if([320,390,1366].includes(width))await shot('picker-'+width)
  await picker.press('End')
  const activeText=()=>picker.evaluate(el=>document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent)
  assert.equal(await activeText(),'Compare')
  await picker.press('Escape')
  assert.equal(await picker.getAttribute('aria-label'),'Canvas view: Architecture')
  assert(await picker.evaluate(el=>el===document.activeElement))
  // Leave a stationary cursor where the first option is about to appear.
  // Its pointerover must not overwrite the keyboard's newly active option.
  const chip=await picker.boundingBox()
  await page.mouse.move(chip.x+25,chip.y+chip.height+22)
  await picker.press('ArrowDown');await picker.press('d')
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await activeText(),'Dependencies')
  await picker.press('Enter')
  await views.getByRole('combobox',{name:'Canvas view: Dependencies',exact:true}).waitFor()
  if(width<=390){
    await picker.tap();await views.getByRole('option',{name:'Flow',exact:true}).tap()
    await views.getByRole('combobox',{name:'Canvas view: Flow',exact:true}).waitFor()
  }
}
try {
  await page.goto(origin)
  await picker.waitFor()
  await page.locator('svg.diagram .box').first().waitFor()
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
    await checkMenu(width)
    await ready('compare')
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.rv-row,.rv-pair,.repo-views,.map-head')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className||n.nodeName))
    assert.deepEqual(overflow,[],'Overflow at '+width+': '+overflow)
    if (width===390) await shot('phone')
  }
  await page.emulateMedia({forcedColors:'active'})
  const systemPicker=views.getByRole('combobox',{name:'Canvas view',exact:true})
  assert.equal(await views.getByRole('combobox').count(),1)
  await systemPicker.selectOption('flow')
  assert.equal(await systemPicker.inputValue(),'flow')
  await page.emulateMedia({forcedColors:'none'})
  await views.getByRole('combobox',{name:'Canvas view: Flow',exact:true}).waitFor()
  assert.deepEqual(errors,[])
  assert.deepEqual(unexpected,[])
  console.log('PASS: one six-view picker, pointer/keyboard selection and dismissal, native high contrast, evidence line jumps and proposed comparison at 320–1366 px, no external requests')
} catch (e) {
  console.error({errors,unexpected})
  await shot('failure')
  throw e
} finally {await browser.close()}
