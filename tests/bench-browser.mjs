// Run from the project root: node tests/bench-browser.mjs [--smoke] [--input-only] [--software-60hz] [--trace-paint] [--strict]
// No external repositories, AWS, actual microphone, speakers or code execution.
// Uses real application components, synthetic File objects and a loopback server.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {availableParallelism,totalmem} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {build} from 'vite'
import {chromium} from 'playwright'
import {exerciseGestures,exerciseVoice,stressLayout} from './perf-ui.js'

// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
Object.assign(process.env,{TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',TRACEBOARD_RUNNER:'0',
  TRACEBOARD_FIXTURE_RUNNER:'0',TRACEBOARD_FIXTURES:'0',TRACEBOARD_GOVERNANCE:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../server/index.js')
const {folder}=await import('../server/import.js')
const {investigate}=await import('../server/investigate.js')
const smoke=process.argv.includes('--smoke')
const software=process.argv.includes('--software-60hz')
const tracePaint=process.argv.includes('--trace-paint')
const inputOnly=process.argv.includes('--input-only')
const repeats=smoke?2:30
const viewport={width:1440,height:900}
const issues=[]
const round=n=>Number(n.toFixed(2))
const samples={}
function record(name,ms,limit) {
  const row=samples[name]??={values:[],limit,failures:0}
  if(!Number.isFinite(ms)||ms<0){row.failures++;return}
  row.values.push(ms)
}
function summary({values,limit,failures}){
  values.sort((a,b)=>a-b)
  const n=values.length+failures
  const q=p=>{
    const value=values[Math.ceil(n*p)-1]
    return value===undefined?null:round(value)
  }
  return {attempts:n,failures,p50Ms:q(.50),p95Ms:q(.95),maxMs:q(1),
    ...(limit?{budgetMs:limit,overBudget:failures+values.filter(t=>t>limit).length}:{})}
}
const fixture=(n=96,run=0)=>({
  'api/index.js':"import {value} from '../core/value.js'\nexport function read(){return value}\n",
  'core/value.js':'export const value = '+String(run).padStart(2,' ')+'\n',
  ...Object.fromEntries(Array.from({length:n-2},(_,i)=>['lib'+i%6+'/item'+i+'.js','export const x = '+i+'\n']))
})
const bytes=Object.values(fixture()).reduce((n,s)=>n+Buffer.byteLength(s),0)
const report={inputOnly,tracePaint,at:new Date().toISOString(),mode:smoke?'smoke':'offline acceptance',
  env:{node:process.version,platform:process.platform,logicalProcessors:availableParallelism(),
    renderer:software?'software (--disable-gpu)':'browser default',
    ramGiB:round(totalmem()/2**30),browser:null,viewport,network:'127.0.0.1 only',model:null,region:null},
  importFixture:{files:96,bytes},metrics:{},issues}
try{report.env.baseCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()}catch{report.env.baseCommit=null}

async function compile(stress=false){
  const bundle=await build({configFile:false,logLevel:'error',plugins:stress?[stressLayout]:[],
    build:{write:false,emptyOutDir:false}})
  const assets=new Map(bundle.output.map(a=>['/'+a.fileName,a.code??a.source]))
  report.env[stress?'stressHtmlSha256':'appHtmlSha256']=createHash('sha256').update(assets.get('/index.html')).digest('hex')
  return assets
}

const assets=inputOnly?null:await compile()
const server=createTraceboardServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
let browser
async function open(bundle,repo) {
  const page=await browser.newPage({viewport,serviceWorkers:'block'})
  page.setDefaultTimeout(16500)
  page.on('pageerror',e=>issues.push('Browser error: '+e.message))
  page.on('dialog',dialog=>dialog.accept())
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname
    if(url.origin!==origin){issues.push('Non-loopback request blocked');return route.abort()}
    // Do not open the developer's real workspace. Initiate local review instead.
    if(path==='/api/workspace')return route.fulfill(repo?{json:repo}:{status:400,json:{error:'Choose a test folder.'}})
    if(path==='/api/investigate') {
      const body=route.request().postDataJSON()
      if(body.question==='Simulate throttling')return route.fulfill({status:429,json:{code:'RATE_LIMIT',error:'Wait a minute before retrying.'}})
      if(body.question==='Slow source check')await delay(1100)
      if(repo)return route.fulfill({json:investigate(repo,body)})
      return route.continue()
    }
    if(path==='/api/folder'&&!repo)return route.continue()
    if(path==='/favicon.ico')return route.fulfill({status:204})
    const body=bundle.get(path==='/'?'/index.html':path)
    if(!body){issues.push('Unexpected local request: '+path);return route.abort()}
    return route.fulfill({body,contentType:path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css'})
  })
  return page
}

async function prepare(page) {
  await page.addInitScript(()=>{
    // A rendering opportunity plus a task after rAF, not a hardware presentation timestamp.
    window.afterFrame=()=>new Promise(done=>requestAnimationFrame(()=>{
      const c=new MessageChannel()
      c.port1.onmessage=()=>{c.port1.close();c.port2.close();done(performance.now())}
      c.port2.postMessage(0)
    }))
    window.measure=async (start,kind,question)=>{
      let progress
      const visible=el=>el&&el.getClientRects().length&&!el.disabled
      while(performance.now()-start<16000){
        const when=await window.afterFrame()
        if(kind==='folder'){
          if(document.querySelector('dialog[open]'))continue
          const explorer=document.querySelector('button.explore')
          if(explorer?.getAttribute('aria-pressed')==='false'){explorer.click();continue}
          const item=document.querySelector('nav[aria-label="Files"] button[title="api/index.js"]')
          const link=document.querySelector('svg.diagram .wire[role="button"]')
          if(!visible(item)||!visible(link)||link.tabIndex<0)continue
        }else{
          if(!progress&&document.querySelector('.trace-panel [role="status"]')?.textContent.includes('Following indexed references'))progress=when-start
          const step=document.querySelector('.steps li button[title]')
          if(document.querySelector('p.quote')?.textContent!==question||!visible(step))continue
        }
        const request=performance.getEntriesByName(location.origin+'/api/'+kind).at(-1)
        if(!request||request.startTime<start)continue
        return {ms:when-start,http:request.responseEnd-request.startTime,progress}
      }
      throw new Error('No usable '+kind+' result within 16 s')
    }
    document.addEventListener('click',event=>{
      if(event.target.closest('dialog .primary')?.textContent.trim()==='Map selected files')
        window.measurement=window.measure(event.timeStamp,'folder')
    },true)
    document.addEventListener('submit',event=>{
      if(event.target.matches('form.ask'))
        window.measurement=window.measure(event.timeStamp,'investigate',document.querySelector('.ask input').value)
    },true)
  })
  await page.goto(origin)
}
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function importRepo(page,run,warm) {
  if(warm)await button(page,'Open repo').click()
  await page.getByLabel('Local folder').evaluate((input,{files,run})=>{
    const list=Object.entries(files).map(([path,text])=>{
      const file=new File([text],path.split('/').pop(),{type:'text/javascript'})
      Object.defineProperty(file,'webkitRelativePath',{value:'fixture-'+run+'/'+path})
      return file
    })
    Object.defineProperty(input,'files',{value:list,configurable:true})
    input.dispatchEvent(new Event('change',{bubbles:true}))
  },{files:fixture(96,run),run})
  await button(page,'Map selected files').click()
  const result=await page.evaluate(()=>window.measurement)
  assert.equal(await page.locator('nav[aria-label="Files"] button').count(),96)
  // Prove both controls are actually operable and land on the expected text.
  await page.locator('nav[aria-label="Files"] button[title="api/index.js"]').click()
  await page.locator('.source-view h3[title="api/index.js"]').waitFor()
  await page.locator('svg.diagram .wire').first().press('Enter')
  await page.locator('.connection button').filter({hasText:'core/value.js'}).waitFor()
  assert.match(await page.locator('.source-code .current').innerText(),/import \{value\}/)
  await button(page,'Close panel').click()
  await button(page,'Explorer').click()
  const label=warm?'repeatImport':'freshImport'
  record(label,result.ms,15000);record(label+'HTTP',result.http)
}
async function ask(page,query,slow=false) {
  await page.getByLabel('Ask about this map').fill(query)
  await button(page,'Investigate map').click()
  const result=await page.evaluate(()=>window.measurement)
  const step=page.locator('.steps li button[title]').first()
  const path=await step.getAttribute('title')
  const line=Number((await step.innerText()).split(':').at(-1))
  assert(path in fixture()&&line>0&&fixture()[path].split('\n')[line-1]?.trim(),'Expected a resolvable source citation')
  if(slow){
    record('progressWhileDelayed',result.progress,1000)
    record('delayedAnswer',result.ms)
  } else {
    record('staticAnswer',result.ms,5000);record('staticAnswerHTTP',result.http)
  }
}

try {
  browser=await chromium.launch({headless:true,args:software?['--disable-gpu']:[],channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
  report.env.browser=browser.version()
  for(let run=0;!inputOnly&&run<repeats;run++){
    const page=await open(assets)
    try {
      await prepare(page)
      await importRepo(page,run,false)
      await importRepo(page,run,true)
      await ask(page,'What does the read function import?')
      if(run===0){
        await button(page,'Close panel').click()
        await ask(page,'Slow source check',true)
      }
    } catch(e) {
      for(const name of ['freshImport','repeatImport','staticAnswer']){
        if((samples[name]?.values.length||0)+(samples[name]?.failures||0)<=run)record(name,null)
      }
      issues.push('Pair '+run+': '+e.message.slice(0,450))
      if(run===0||issues.length>=3)throw e
    } finally {await page.close()}
  }
  const workspace=(files,name,voice=false)=>({...folder({files,name}),snapshotId:'fixture',capabilities:{text:false,sketch:false,voice}})
  if(!inputOnly){
    const voice=await open(assets,workspace(fixture(2),'voice',true))
    try{report.voice=await exerciseVoice(voice,origin,record,smoke?2:50)}
    finally{await voice.close()}
  }
  const stress=await open(await compile(true),workspace(fixture(100),'stress'))
  try{report.gestures=await exerciseGestures(stress,origin,record,smoke?4:200,tracePaint)}
  finally{await stress.close()}
} catch(e) {
  console.error(e)
  process.exitCode=1
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
  for(const [name,row] of Object.entries(samples))report.metrics[name]=summary(row)
  if(issues.length||Object.values(samples).some(s=>s.failures))process.exitCode=1
  report.missedP95Budgets=Object.entries(report.metrics).filter(([,r])=>r.budgetMs&&(r.p95Ms===null||r.p95Ms>r.budgetMs)).map(([name])=>name)
  if(tracePaint&&['inkPaint','selectionPaint'].some(name=>report.metrics[name]?.attempts!==(smoke?4:200))){
    issues.push('Incomplete paint trace')
    process.exitCode=1
  }
  report.complete=!process.exitCode
  console.log(JSON.stringify(report,null,2))
  if(process.argv.includes('--strict')&&report.missedP95Budgets.length)process.exitCode=1
}
