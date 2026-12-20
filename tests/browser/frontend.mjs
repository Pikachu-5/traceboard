// npm run build && node tests/browser/frontend.mjs
// On Windows pick an installed browser via TRACEBOARD_BROWSER=msedge (default)
// or TRACEBOARD_BROWSER=chrome. No real login, microphone, GitHub or Bedrock access.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,mkdtemp,readFile,rmdir,unlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {chromium} from 'playwright'
import {applyPatch} from 'diff'

// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
process.env.TRACEBOARD_BEDROCK='0'
process.env.TRACEBOARD_HOSTED='0'
const {createTraceboardServer}=await import('../../server/index.js')
const server=createTraceboardServer()
server.listen(Number(process.env.TRACEBOARD_UI_PORT||0),'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const directory=await mkdtemp(join(tmpdir(),'traceboard-ui-'))
const fixture={
  'src/cart.js':"import {total} from './orders.js'\nexport const count=items=>total(items)\n",
  'src/orders.js':'export function total(items){return items.length}\n',
  'tests/orders.test.js':"import '../src/orders.js'\n",
  'passwords.json':'{"fixture":true}',
  'readme.md':'Sample cart'
}
const channel=process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)
const errors=[],badRequests=[],modelRequests=[]
let browser
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const view=(page,name)=>button(page.getByRole('group',{name:'Inspector views'}),name)
async function shot(page,name){
  if(process.env.TRACEBOARD_SCREENSHOTS==='1')await page.screenshot({path:'output/playwright/frontend-'+name+'.png'})
}
async function openPage(width=1366,height=820,mock=false) {
  const page=await browser.newPage({viewport:{width,height},acceptDownloads:true})
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',dialog=>dialog.accept())
  let signIn=mock
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){badRequests.push(url.origin);return route.abort()}
    const action=url.pathname.split('/').at(-1)
    if(mock&&action==='workspace'&&signIn)return route.fulfill({status:401,json:{login:true}})
    if(mock&&action==='login'){signIn=false;return route.fulfill({json:{}})}
    if(mock&&action==='workspace'){
      const response=await route.fetch(),data=await response.json()
      return route.fulfill({json:{...data,capabilities:{...data.capabilities,text:true,sketch:true,patch:true}}})
    }
    if(['ask','sketch','patch'].includes(action)) {
      const body=req.postDataJSON()
      if(!mock||!body.consent){badRequests.push(action);return route.abort()}
      modelRequests.push({action,body})
      if(action==='ask'){
        const [pack]=JSON.parse(body.context)
        const plan={revision:body.revision,commit:null,actions:[
          {type:'focus',id:pack.id,text:'Focus on a cited fixture file.'},
          {type:'circle',id:pack.id,text:'Circle only the reviewed dependency.'},
          {type:'annotate',id:pack.id,text:'Stubbed canvas annotation.'},
          {type:'openSource',id:pack.id,line:pack.line}
        ]}
        return route.fulfill({json:{plan,answer:JSON.stringify({steps:[{evidence:pack.key,label:'hypothesis',caption:'Stubbed citation for UI checks.'}]})}})
      }
      if(action==='sketch')return route.fulfill({json:{caption:'Stubbed sketch.',index:-1}})
      return route.fulfill({json:{id:body.id,hash:body.hash,after:'// UI stub only\n',verified:false,tests:['Inspect the fixture.'],summary:'Stubbed draft',rollback:'Discard.'}})
    }
    if(action==='github') {badRequests.push(action);return route.abort()}
    return route.continue()
  })
  await page.goto(origin)
  if(mock){
    await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid')
    await page.getByLabel('Password',{exact:true}).fill('test-only')
    await button(page,'Sign in').click()
  }
  await button(page,'Explore repo').click()
  await page.locator('svg.diagram .box').first().waitFor()
  return page
}

async function draw(page,tool,start,end) {
  if(tool==='Draw box')await button(page,'Workspace tools').click()
  await button(page,tool).click()
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(...end,{steps:12})
  await page.mouse.up()
}

async function download(page,action) {
  const done=page.waitForEvent('download')
  await action()
  return readFile(await (await done).path(),'utf8')
}

