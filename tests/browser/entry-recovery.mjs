// Exercise the empty home and recover by opening the real bundled repository.
// Only the initial workspace response fails; all other traffic stays on loopback.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import test from 'node:test'
import {chromium} from 'playwright'

test('an empty home opens the picker and recovers to the bundled repo without a model',async t=>{
  Object.assign(process.env,{TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',TRACEBOARD_GUIDE:'0',TRACEBOARD_RUNNER:'0'})
  const {createTraceboardServer}=await import('../../server/index.js')
  const server=createTraceboardServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  const shots=process.env.TRACEBOARD_GUIDE_SCREENSHOTS
  if(shots)await mkdir(shots,{recursive:true})
  for(const width of [390,1440]){
    const context=await browser.newContext({viewport:{width,height:width===390?844:900},reducedMotion:'reduce',serviceWorkers:'block'})
    const page=await context.newPage(),errors=[],actions=[]
    let failOnce=true
    try{
      page.on('pageerror',e=>errors.push(e.message))
      await page.route('**/*',async route=>{
        const u=new URL(route.request().url())
        if(u.origin!==origin){errors.push('Non-local request');return route.abort()}
        if(u.pathname.startsWith('/api/'))actions.push(u.pathname)
        if(u.pathname==='/api/workspace'&&failOnce){
          failOnce=false
          return route.fulfill({status:503,json:{error:'The workspace could not be opened. Choose a repository to continue.'}})
        }
        return route.continue()
      })
      await page.goto(origin)
      const picker=page.getByRole('dialog',{name:'Open repository'})
      await picker.getByRole('alert').waitFor()
      await picker.getByRole('button',{name:'Close',exact:true}).click()
      await page.getByRole('heading',{name:'Find your first file.'}).waitFor()
      if(shots)await page.screenshot({path:join(shots,'empty-'+width+'.png')})
      await page.getByRole('button',{name:'Open repo',exact:true}).click()
      await picker.waitFor()
      assert.equal(await page.evaluate(()=>document.activeElement.id),'open-title')
      if(shots)await page.screenshot({path:join(shots,'picker-'+width+'.png')})
      assert(await picker.evaluate(el=>el.scrollWidth===el.clientWidth))
      await picker.getByRole('button',{name:'Explore the Traceboard repository'}).click()
      await page.getByRole('heading',{name:'Repository map'}).waitFor()
      assert.deepEqual(actions,['/api/workspace','/api/workspace'])
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
})
