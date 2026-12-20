// npm run build && node --test tests/browser/judge-preview.mjs
// Browser navigates the real compiled entry and production HTTP handler.
// All transport is bridged to a loopback fixture; no real sessions or AWS.
import test from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {hostedFixture} from '../../server/tests/hostedFixture.js'

test('signed-out /demo is interactive and isolated; workspace and metered APIs remain invite-only',{timeout:90000},async t=>{
  const f=await hostedFixture(t),site='https://station.invalid'
  const here=process.env.TRACEBOARD_JUDGE_SCREENSHOTS
  if(here)await mkdir(here,{recursive:true})
  const fetchLocal=async(method,path,body=null)=>{
    const res=await new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port:f.port,path,method,headers:{Host:'test.cloudfront.net','Content-Type':'application/json'}},resolve)
      req.on('error',reject);req.end(body)
    })
    const chunks=[];for await(const d of res)chunks.push(d)
    return {status:res.statusCode,type:res.headers['content-type']||'application/octet-stream',body:Buffer.concat(chunks)}
  }
  assert.equal((await fetchLocal('HEAD','/demo')).status,200)
  assert.equal((await fetchLocal('GET','/demo/anything')).status,404)
  for(const path of ['workspace','folder','history','ask','save'])assert.equal((await fetchLocal('POST','/api/'+path,'{}')).status,401,path)
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  for(const phone of [false,true]){
    const ctx=await browser.newContext({viewport:phone?{width:360,height:780}:{width:1440,height:860},reducedMotion:phone?'reduce':'no-preference',serviceWorkers:'block'})
    const page=await ctx.newPage(),errors=[],api=[]
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7000)
    await page.route('**/*',async route=>{
      try{
        const r=route.request(),u=new URL(r.url())
        assert.equal(u.origin,site,'only this document origin')
        if(u.pathname.startsWith('/api/'))api.push(u.pathname)
        const x=await fetchLocal(r.method(),u.pathname,r.postDataBuffer())
        return route.fulfill({status:x.status,body:x.body,contentType:x.type})
      }catch(e){errors.push(e.message);await route.abort().catch(()=>{})}
    })
    try{
      await page.goto(site+(phone?'/demo/':'/demo'))
      await page.getByRole('heading',{name:'Follow a winter reading.'}).waitFor()
      await page.getByRole('button',{name:'Where do readings go?'}).click()
      await page.getByRole('heading',{name:'db/schema.sql'}).waitFor()
      await page.getByRole('img',{name:/Concept sketch:.*database/i}).waitFor()
      await page.getByRole('img',{name:/Canvas note: One row per reading/i}).waitFor()
      await page.getByRole('button',{name:'Read src/readings.js line 3'}).click()
      assert.match(await page.locator('.jp-line[data-active]').innerText(),/INSERT INTO readings/)
      await page.getByRole('button',{name:'What if a sensor sends text?'}).click()
      assert.match(await page.locator('.jp-line[data-active]').innerText(),/Number.isFinite/)
      await page.getByRole('button',{name:'See sample handoff'}).click()
      await page.getByRole('heading',{name:'For the next engineer'}).waitFor()
      await page.getByRole('button',{name:'Inspect src/readings.js'}).press('Enter')
      await page.getByRole('heading',{name:'src/readings.js'}).waitFor()
      await page.getByRole('button',{name:'Where do readings go?'}).click()
      assert(await page.evaluate(()=>document.querySelector('.judge-page').scrollWidth<=innerWidth+1),'no horizontal page overflow')
      await page.waitForTimeout(phone?0:1500)
      if(here)await page.screenshot({path:join(here,phone?'station-phone.png':'station-desktop.png')})
      await page.reload()
      await page.getByText('Each card on the map opens its source here.').waitFor()
      assert.deepEqual(await ctx.cookies(),[])
      assert.deepEqual(api,[],'no workspace or model requests, no read or write APIs')
      assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0)
      await page.getByRole('link',{name:'Workspace sign in'}).click()
      await page.getByRole('heading',{name:'Open your workspace'}).waitFor()
      assert.deepEqual(api,['/api/workspace'])
      await page.getByRole('link',{name:'Try the demo without signing in'}).click()
      await page.getByRole('heading',{name:'Follow a winter reading.'}).waitFor()
      assert.deepEqual(api,['/api/workspace'])
      assert.deepEqual(errors,[])
    }finally{await ctx.close()}
  }
})