async function desktop(){
  const page=await openPage()
  await shot(page,'home')
  await page.keyboard.press('Control+k')
  await page.getByLabel('Search repository').fill('workspace')
  await page.locator('.results button').first().waitFor()
  await button(page,'Close explorer').click()
  await button(page,'Open repo').click()
  await page.getByLabel('Local folder',{exact:true}).setInputFiles(directory)
  assert.equal(await page.locator('dialog .checklist input:checked').count(),4)
  const imported=page.waitForRequest('**/api/folder')
  await button(page,'Map selected files').click()
  const payload=(await imported).postDataJSON()
  assert(!Object.hasOwn(payload.files,'passwords.json'))
  const cart=button(page,'src/cart.js')
  await cart.waitFor()
  await shot(page,'fixture')
  let rect=await cart.boundingBox()
  const edge=7
  await draw(page,'Draw box',[rect.x-edge,rect.y-edge],[rect.x+rect.width+edge,rect.y+rect.height+edge])
  await page.locator('svg.diagram > rect').waitFor()
  await button(page,'Undo').click()
  assert.equal(await page.locator('svg.diagram > rect').count(),0)
  await button(page,'Workspace tools').click()
  await button(page,'Redo').click()
  await page.keyboard.press('Escape')
  await button(page,'Select or move files').click()
  rect=await cart.boundingBox()
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2)
  await page.mouse.down();await page.mouse.move(rect.x+rect.width/2+15,rect.y+rect.height/2+9,{steps:6});await page.mouse.up()
  assert((await cart.boundingBox()).x>rect.x+10)
  await button(page,'Workspace tools').click()
  const svg=await download(page,()=>button(page,'Export SVG').click())
  assert(svg.includes('cart.js')&&!svg.includes('<script'))
  await cart.click()
  await button(page,'Select line 2').click()
  await button(page,'Note').click()
  await page.getByLabel('Chapter note').fill('Keep the cart count contract.')
  await button(page,'Add chapter').click()
  await button(page,'Play').click()
  await button(page,'Pause').click()
  await button(page,'Open full source').click()
  await page.getByLabel('Ask about this map').fill('What happens if we remove total?')
  await button(page,'Investigate map').click()
  await page.getByText('Static investigation',{exact:true}).waitFor()
  await shot(page,'walkthrough')
  await view(page,'Plan').click()
  await page.getByLabel('Proposed change').selectOption('insert')
  await page.getByLabel('New component or route').fill('Add an adapter')
  await page.getByLabel('What must remain true?').fill('Count is a number')
  await page.getByLabel('Scenario').fill('Empty cart returns zero')
  await page.getByLabel('Rollback').fill('Revert the adapter')
  await shot(page,'plan')
  await button(page,'Edit copy').click()
  const edited=fixture['src/cart.js']+'// adapter proposal\n'
  await page.getByLabel('Proposed source').fill(edited)
  await page.getByText('SHA-256 of this diff').waitFor()
  const patch=await download(page,()=>button(page,'Export patch').click())
  assert.equal(applyPatch(fixture['src/cart.js'],patch),edited)
  await view(page,'Handoff').click()
  await button(page,'Capture board').click()
  await button(page,'Share').click()
  const initial=JSON.parse(await download(page,()=>button(page,'Export JSON').click()))
  assert(!initial.context.patch&&!initial.context.investigation)
  await page.getByLabel(/Include patch text/).check()
  await page.getByLabel(/Include investigation/).check()
  const json=await download(page,()=>button(page,'Export JSON').click())
  const saved=JSON.parse(json)
  assert.equal(saved.context.canvas.marks.length,1)
  assert.equal(saved.context.canvas.pins.length,1)
  assert.equal(saved.context.proposal.operation,'insert')
  assert.equal(saved.context.patch.hash,createHash('sha256').update(patch).digest('hex'))
  assert(saved.context.investigation.steps.length>0)
  await page.getByLabel('Import handoff or trace').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(json)})
  await button(page,'Restore board').click()
  await view(page,'Patch').click()
  await page.getByText('Restored diff',{exact:true}).waitFor()
  assert.equal(await page.getByLabel('Proposed source').count(),0)
  await shot(page,'restored')
  await page.close()
  console.log('PASS desktop: scope, diagram, drawings, pin, undo/redo, source, tour, trace, plan, patch, handoff and restore')
}

