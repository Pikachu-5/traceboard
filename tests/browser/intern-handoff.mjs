// Exercises the shipped app, loopback API, and real grounding/Strands pipeline.
// The AWS SDK send is stubbed before import. No credentials or external requests.
import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {readFile,mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {BedrockRuntimeClient,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'
test('first path learns automatically, explicitly recalls, and exports an actual Bedrock-shaped report',{timeout:90000},async t=>{
  Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'1',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
  const calls=[],errors=[];const original=BedrockRuntimeClient.prototype.send
  let shouldFail=false,hostedView=false,accountState={enabled:false,facts:[],available:true,epoch:null};const accountCalls=[]
  BedrockRuntimeClient.prototype.send=async function(command){
    assert(command instanceof ConverseCommand)
    const p=JSON.parse(command.input.messages[0].content[0].text);calls.push(p)
    if(shouldFail){const e=Error('Unavailable');e.name='AccessDeniedException';throw e}
    const pk=p.context[0],ref={evidence:pk.key,line:1,quote:pk.text.split('\n')[0].slice(2,12)}
    const doc={title:'From entry to ledger',sections:[{heading:'Start here',items:[{text:'Follow main into the ledger.',citations:[ref]}]}]}
    const out=p.question.startsWith('Write a concise handoff')?doc:{replyKind:'answer',text:'Begin at this import.',citations:[{evidence:pk.key,line:1,label:'static',caption:'Source import.'}],learningFacts:[{...ref,text:'Main imports the ledger helper.'}],actions:p.question.startsWith('Explain the ledger code')?[]:[{type:'circle',id:pk.key}],tools:[]}
    return {stopReason:'end_turn',usage:{inputTokens:30,outputTokens:15},output:{message:{content:[{text:JSON.stringify(out)}]}}}
  }
  t.after(()=>{BedrockRuntimeClient.prototype.send=original})
  const {createTraceboardServer}=await import('../../server/index.js'),s=createTraceboardServer()
  s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>new Promise(ok=>s.close(ok)))
  const origin='http://127.0.0.1:'+s.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true});t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:1366,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message))
  await page.route(url=>url.origin!==origin,r=>r.abort())
  await page.route(origin+'/api/workspace',async r=>{const response=await r.fetch({url:origin+'/api/folder',method:'POST',postData:JSON.stringify({name:'Ledger',files:{'src/main.js':"import {amount} from './ledger.js'\nexport const run=()=>amount(2)",'src/ledger.js':'export function amount(value){return value+2}'}})});if(hostedView){const body=await response.json();return r.fulfill({json:{...body,hosted:true,capabilities:{...body.capabilities,learning:true}}})}return r.fulfill({response})})
  await page.route(origin+'/api/learning',async route=>{const req=route.request().postDataJSON();accountCalls.push(req);if(req.op!=='get'){
    assert.equal(req.epoch,accountState.epoch);accountState={enabled:req.op!=='disable',facts:[],available:true,epoch:req.op==='disable'?null:'generation-'+accountCalls.length}
  }return route.fulfill({json:{learning:accountState}})})
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true}),rail=page.getByRole('region',{name:'Canvas conversation',exact:true})
  await page.goto(origin);await button(rail,'Show me where to start').click()
  await rail.getByText('Begin at this import.',{exact:true}).waitFor()
  assert.equal(calls[0].context[0].id,'src/main.js');assert(!calls[0].history&&!calls[0].learningContext)
  await rail.getByRole('button',{name:/^Memory/}).click();await rail.getByText('Main imports the ledger helper.',{exact:false}).first().waitFor()
  await rail.getByRole('button',{name:/^Memory/}).click()
  await button(page,'Handoff').click();const dialog=page.getByRole('dialog',{name:'Engineer handoff'});await dialog.waitFor()
  assert.equal(calls.length,1);assert.equal(await dialog.getByRole('textbox').count(),0)
  const context=dialog.getByRole('meter',{name:'Source excerpt bytes'})
  assert.match(await dialog.locator('summary').filter({hasText:'Recent conversation (optional)'}).innerText(),/Included/)
  assert.match(await dialog.locator('summary').filter({hasText:'Learned here (optional)'}).innerText(),/Excluded/)
  const total=Number(await context.getAttribute('aria-valuenow'))
  await dialog.locator('.context-meter summary').first().click()
  const include=dialog.getByRole('checkbox',{name:'Include this excerpt'})
  await include.press('Space')
  assert.match(await dialog.locator('.context-meter summary').first().innerText(),/Excluded/)
  assert.equal(await context.getAttribute('aria-valuenow'),'0')
  assert(await button(dialog,'Generate with Bedrock').isDisabled())
  await include.press('Space')
  assert.equal(Number(await context.getAttribute('aria-valuenow')),total)
  await dialog.locator('.context-meter summary').first().click()
  await dialog.getByText('Learned here (optional)',{exact:true}).click();await dialog.getByRole('checkbox',{name:'Include these observations'}).check()
  const payload=page.waitForRequest(r=>r.url()===origin+'/api/ask')
  await button(dialog,'Generate with Bedrock').click()
  assert.equal(Buffer.byteLength((await payload).postDataJSON().context,'utf8'),total)
  const title=dialog.getByRole('heading',{name:'From entry to ledger'})
  await title.waitFor()
  assert(await title.evaluate(el=>el===document.activeElement))
  assert.equal(calls.length,2);assert(calls[1].learningContext?.length);assert.equal(calls[1].history.length,2)
  if(process.env.TRACEBOARD_TEST_SCREENSHOTS==='1'){await mkdir('output',{recursive:true});await page.screenshot({path:'output/intern-handoff-mocked.png'})}
  const download=page.waitForEvent('download');await button(dialog,'Download handoff').click()
  const file=await download;assert.equal(file.suggestedFilename(),'traceboard-handoff.txt');const content=await readFile(await file.path(),'utf8');assert.match(content,/src\/main.js:1/);assert.match(content,/Snapshot digest:/)
  await page.setViewportSize({width:320,height:700})
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth))
  const citation=button(dialog,'src/main.js:1')
  assert((await citation.boundingBox()).height>=44)
  await citation.press('Enter')
  const source=page.getByRole('complementary',{name:'Source',exact:true})
  await source.getByRole('heading',{name:'src/main.js'}).waitFor()
  assert.equal(await button(source,'Select line 1').getAttribute('aria-current'),'location')
  await page.setViewportSize({width:1366,height:900})
  await page.reload()
  await rail.getByRole('button',{name:/^Memory/}).click();await rail.getByText('Main imports the ledger helper.',{exact:false}).first().waitFor()
  await button(page,'Handoff').click();await dialog.waitFor();assert.equal(await dialog.getByRole('heading',{name:'From entry to ledger'}).count(),0)
  shouldFail=true;await button(dialog,'Generate with Bedrock').click();await dialog.getByRole('alert').filter({hasText:'No report was generated.'}).waitFor()
  assert.equal(await button(dialog,'Download handoff').count(),0);await button(dialog,'Close handoff').click()
  await rail.getByRole('button',{name:/^Memory/}).click();await button(rail,'Turn off and clear').click()
  await page.reload();await rail.getByRole('button',{name:/^Memory/}).click();await rail.getByText(/Memory is off for this revision/).waitFor()
  await rail.getByLabel(/Remember two recent/).uncheck()
  await button(rail,'Memory').click()
  shouldFail=false
  const base=calls.length
  for(const q of ['Explain the ledger code.','Explain the ledger code again.']){
    const sent=page.waitForResponse(r=>r.url()===origin+'/api/ask'&&r.ok())
    await rail.getByLabel('Message Traceboard').fill(q)
    await button(rail,'Send message').click()
    await sent
    assert.equal(calls.at(-1).history,undefined)
    assert.equal(calls.at(-1).learningContext,undefined)
  }
  assert.equal(calls.length,base+2)
  // The hosted read/controls contract is isolated from local profile storage.
  hostedView=true;await page.reload();await rail.getByRole('button',{name:/^Memory/}).click()
  await button(rail,'Enable memory').click();await rail.getByText(/saved privately to your account/).waitFor()
  await button(rail,'Turn off and clear').click();await rail.getByText(/Memory is off for this revision/).waitFor()
  assert.deepEqual(accountCalls.map(c=>c.op),['get','enable','disable'])
  assert.deepEqual(errors,[])
})
