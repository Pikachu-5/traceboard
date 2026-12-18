// npm run build && node tests/browser/session.mjs
// A browser replay against the real production HTTP app. Only the starting
// workspace is swapped for a local /folder fixture to keep revisions stable.
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'

// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
Object.assign(process.env,{TRACEBOARD_BEDROCK:'0',TRACEBOARD_HOSTED:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../../server/index.js')
if(process.env.TRACEBOARD_TEST_ROOT)process.chdir(process.env.TRACEBOARD_TEST_ROOT)
const server=createTraceboardServer()
server.listen(0,'127.0.0.1');await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const errors=[],calls=[]
let browser,changed=false
const fixture={name:'session-fixture',files:{'api.js':"import './db.js'\nexport const hello=1\n",'db.js':'export const total=3\n'}}
const channel=process.env.TRACEBOARD_BROWSER || (process.platform==='win32'?'msedge':undefined)
try {
  browser=await chromium.launch({channel,headless:true})
  const page=await browser.newPage({viewport:{width:1280,height:820},acceptDownloads:true})
  page.setDefaultTimeout(6500)
  page.on('dialog',dialog=>dialog.accept())
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin){errors.push('Unexpected network access');return route.abort()}
    if(url.pathname.startsWith('/api/'))calls.push(url.pathname)
    if(url.pathname==='/api/workspace') {
      const files=changed?Object.fromEntries(Object.entries(fixture.files).map(([id,text])=>[id,text+'// changed\n'])):fixture.files
      const response=await route.fetch({url:origin+'/api/folder',method:'POST',postData:JSON.stringify({...fixture,files})})
      return route.fulfill({response})
    }
    if(url.pathname.startsWith('/api/') && url.pathname!=='/api/investigate'){
      errors.push('Unexpected service: '+url.pathname)
      return route.abort()
    }
    return route.continue()
  })
  const notes=page.getByRole('region',{name:'Handoff notebook'})
  const btn=(root,name)=>root.getByRole('button',{name,exact:true})
  const click=async name=>btn(notes,name).click()
  const open=async()=>page.locator('header.top .handoff').click()
  const boot=async()=>{
    await page.goto(origin)
    await page.getByRole('button',{name:'Explore repo',exact:true}).click()
    await page.locator('svg.diagram .box').first().waitFor()
  }
  const download=async()=>{
    const pending=page.waitForEvent('download')
    await click('Export JSON')
    return JSON.parse(await readFile(await (await pending).path(),'utf8'))
  }
  await boot()
  await page.getByLabel('Ask about this map').fill('How does the API reach the database?')
  await btn(page,'Investigate map').click()
  await page.getByText('Static investigation',{exact:true}).waitFor()
  await page.getByRole('group',{name:'Canvas walkthrough'}).waitFor()
  if(await btn(page,'Stop walkthrough').count())await btn(page,'Stop walkthrough').click()
  await open()
  await click('Capture board')
  await click('Decision')
  await notes.getByLabel('Author',{exact:true}).fill('Fixture reviewer')
  await notes.getByLabel('Decision',{exact:true}).fill('Skip Redis')
  await notes.getByLabel('Why this approach?',{exact:true}).fill('Avoid a second source of truth.')
  await notes.getByRole('button',{name:/^Cite /}).click()
  await click('Confirm decision')
  await notes.getByText('Decision confirmed.',{exact:true}).waitFor()
  await click('Session')
  await click('How does the API reach the database?')
  await notes.getByLabel('Session summary').fill('Reviewed the API and its import.')
  await click('Save summary')
  await btn(notes,'Replay on map').waitFor()
  await click('Share')
  const first=await download()
  assert(!first.session?.entries?.length && !first.context?.investigation)
  assert.equal(first.brief.references.length,1)
  await notes.getByLabel(/Include saved session/).check()
  const exported=await download()
  assert(exported.session.entries[0].plan.actions.length)
  assert.equal(exported.session.entries[0].summary,'Reviewed the API and its import.')
  await boot()
  await open()
  await click('Restore board')
  await click('Session')
  const before=calls.length
  await click('Replay on map')
  await page.getByRole('group',{name:'Canvas walkthrough'}).waitFor()
  await page.getByRole('button',{name:'Stop walkthrough'}).click()
  assert.equal(calls.length,before,'replay must not contact a service')
  await page.getByLabel('Ask about this map').fill('Why did we skip Redis?')
  await btn(page,'Investigate map').click()
  await page.getByText('Avoid a second source of truth.',{exact:true}).waitFor()
  await page.getByText('Static investigation',{exact:true}).waitFor()
  if(await btn(page,'Stop walkthrough').count())await btn(page,'Stop walkthrough').click()
  changed=true
  await boot()
  await open()
  await notes.getByText('Earlier revisions',{exact:true}).click()
  await notes.locator('summary').filter({hasText:'Skip Redis'}).click()
  await notes.getByText('Needs review · cited source changed',{exact:true}).waitFor()
  await page.setViewportSize({width:360,height:760})
  assert(await notes.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  assert.deepEqual(errors,[])
  console.log('PASS: reviewed action session, redacted export, restored board, offline replay, cited decision recall and stale revision')
  // Hosted UI stub only. The separate HTTP suite exercises the real grant
  // implementation with a fake Cognito verifier, DynamoDB and SQS transport.
  changed=false
  const member='b'.repeat(8)+'-bbbb-bbbb-bbbb-'+ 'b'.repeat(12)
  const owner='a'.repeat(8)+'-aaaa-aaaa-aaaa-'+ 'a'.repeat(12)
  let grant,manifest
  async function teamPage(who) {
    const p=await browser.newPage({viewport:{width:1280,height:800}})
    p.setDefaultTimeout(6500)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('dialog',d=>d.accept())
    await p.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      if(url.origin!==origin){errors.push('Unexpected network access');return route.abort()}
      if(url.pathname==='/api/workspace') {
        const response=await route.fetch({url:origin+'/api/folder',method:'POST',postData:JSON.stringify(fixture)})
        const source=await response.json()
        return route.fulfill({json:{...source,hosted:true,hostingRegion:'ap-southeast-2',...(who===owner?{notebook:exported}:{})}})
      }
      if(url.pathname==='/api/walkthrough') {
        const body=req.postDataJSON()
        const ok=json=>route.fulfill({json})
        if(body.op==='identity')return ok({memberId:who})
        if(who===owner && body.op==='issue' && body.recipient===member && body.approved) {
          grant={id:owner+'.'+body.requestId,recipient:member,revision:body.revision,allowFork:false,
            expiresAt:new Date(Date.now()+60000).toISOString()}
          manifest=body.notebook
          return ok({grant})
        }
        if(who===owner && body.op==='revoke' && body.id===grant.id){grant=null;return ok({revoked:true})}
        if(who===member && grant && body.id===grant.id && body.op==='open')return ok({notebook:manifest,grant})
        if(who===member && grant && body.id===grant.id && body.op==='check')return ok({active:true})
        return route.fulfill({status:403,json:{error:'Access revoked'}})
      }
      if(url.pathname.startsWith('/api/')){errors.push(url.pathname);return route.abort()}
      return route.continue()
    })
    await p.goto(origin)
    await p.getByRole('button',{name:'Explore repo',exact:true}).click()
    await p.locator('header.top .handoff').click()
    const pane=p.getByRole('region',{name:'Handoff notebook'})
    await btn(pane,'Share').click()
    return {p,pane}
  }
  const sender=await teamPage(owner),viewer=await teamPage(member)
  await viewer.pane.getByText('Open a teammate’s walkthrough',{exact:true}).click()
  await btn(viewer.pane,'Show my member ID').click()
  await viewer.pane.getByLabel('member ID',{exact:true}).waitFor()
  await sender.pane.getByLabel(/Include saved session/).check()
  await sender.pane.getByText('Share with one member',{exact:true}).click()
  await sender.pane.getByLabel('Recipient’s member ID').fill(member)
  await btn(sender.pane,'Grant access').click()
  const code=await sender.pane.getByLabel('walkthrough code',{exact:true}).inputValue()
  await viewer.pane.getByLabel('Walkthrough code',{exact:true}).fill(code)
  await btn(viewer.pane,'Open read-only').click()
  await viewer.pane.getByText(/Team walkthrough/).waitFor()
  assert.equal(await btn(viewer.pane,'Fork').count(),0)
  await viewer.pane.getByText('Preview drawing without editing',{exact:true}).click()
  await viewer.pane.getByLabel('Read-only drawing preview').waitFor()
  await btn(viewer.pane,'Share').click()
  assert.equal(await btn(viewer.pane,'Export JSON').count(),0)
  await btn(viewer.pane,'Session').click()
  await btn(viewer.pane,'Replay on map').click()
  await viewer.p.getByRole('group',{name:'Canvas walkthrough'}).waitFor()
  await btn(sender.pane,'Revoke access').click()
  await sender.pane.getByText(/Access revoked/).waitFor()
  await viewer.p.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await viewer.p.locator('header.top .handoff[aria-pressed=false]').count().then(async n=>{
    if(n)await viewer.p.locator('header.top .handoff').click()
  })
  await viewer.pane.getByText(/Access could not be verified/).waitFor()
  await viewer.p.getByRole('group',{name:'Canvas walkthrough'}).waitFor({state:'detached'})
  assert.equal(await viewer.p.evaluate(()=>localStorage.length),0)
  assert.deepEqual(errors,[])
  console.log('PASS: two simulated hosted accounts, recipient read-only preview and replay, revocation clears borrowed guide, no browser persistence')
} finally {
  await browser?.close()
  server.close()
}
