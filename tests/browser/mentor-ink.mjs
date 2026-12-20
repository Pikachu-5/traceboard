// Real local server, snapshot validation and UI. Only Bedrock transport is replaced.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {BedrockRuntimeClient,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'
test('a native model turn sketches a database and writes on the board; undo preserves a human mark',{timeout:60000},async t=>{
  Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'1',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
  const original=BedrockRuntimeClient.prototype.send
  let requests=0
  BedrockRuntimeClient.prototype.send=async function(cmd){
    assert(cmd instanceof ConverseCommand);requests++
    assert(cmd.input.system.map(s=>s.text).join(' ').includes('drawConcept'))
    const wire=JSON.parse(cmd.input.messages[0].content[0].text)
    const p=wire.context.find(s=>s.id==='src/readings.js');assert(p)
    const response={replyKind:'answer',text:'The persistence boundary is a database insert. Each call adds a single reading.',
      citations:[{evidence:p.key,line:1,label:'static',caption:'The insert sends a reading to the database.'}],
      actions:[{type:'drawConcept',id:p.key,shape:'database',text:'Readings database'},{type:'writeNote',id:p.key,text:'One row per reading.'}],tools:[]}
    return {stopReason:'end_turn',usage:{inputTokens:35,outputTokens:21},output:{message:{content:[{text:JSON.stringify(response)}]}}}
  }
  t.after(()=>{BedrockRuntimeClient.prototype.send=original})
  const {createTraceboardServer}=await import('../../server/index.js')
  const server=createTraceboardServer();server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:1400,height:850},reducedMotion:'reduce'})
  page.setDefaultTimeout(10000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.route(url=>url.origin!==origin,r=>r.abort())
  await page.route(origin+'/api/workspace',async r=>r.fulfill({response:await r.fetch({url:origin+'/api/folder',method:'POST',postData:JSON.stringify({name:'Weather station',files:{
    'src/http.js':"import {save} from './readings.js'\nexport const post=(db,row)=>save(db,row)",
    'src/readings.js':"export function save(db,row){ return db.insert('readings',row) }"}})})}))
  await page.goto(origin)
  const rail=page.getByRole('region',{name:'Canvas conversation',exact:true})
  const source=page.locator('svg.diagram .box[aria-label="src/readings.js"]')
  await source.click();await source.press('b')
  const human=page.locator('svg.diagram > rect[stroke="#ff7756"]')
  await human.waitFor();const inkCount=await human.count();assert.equal(inkCount,1)
  const field=rail.getByRole('textbox',{name:'Message Traceboard'})
  await field.fill('Draw the database used in readings.js and write what gets saved.')
  await rail.getByRole('button',{name:'Send message',exact:true}).click()
  const concept=page.locator('svg.diagram .mentor-concept[data-shape="database"]')
  await concept.waitFor()
  assert.match(await concept.getAttribute('aria-label'),/Readings database.*src\/readings.js/)
  assert.equal(await concept.locator('.mentor-glyph').count(),3)
  await page.locator('svg.diagram .mentor-writing').waitFor()
  assert.match(await page.locator('.mentor-writing').getAttribute('aria-label'),/One row per reading/)
  assert((await page.locator('.mentor-writing .mentor-letter').count())>10)
  assert.equal(await concept.locator('.mentor-glyph').first().evaluate(p=>getComputedStyle(p).animationName),'none')
  assert.equal(await page.locator('.mentor-guide .guide-caption').evaluate(el=>getComputedStyle(el).clipPath),'inset(50%)')
  assert.equal(await rail.getByText(/The persistence boundary is a database insert/).count(),1)
  assert.equal(await rail.getByRole('button',{name:/^Open source /}).count(),1)
  assert.equal(requests,1)
  assert((await concept.boundingBox()).width>=150,'database sketch should be readable without zooming')
  if(process.env.TRACEBOARD_INK_SCREENSHOT){
    await mkdir('output',{recursive:true})
    await page.screenshot({path:'output/mentor-native-turn.png'})
  }
  await page.getByRole('button',{name:'Undo canvas turn',exact:true}).click()
  await concept.waitFor({state:'detached'})
  assert.equal(await human.count(),inkCount)
  assert.deepEqual(errors,[])
})