async function mobile() {
  const page=await openPage(390,844)
  await shot(page,'phone')
  if((await page.locator('.scope small').innerText()).includes('folders')) {
    await page.locator('svg.diagram .box').first().click()
    await page.locator('.scope small').filter({hasText:'files'}).waitFor()
  }
  await page.locator('svg.diagram .box').first().click()
  await page.locator('.source-code').waitFor()
  await shot(page,'phone-source')
  for(const width of [320,360,390,768,1024,1366]) {
    await page.setViewportSize({width,height:760})
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.top,.inspector,.tabs,.map-head,.ask')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className||n.nodeName))
    assert.deepEqual(overflow,[],'Unexpected overflow at '+width+': '+overflow.join(', '))
  }
  await page.close()
  console.log('PASS responsive: 320/360/390/768/1024/1366')
}

async function stubs(){
  const page=await openPage(1280,800,true)
  await page.locator('svg.diagram .box').first().click()
  await view(page,'Trace').click()
  await page.getByLabel('Investigation question').fill('Which module declares this?')
  await button(page,'Review for AI').click()
  assert.equal(modelRequests.length,0)
  await page.getByRole('button',{name:/Send \d+ to Bedrock/}).click()
  await page.getByText('Stubbed citation for UI checks.').waitFor()
  assert(modelRequests[0].body.snapshotId&&modelRequests[0].body.revision)
  const walkthrough=page.getByRole('group',{name:'Canvas walkthrough'})
  await walkthrough.waitFor()
  assert.equal(await button(walkthrough,'Follow path').getAttribute('aria-pressed'),'true')
  await button(walkthrough,'Undo canvas turn').waitFor()
  await button(walkthrough,'Undo canvas turn').click()
  assert.equal(await page.locator('.box.ai-focus').count(),0)
  await button(page,'Close panel').click()
  const map=await page.locator('svg.diagram').boundingBox()
  await draw(page,'Draw',[map.x+40,map.y+60],[map.x+100,map.y+120])
  await button(page,'Interpret ink').click()
  assert.equal(modelRequests.length,1)
  await button(page,'Send to Bedrock').click()
  await page.getByText('Stubbed sketch.').waitFor()
  await button(page,'Dismiss').click()
  await button(page,'Select or move files').click()
  await page.keyboard.press('Control+k')
  await page.getByLabel('Search repository').fill('src/elk.js')
  await page.locator('.results button').first().click()
  await view(page,'Patch').click()
  await page.getByText('Generate a proposed edit',{exact:true}).click()
  await page.locator('.patch details textarea').fill("password = 'test-only-not-a-credential'")
  assert(await button(page,'Review and send').isDisabled())
  await page.locator('.patch details textarea').fill('Add a fixture comment')
  assert.equal(modelRequests.length,2)
  await button(page,'Review and send').click()
  await page.getByText('Stubbed draft',{exact:true}).waitFor()
  assert.deepEqual(modelRequests.map(r=>r.action),['ask','sketch','patch'])
  assert(modelRequests.every(r=>r.body.consent===true))
  await page.close()
  console.log('PASS mocked only: 401 → sign-in → reload, opt-in text, sketch and patch; no external network')
}

try {
  for(const dir of ['src','tests'])await mkdir(join(directory,dir))
  for(const [id,text] of Object.entries(fixture))await writeFile(join(directory,id),text)
  browser=await chromium.launch({headless:true,channel})
  await desktop()
  await mobile()
  await stubs()
  assert.deepEqual(errors,[])
  assert.deepEqual(badRequests,[])
} catch(e) {
  const page=browser?.contexts().at(-1)?.pages()[0]
  if(page) {
    await shot(page,'failed')
    console.error('Visible alerts:',await page.getByRole('alert').allTextContents())
  }
  console.error({errors,badRequests})
  throw e
} finally {
  await browser?.close()
  server.close()
  // Remove only the fixture files created above, never imported source.
  for(const id of Object.keys(fixture))await unlink(join(directory,id)).catch(()=>{})
  for(const dir of ['src','tests',''])await rmdir(join(directory,dir)).catch(()=>{})
}
