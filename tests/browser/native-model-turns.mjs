// Native composer -> reviewed HTTP turn -> actual runtime -> bounded canvas. Only
// model output is simulated; no account, external calls, or source execution.
import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {chromium} from 'playwright'
import {BedrockRuntimeClient,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'

test('native turns share only reviewed context; model decides question, action, or change',{timeout:75000},async t=>{
  Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'1',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
  const requests=[],endpoints=[],errors=[]
  const original=BedrockRuntimeClient.prototype.send
  BedrockRuntimeClient.prototype.send=async function(command,{abortSignal}){
    assert(command instanceof ConverseCommand)
    const wire=JSON.parse(command.input.messages[0].content[0].text)
    requests.push(wire)
    const key=wire.context[0]?.key
    const kind=requests.length===1?'clarify':requests.length===2?'answer':'suggestChange'
    if(requests.length===6)return {stopReason:'max_tokens',usage:{inputTokens:12,outputTokens:34}}
    if(requests.length===4){
      return new Promise((_,reject)=>abortSignal.addEventListener('abort',()=>reject(abortSignal.reason),{once:true}))
    }
    const out={replyKind:kind,text:['Which call site do you mean?','The store adds the line items.','Consider isolating rounding.'][requests.length-1],
      citations:key?[{evidence:key,line:1,label:'static',caption:'Reviewed indexed code.'}]:[],
      actions:kind==='answer'?[{type:'circle',id:key}]:[],tools:[]}
    if(requests.length===5){
      const pack=wire.context.find(p=>p.id==='src/prices.js')
      Object.assign(out,{text:'Here is a draft.',preference:'I prefer descriptive names',
        citations:[{evidence:pack.key,line:1,label:'static',caption:'This multiplies price by quantity.'}],
        proposal:{evidence:pack.key,summary:'Name the unit price',tests:['Check totals'],rollback:'Restore price',
          edits:[{find:'total(price,quantity){return price*quantity}',replace:'total(unitPrice,quantity){return unitPrice*quantity}'}]}})
    }
    return {stopReason:'end_turn',usage:{inputTokens:30,outputTokens:12},output:{message:{content:[{text:JSON.stringify(out)}]}}}
  }
  t.after(()=>{BedrockRuntimeClient.prototype.send=original})
  const {createTraceboardServer}=await import('../../server/index.js')
  const server=createTraceboardServer()
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url().startsWith(origin+'/api/'))endpoints.push(new URL(r.url()).pathname)})
  await page.route(url=>url.origin!==origin,r=>r.abort())
  await page.route(origin+'/api/workspace',async r=>{
    const resp=await r.fetch({url:origin+'/api/folder',method:'POST',postData:JSON.stringify({name:'Example',files:{
      'src/cart.js':"import {total} from './prices.js'\nexport const amount=()=>total(2,3)",
      'src/prices.js':'export function total(price,quantity){return price*quantity}'}})})
    const workspace=await resp.json()
    return r.fulfill({json:{...workspace,capabilities:{...workspace.capabilities,voices:{Olivia:'Australian',Matthew:'American',Tiffany:'American',Amy:'British',Brian:'British',Kiara:'Indian',Arjun:'Indian',Niamh:'Irish'}}}})
  })
  await page.goto(origin)
  const rail=page.getByRole('region',{name:'Canvas conversation',exact:true})
  const field=rail.getByRole('textbox',{name:'Message Traceboard'})
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
  page.setDefaultTimeout(7500)
  const begin=async q=>{await field.fill(q);await button(rail,'Send message').click()}
  const focus=page.getByRole('button',{name:/Inspect selected source/})
  assert.equal(await page.locator('.ntv-mode,.ntv-context,.ntv-review').count(),0)
  const view=page.getByRole('combobox',{name:/^Canvas view:/})
  for(const name of ['Flow','Dependencies','Sequence','Impact','Compare','Architecture']){
    await view.click()
    await page.getByRole('option',{name,exact:true}).click()
    await page.getByRole('combobox',{name:'Canvas view: '+name,exact:true}).waitFor()
    await rail.getByRole('heading',{name:'Chat'}).waitFor()
  }
  await button(rail,'Chat options').click()
  await button(rail,'Narrate replies').click()
  await rail.getByRole('button',{name:'Device On device'}).click()
  // With a full-length voice list, the narrow popup must still reach the
  // last voice and let the user turn narration off without reopening it.
  await page.setViewportSize({width:320,height:700})
  await button(rail,'Narrate replies').click()
  await rail.getByRole('button',{name:'Niamh Irish'}).click()
  await button(rail,'Chat options').click()
  await button(rail,'Turn off narration').click()
  assert(!endpoints.includes('/api/narrate'))
  await page.setViewportSize({width:1280,height:850})
  await button(rail,'Chat options').click()
  await button(rail,'Narrate replies').click()
  await rail.getByRole('button',{name:'Off Silent'}).click()
  const node=page.locator('svg.diagram .box[aria-label="src/cart.js"]')
  await node.click()
  await focus.waitFor()
  await node.click()
  await focus.waitFor({state:'hidden'})
  await field.fill('My own question')
  await button(page,'Draw').click()
  const box=await node.boundingBox()
  for(let i=0;i<=48;i++){
    const angle=i*Math.PI/24
    await page.mouse.move(box.x+box.width*(.5+.54*Math.cos(angle)),box.y+box.height*(.5+.62*Math.sin(angle)))
    if(!i)await page.mouse.down()
  }
  await page.mouse.up()
  await focus.waitFor()
  assert.equal(await field.getAttribute('placeholder'),'Ask about cart.js…')
  assert.equal(await field.inputValue(),'My own question')
  assert.equal(await rail.locator('.ntv-review').count(),0)
  assert.equal(requests.length,0)
  await button(rail,'Send message').click()
  await rail.getByText('Which call site do you mean?',{exact:true}).waitFor()
  assert.equal(requests[0].context[0].id,'src/cart.js');assert.equal(Object.hasOwn(requests[0],'history'),false)
  await node.press('b')
  await begin('The cart and prices modules.')
  await rail.getByText('The store adds the line items.',{exact:true}).waitFor()
  assert.equal(requests[1].question,'The cart and prices modules.')
  assert.equal(requests[1].context.find(p=>p.key===requests[1].board.focus).id,'src/cart.js')
  assert.deepEqual(requests[1].history.map(h=>h.role),['user','assistant'])
  const source=rail.getByRole('button',{name:/^Open source /}).first();await source.click()
  await page.locator('.source-view').waitFor()
  await begin('What else could we try?')
  await rail.getByText('Consider isolating rounding.',{exact:true}).waitFor()
  assert.equal(requests[2].history.length,4)
  await button(rail,'Review suggested change').click()
  await page.getByLabel('Proposed source').waitFor()
  assert.equal(endpoints.includes('/api/patch'),false)
  await begin('One more thought.')
  await page.waitForTimeout(100)
  await button(rail,'Stop').click()
  await rail.getByText( /Stopped\./).waitFor()
  assert.equal(requests.length,4)
  await begin('I prefer descriptive names. Rename price in prices.js to unitPrice.')
  await rail.getByText(/Proposed diff/).click()
  await rail.locator('pre').filter({hasText:'unitPrice'}).waitFor()
  await rail.getByRole('button',{name:/^Open source /}).last().click()
  await field.fill('How is the total computed?')
  await button(rail,'Send message').click()
  await rail.getByText(/AI stopped early/).waitFor()
  assert.deepEqual(requests[5].stylePreferences,['I prefer descriptive names'])
  assert.equal(requests.length,6)
  await button(rail,'Chat options').click()
  await button(rail,'Memory').click()
  await rail.getByLabel('Use source index only').check()
  await button(rail,'Close memory').click()
  const indexed=page.waitForResponse(r=>r.url().endsWith('/api/investigate'))
  await begin('Can we start again?');await indexed
  assert.equal(requests.length,6)
  assert.deepEqual(errors,[])
})
