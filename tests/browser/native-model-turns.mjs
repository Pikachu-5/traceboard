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
    return r.fulfill({response:resp})
  })
  await page.goto(origin)
  const rail=page.getByRole('region',{name:'Canvas conversation',exact:true})
  const field=rail.getByRole('textbox',{name:'Message Traceboard'})
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
  const begin=async q=>{await field.fill(q);await button(rail,'Send message').click();await rail.getByRole('region',{name:'Review model request'}).waitFor()}
  await button(rail,'Narrate replies').click()
  await rail.getByRole('button',{name:'Device On device'}).click()
  await button(rail,'Narrate replies').click()
  await rail.getByRole('button',{name:'Off Silent'}).click()
  const node=page.locator('svg.diagram .box[aria-label="src/cart.js"]')
  await node.click()
  await button(rail,'Clear selection').waitFor()
  await node.click()
  await button(rail,'Clear selection').waitFor({state:'hidden'})
  await field.fill('My own question')
  await button(page,'Draw').click()
  const box=await node.boundingBox()
  for(let i=0;i<=48;i++){
    const angle=i*Math.PI/24
    await page.mouse.move(box.x+box.width*(.5+.54*Math.cos(angle)),box.y+box.height*(.5+.62*Math.sin(angle)))
    if(!i)await page.mouse.down()
  }
  await page.mouse.up()
  await button(rail,'Clear selection').waitFor()
  assert.equal(await field.getAttribute('placeholder'),'Ask about cart.js…')
  assert.equal(await field.inputValue(),'My own question')
  assert.equal(await rail.locator('.ntv-review').count(),0)
  assert.equal(requests.length,0)
  await button(rail,'Clear selection').click()
  await begin('Check this.')
  await rail.getByText('Review sources and permissions').click()
  assert.equal(requests.length,0)
  await rail.getByText(/Question & source/).click()
  while(await rail.getByRole('button',{name:/^Exclude E\d+$/}).count())await rail.getByRole('button',{name:/^Exclude E\d+$/}).first().click()
  await button(rail,'Send to model').click()
  await rail.getByText('Which call site do you mean?',{exact:true}).waitFor()
  assert.deepEqual(requests[0].context,[]);assert.equal(Object.hasOwn(requests[0],'history'),false)
  await node.press('b')
  await begin('The cart and prices modules.')
  await rail.getByText('Review sources and permissions').click()
  const include=rail.getByRole('checkbox',{name:/Include recent conversation/})
  assert.equal(await include.isChecked(),false)
  await include.check();await button(rail,'Send to model').click()
  await rail.getByText('The store adds the line items.',{exact:true}).waitFor()
  assert.equal(requests[1].question,'The cart and prices modules.')
  assert.equal(requests[1].context.find(p=>p.key===requests[1].board.focus).id,'src/cart.js')
  assert.deepEqual(requests[1].history.map(h=>h.role),['user','assistant'])
  const source=rail.getByRole('button',{name:/^Open source /}).first();await source.click()
  await page.locator('.source-view').waitFor()
  await begin('What else could we try?')
  await button(rail,'Send to model').click()
  await rail.getByText('Consider isolating rounding.',{exact:true}).waitFor()
  assert.equal(Object.hasOwn(requests[2],'history'),false)
  await button(rail,'Review suggested change').click()
  await page.getByLabel('Proposed source').waitFor()
  assert.equal(endpoints.includes('/api/patch'),false)
  await begin('One more thought.')
  await button(rail,'Send to model').click()
  await page.waitForTimeout(100)
  await button(rail,'Stop').click()
  await rail.getByText(/Stopped waiting/).waitFor()
  assert.equal(requests.length,4)
  await begin('I prefer descriptive names. Rename price in prices.js to unitPrice.')
  await rail.getByLabel(/Enable AI across/).check()
  await button(rail,'Send to model').click()
  await rail.getByText(/Proposed diff/).click()
  await rail.locator('pre').filter({hasText:'unitPrice'}).waitFor()
  await rail.getByRole('button',{name:/^Open source /}).last().click()
  await field.fill('How is the total computed?')
  await button(rail,'Send message').click()
  await rail.getByText(/AI stopped early/).waitFor()
  assert.deepEqual(requests[5].stylePreferences,['I prefer descriptive names'])
  assert.equal(requests.length,6)
  await button(rail,'Revoke').click()
  await begin('Can we start again?')
  assert.equal(requests.length,6)
  assert.deepEqual(errors,[])
})
