// npm.cmd run build && node tests/browser/welcome-guide.mjs [--hosted]
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import test from 'node:test'
import {chromium} from 'playwright'
import {hostedFixture} from '../../server/tests/hostedFixture.js'

const hosted=process.argv.includes('--hosted')
const modelOff={TRACEBOARD_BEDROCK:'0',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',TRACEBOARD_GUIDE:'1'}
const intro=p=>p.locator('dialog.welcome-guide')
const workspaceTools=p=>p.locator('.workspace-tools-trigger')
async function reopen(p){await workspaceTools(p).click();await p.getByRole('button',{name:'Help: quick tour',exact:true}).click()}
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const file=process.env.TRACEBOARD_GUIDE_SCREENSHOTS
async function capture(p,name){if(file)await p.screenshot({path:join(file,name+'.png')})}

test(hosted?'hosted guide claims only once across independent account sessions':
  'first visit, keyboard, returning visit, manual replay and portrait layout', {timeout:60000},async t=>{
  Object.assign(process.env,modelOff)
  if(file)await mkdir(file,{recursive:true})
  let service,origin
  if(hosted){
    service=await hostedFixture(t)
    origin='https://traceboard.invalid'
  }else{
    process.env.TRACEBOARD_HOSTED='0'
    const {createTraceboardServer}=await import('../../server/index.js')
    const server=createTraceboardServer()
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    origin='http://127.0.0.1:'+server.address().port
    t.after(()=>new Promise(resolve=>server.close(resolve)))
  }
  const errors=[]
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(async()=>{await browser.close();assert.deepEqual(errors,[])})
  async function open(who,viewport={width:1200,height:800}) {
    const page=await browser.newPage({viewport,serviceWorkers:'block',reducedMotion:'reduce'})
    page.setDefaultTimeout(6500)
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      try {
        assert.equal(url.origin,origin)
        if(!hosted)return await route.continue()
        const path=url.pathname
        if(path==='/favicon.ico')return await route.fulfill({status:204})
        if(path==='/'||/^\/assets\/[\w-]+\.(js|css)$/.test(path)){
          const kind=path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css'
          return await route.fulfill({contentType:kind,body:await readFile(path==='/'?'dist/index.html':'dist'+path)})
        }
        assert.match(path,/^\/api\/(workspace|welcome\/claim)$/)
        const fixture={name:'welcome/fixture',files:{'src/routes.ts':"import './services'\nexport const routes=1",'src/services.ts':'export const service=2'}}
        const json=path==='/api/workspace'?await service.post(who,'folder',fixture):await service.post(who,'welcome/claim')
        return route.fulfill({json})
      }catch(error){errors.push(error.message);await route.abort().catch(()=>{})}
    })
    const claim=hosted?page.waitForResponse(r=>r.url().endsWith('/api/welcome/claim')):null
    await page.goto(origin)
    await workspaceTools(page).waitFor()
    return {page,claim}
  }
  if(hosted){
    const [one,two]=await Promise.all([open('owner'),open('owner')])
    const results=await Promise.all([one.claim,two.claim].map(async p=>(await p).json()))
    assert.equal(results.filter(result=>result.show).length,1)
    const winner=results[0].show?one.page:two.page
    const loser=winner===one.page?two.page:one.page
    await intro(winner).waitFor({state:'visible'})
    await intro(loser).waitFor({state:'hidden'})
    await button(intro(winner),'Explore this repository').click()
    assert.equal(await winner.evaluate(()=>localStorage.getItem('traceboard.welcome.seen')),null)
    await reopen(loser)
    await intro(loser).waitFor({state:'visible'})
    await loser.keyboard.press('Escape')
    await intro(loser).waitFor({state:'hidden'})
    const editor=await open('editor')
    assert.equal((await (await editor.claim).json()).show,true)
    await intro(editor.page).waitFor({state:'visible'})
    assert.equal(service.read('guide#'+service.actors.owner).length,1)
    assert.equal(service.read('guide#'+service.actors.editor).length,1)
    assert.equal(service.read('guide#'+service.actors.viewer).length,0)
    return
  }

  const {page}=await open()
  await intro(page).waitFor({state:'visible'})
  assert.equal(await page.evaluate(()=>document.activeElement.id),'welcome-guide-title')
  assert(await intro(page).getByRole('heading',{name:'Find your first file'}).isVisible())
  await capture(page,'welcome-desktop')
  for(let i=0;i<6;i++){
    await page.keyboard.press('Tab')
    assert(await page.evaluate(()=>document.querySelector('.welcome-guide').contains(document.activeElement)))
  }
  const chapters=intro(page).getByRole('group',{name:'Tour chapters'}).getByRole('button')
  await chapters.nth(2).click()
  assert.equal(await chapters.nth(2).getAttribute('aria-current'),'step')
  await chapters.nth(0).press('Enter')
  assert.equal(await chapters.nth(0).getAttribute('aria-current'),'step')
  await button(intro(page),'Take the tour').click()
  await intro(page).getByRole('heading',{name:'Follow a connection'}).waitFor()
  await button(intro(page),'Back').click()
  await intro(page).getByRole('heading',{name:'Find your first file'}).waitFor()
  await button(intro(page),'Explore this repository').click()
  await intro(page).waitFor({state:'hidden'})
  await page.waitForFunction(()=>document.activeElement.matches('[data-orientation-start]'))
  await page.reload()
  await workspaceTools(page).waitFor()
  await intro(page).waitFor({state:'hidden'})
  await reopen(page)
  await intro(page).waitFor({state:'visible'})
  await page.keyboard.press('Escape')
  await intro(page).waitFor({state:'hidden'})
  assert(await page.evaluate(()=>document.activeElement.matches('[aria-label="Workspace tools"]')))
  // A new profile is independent, including at the narrow app breakpoint.
  const {page:phone}=await open(undefined,{width:320,height:568})
  await intro(phone).waitFor({state:'visible'})
  assert(await intro(phone).evaluate(el=>el.scrollWidth===el.clientWidth&&el.getBoundingClientRect().width<320))
  await capture(phone,'welcome-phone')
  await button(intro(phone),'Take the tour').click()
  await button(intro(phone),'Next').click()
  await intro(phone).getByRole('heading',{name:'Leave a handoff'}).waitFor()
  assert(await intro(phone).evaluate(el=>el.scrollWidth===el.clientWidth))
  await button(intro(phone),'Open a repo').click()
  await phone.getByRole('dialog',{name:'Open repository'}).waitFor({state:'visible'})
  await intro(phone).waitFor({state:'hidden'})
  await capture(phone,'import-phone')
  const modal=phone.getByRole('dialog',{name:'Open repository'})
  const scope=modal.getByRole('textbox',{name:'GitHub subfolder'})
  assert(!(await scope.isVisible()))
  await modal.getByRole('button',{name:'Import options'}).click()
  await scope.fill('src')
  await modal.getByRole('button',{name:'Import options'}).click()
  assert(await modal.getByRole('button',{name:'Subfolder: src'}).isVisible())
  await modal.getByRole('textbox',{name:'GitHub URL'}).fill('https://gitlab.com/example/project')
  assert(await modal.getByRole('button',{name:'Import from GitLab'}).isEnabled())
  await modal.getByRole('button',{name:'Close',exact:true}).click()
})
