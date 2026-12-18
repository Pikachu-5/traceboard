// node tests/browser/editor-focus.mjs
// Real production UI, in-memory assets and synthetic repository only.
import assert from 'node:assert/strict'
import {build} from 'vite'
import {chromium} from 'playwright'
import {folder} from '../../server/import.js'
import {investigate} from '../../server/investigate.js'

const {output}=await build({configFile:false,logLevel:'error',build:{write:false,emptyOutDir:false}})
const assets=new Map(output.map(a=>['/'+a.fileName,a.code||a.source]))
const repo={...folder({name:'single',files:{
  'src/app.js':"import {catalog} from './other.js'\nexport const lookup = () => catalog\n",
  'src/other.js':"export const catalog = []\n"
}}),snapshotId:'qa',capabilities:{text:false,voice:true,runner:false,sketch:false}}
const origin='http://127.0.0.1:4140'
const browser=await chromium.launch({headless:true,
  channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
try {
  const page=await browser.newPage({viewport:{width:1360,height:840}})
  const errors=[],requests=[]
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){errors.push('External request');return route.abort()}
    if(url.pathname==='/api/workspace')return route.fulfill({json:repo})
    if(url.pathname==='/api/investigate'){
      const body=req.postDataJSON()
      requests.push(body.question)
      const result=investigate(repo,body)
      // Keep the first cue long enough to begin editing during automatic playback.
      result.plan={revision:repo.revision,digest:repo.digest,commit:null,actions:[
        {type:'focus',id:'src/app.js',text:'Look at how the application imports the static catalog and exposes a lookup function before opening the cited source line.'},
        {type:'openSource',id:'src/other.js',line:1}
      ]}
      return route.fulfill({json:result})
    }
    if(url.pathname==='/favicon.ico')return route.fulfill({status:204})
    const body=assets.get(url.pathname==='/'?'/index.html':url.pathname)
    if(!body){errors.push('Unexpected '+url.pathname);return route.abort()}
    return route.fulfill({body,contentType:url.pathname==='/'?'text/html':url.pathname.endsWith('.css')?'text/css':'text/javascript'})
  })
  const btn=name=>page.getByRole('button',{name,exact:true})
  const tabs=page.getByRole('group',{name:'Inspector views'})
  const switchTo=name=>tabs.getByRole('button',{name,exact:true}).click()
  const active=()=>tabs.locator('[aria-pressed=true]').innerText()
  const replayAndAdvance=async()=>{
    await btn('Replay walkthrough').click()
    await page.getByLabel('Action number').filter({hasText:'1 / 2'}).waitFor()
    await btn('Next action').click()
    await btn('Replay walkthrough').waitFor()
  }

  await page.goto(origin)
  await page.getByRole('button',{name:'Explore repo',exact:true}).click()
  await page.locator('svg.diagram .box').first().waitFor()
  await btn('Review microphone access').click()
  await btn('Start voice').waitFor()
  assert.equal(requests.length,0)
  await btn('Close panel').click()

  await page.getByLabel('Ask about this map').fill('Show me the source for lookup')
  await btn('Investigate map').click()
  await page.getByLabel('Action number').filter({hasText:'1 / 2'}).waitFor()
  await btn('Sketch change').click()
  await page.getByLabel('Proposed change').selectOption('insert')
  const draft=page.getByLabel('New component or route')
  await draft.fill('Cache')
  await btn('Replay walkthrough').waitFor({timeout:15000})
  assert.equal(await active(),'Plan')
  assert.equal(await draft.inputValue(),'Cache')
  assert.equal(await draft.evaluate(input=>input===document.activeElement),true)

  await switchTo('Patch')
  const proposed=page.getByLabel('Proposed source')
  await proposed.fill('export const answer = 42')
  await replayAndAdvance()
  assert.equal(await active(),'Patch')
  assert.equal(await proposed.inputValue(),'export const answer = 42')
  await switchTo('Handoff')
  await replayAndAdvance()
  assert.equal(await active(),'Handoff')

  // Preserve both normal paths: an inline citation while investigating, or
  // the full source panel when no editor is open. Replays need no new call.
  await switchTo('Trace')
  await replayAndAdvance()
  assert.equal(await active(),'Trace')
  await page.getByLabel('Source opened by walkthrough').getByText('src/other.js:1').waitFor()
  await btn('Close panel').click()
  await replayAndAdvance()
  assert.equal(await active(),'Source')
  assert.equal(requests.length,1)
  assert.deepEqual(errors,[])
  console.log('PASS: guide preserves Plan, Patch and Handoff, opens Trace citation and standalone Source, and replays offline')
} finally {
  await browser.close()
}
