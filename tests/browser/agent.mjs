// Exercises the built UI -> HTTP -> Bedrock adapter -> canvas with only the
// SDK send intercepted. No AWS account calls or external browser requests.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,writeFile,readdir,unlink,rmdir,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'vite'
import {BedrockRuntimeClient,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'

process.env.TRACEBOARD_GUIDE='0'

process.env.AWS_EC2_METADATA_DISABLED='true'
process.env.TRACEBOARD_HOSTED='0'
process.env.TRACEBOARD_BEDROCK='1'
process.env.TRACEBOARD_CODE_VISION_USD='1'
const original=BedrockRuntimeClient.prototype.send
const requests=[],errors=[]
let cancelSeen=false
BedrockRuntimeClient.prototype.send=async function(command,{abortSignal}) {
  assert(command instanceof ConverseCommand)
  const {question,context,links}=JSON.parse(command.input.messages[0].content[0].text)
  requests.push(question)
  assert(!JSON.stringify(context).includes('exclude-me'))
  if (question.includes('pause')) {
    return new Promise((_,reject)=>abortSignal.addEventListener('abort',()=>{
      cancelSeen=true
      reject(abortSignal.reason)
    },{once:true}))
  }
  const key=context[0].key
  const steps=[{evidence:key,label:'static',caption:'Fixture: the handler imports the store.'}]
  const actions=[{type:'focus',id:key},{type:'openSource',id:key}]
  if (links.length) actions.unshift({type:'trace',ids:[links[0].from,links[0].to]})
  const tools=[{tool:'dependencies',evidence:key}]
  return {stopReason:'end_turn',usage:{inputTokens:100,outputTokens:40},output:{message:{
    content:[{text:JSON.stringify({steps,actions,tools})}]}}}
}
const {createTraceboardServer}=await import('../../server/index.js')
const server=createTraceboardServer()
const cwd=process.cwd(),fixture=await mkdtemp(join(tmpdir(),'traceboard-agent-'))
let browser
try {
  await build({logLevel:'error',build:{outDir:join(fixture,'dist'),emptyOutDir:false}})
  await mkdir(join(fixture,'src'))
  await writeFile(join(fixture,'src','handler.js'),"import {get} from './store.js'\nexport const handle = () => get()")
  await writeFile(join(fixture,'src','store.js'),'export function get(){return 42}')
  await writeFile(join(fixture,'README.md'),'exclude-me')
  process.chdir(fixture)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({headless:true,channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
  const page=await browser.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror',err=>errors.push(err.message))
  // Do not intercept loopback fetch: interception can mask an actual socket
  // close after the browser aborts the request.
  await page.route(url=>url.origin!==origin,route=>route.abort())
  let staticTraces=0
  page.on('request',req=>{if(req.url()===origin+'/api/investigate')staticTraces++})
  await page.goto(origin)
  await page.getByLabel('Workspace options',{exact:true}).click()
  await page.getByRole('button',{name:'Explore repo',exact:true}).click()
  const button=name=>page.getByRole('button',{name,exact:true})
  await button('src/handler.js').click()
  await page.getByRole('group',{name:'Inspector views'}).getByRole('button',{name:'Trace',exact:true}).click()
  const prompt=page.getByLabel('Investigation question')
  const send=page.getByRole('button',{name:/Send \d+ to Bedrock/})
  await prompt.fill('Trace this request')
  await button('Review for AI').click()
  await send.waitFor()
  assert.equal(requests.length,0)
  await send.click()
  await page.getByText('Fixture: the handler imports the store.',{exact:true}).waitFor()
  await page.getByText(/140 tokens/).waitFor()
  await page.getByText(/Local checks requested by AI/).click()
  await page.getByText('Files referenced here',{exact:true}).waitFor()
  await page.getByRole('group',{name:'Canvas walkthrough'}).waitFor()
  await button('Undo canvas turn').click()
  await button('Review for AI').click()
  await send.click()
  await page.getByText(/Reused answer/).waitFor()
  assert.equal(requests.length,1)
  await prompt.fill('Trace and pause')
  await button('Review for AI').click()
  await send.click()
  for (let i=0;i<100&&requests.length<2;i++) await new Promise(r=>setTimeout(r,20))
  assert.equal(requests.length,2,JSON.stringify({requests,errors,status:await page.locator('.trace-panel [role=status]').allTextContents(),alert:await page.locator('.trace-panel [role=alert]').allTextContents()}))
  await button('Stop').click()
  const status=async()=>({requests,errors,status:await page.locator('.trace-panel [role=status]').allTextContents(),
    alert:await page.locator('.trace-panel [role=alert]').allTextContents()})
  for (let i=0;i<100&&!cancelSeen;i++) await new Promise(r=>setTimeout(r,20))
  assert(cancelSeen,JSON.stringify(await status()))
  assert.equal(staticTraces,0,'Stop must not submit the form')
  assert((await status()).alert.some(s=>s.includes('Stopped waiting')),JSON.stringify(await status()))
  await button('Trace in source').click()
  await page.getByText('Static investigation',{exact:true}).waitFor()
  assert.equal(requests.length,2)
  assert.deepEqual(errors,[])
  console.log('PASS: production UI, local API, mocked provider, cited actions, dedupe, stop and static recovery')
} finally {
  await browser?.close()
  if(server.listening) await new Promise(resolve=>server.close(resolve))
  BedrockRuntimeClient.prototype.send=original
  process.chdir(cwd)
  // Remove only files created in this unique test fixture.
  for(const path of ['dist/assets','dist','src','.']) {
    const directory=join(fixture,path)
    for(const item of await readdir(directory,{withFileTypes:true}).catch(()=>[])) {
      if(item.isFile()) await unlink(join(directory,item.name))
    }
    await rmdir(directory).catch(()=>{})
  }
}
