// npm run build && node --test tests/browser/signin.mjs
// A fake invitation is handled entirely in Playwright (including the password
// challenge). No account, cloud endpoint, session credential or open port.
import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {analyze} from '../../server/analyze.js'

const output=process.env.TRACEBOARD_SIGNIN_SCREENSHOTS
const dist=process.env.TRACEBOARD_SIGNIN_DIST||'dist'
const origin='https://invitation.invalid'
const example={...analyze('receipt',{'src/order.ts':'export const accepted = true'}),capabilities:{welcomeGuide:false,text:true}}

test('invitation, challenge, failure, responsive form and logo docking',{timeout:60000},async t=>{
  if(output)await mkdir(output,{recursive:true})
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  for(const [width,height,reduced,file] of [[1280,800,false,'login-desktop.png'],[390,844,false,'login-390.png'],[320,568,true,'login-phone.png']]){
    const context=await browser.newContext({viewport:{width,height},reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'})
    const page=await context.newPage()
    const errors=[],payloads=[]
    let grant=false
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000)
    await page.addInitScript(()=>{
      window.brandFlights=[]
      const original=Element.prototype.animate
      Element.prototype.animate=function(frames,opts){
        if(this.classList.contains('tb-board-brand')){
          const {left,top}=this.querySelector('svg').getBoundingClientRect()
          window.brandFlights.push({frames,duration:opts.duration,left,top})
        }
        return original.call(this,frames,opts)
      }
    })
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url()),path=u.pathname
      try{
        assert.equal(u.origin,origin)
        if(path==='/favicon.ico')return route.fulfill({status:204})
        if(path==='/'||/^\/assets\/[\w.-]+\.(?:css|js)$/.test(path))return route.fulfill({body:await readFile(join(dist,path==='/'?'index.html':path.slice(1))),contentType:path==='/'?'text/html':path.endsWith('.css')?'text/css':'text/javascript'})
        assert.equal(route.request().method(),'POST')
        if(path==='/api/workspace'){
          if(!grant)return route.fulfill({status:401,json:{login:true}})
          await new Promise(r=>setTimeout(r,80))
          return route.fulfill({json:example})
        }
        assert.equal(path,'/api/login')
        const b=route.request().postDataJSON();payloads.push(b)
        await new Promise(r=>setTimeout(r,100))
        if(payloads.length===1)return route.fulfill({status:401,json:{error:'That invitation could not be confirmed.'}})
        if(payloads.length===2)return route.fulfill({json:{session:'fake-challenge',user:b.user}})
        grant=true
        return route.fulfill({json:{}})
      }catch(e){errors.push(e.message);await route.abort().catch(()=>{})}
    })
    try{
      await page.goto(origin)
      await page.getByRole('heading',{name:'Open your workspace'}).waitFor()
      const email=page.getByLabel('Email',{exact:true}),pass=page.getByLabel('Password',{exact:true})
      const signin=page.getByRole('button',{name:'Sign in',exact:true})
      const judge=page.getByRole('link',{name:'Enter with a judge code',exact:true})
      await page.evaluate(()=>document.fonts.ready.then(()=>{}))
      if(output)await page.screenshot({path:join(output,file),animations:'disabled'})
      assert(await page.locator('.tb-auth').evaluate(el=>el.scrollWidth<=el.clientWidth))
      assert.equal(await judge.getAttribute('href'),'/judge')
      const submitBox=await signin.boundingBox(),judgeBox=await judge.boundingBox()
      assert(submitBox&&judgeBox&&judgeBox.y>=submitBox.y+submitBox.height&&judgeBox.y+judgeBox.height<=height,
        'judge entry is prominent and visible directly below sign in, without scrolling')
      const word=page.locator('.tb-entry-question .blur-text > span[aria-hidden]').first()
      assert.equal(await word.evaluate(el=>getComputedStyle(el).animationName),reduced?'none':'tb-entry-word')
      const preview=page.locator('.tb-entry-preview')
      if(width>760){
        const b=await preview.boundingBox()
        assert(b)
        await page.mouse.move(b.x+b.width*.75,b.y+b.height*.75)
        assert.notEqual(await preview.evaluate(el=>el.style.getPropertyValue('--yaw')),'')
        assert.equal(await signin.evaluate(el=>getComputedStyle(el).transform),'none','tilt never affects the form')
        await page.mouse.move(1,1)
        assert.equal(await preview.evaluate(el=>el.style.getPropertyValue('--yaw')),'')
        await page.emulateMedia({reducedMotion:'reduce'})
        assert.equal(await word.evaluate(el=>getComputedStyle(el).animationName),'none')
        await page.mouse.move(b.x+b.width*.75,b.y+b.height*.75)
        assert.equal(await preview.evaluate(el=>el.style.getPropertyValue('--yaw')),'')
        await page.mouse.move(1,1)
        await page.emulateMedia({reducedMotion:'no-preference'})
      }else assert(!await preview.isVisible(),'mobile leaves room for the form and judge link')
      for(const item of [email,pass,signin,judge]){
        await page.keyboard.press('Tab')
        assert(await item.evaluate(el=>document.activeElement===el&&el.matches(':focus-visible')))
      }
      await email.fill('owner@example.invalid');await pass.fill('not-a-real-password')
      await signin.press('Enter')
      await page.getByRole('alert').getByText('That invitation could not be confirmed.').waitFor()
      assert.equal(await page.locator('.tb-auth-brand').count(),1)
      assert.deepEqual(await page.evaluate(()=>window.brandFlights),[])
      await signin.click()
      const replacement=page.getByLabel('New password',{exact:true})
      await replacement.waitFor();assert(await replacement.evaluate(el=>el===document.activeElement));assert.equal(await replacement.inputValue(),'')
      assert(!await email.count());assert(!await judge.count())
      const start=await page.locator('.tb-auth-brand svg').boundingBox()
      await replacement.fill('fake-new-password')
      await replacement.press('Enter')
      const dock=page.locator('header.top .tb-board-brand')
      await dock.waitFor()
      await page.waitForFunction(()=>!document.querySelector('.tb-board-brand[data-arriving]'))
      const bound=await dock.boundingBox()
      assert(bound&&bound.x<90&&bound.y<90,'logo docks at the top left, including phone')
      const motions=await page.evaluate(()=>window.brandFlights)
      if(reduced)assert.deepEqual(motions,[])
      else {
        assert(motions.length>0)
        assert(motions.every(m=>m.duration>0&&m.duration<=620))
        const first=motions[0].frames[0].transform.match(/translate\(([-.\d]+)px,([-.\d]+)px\)/)
        assert(first&&Math.abs(start.x-motions[0].left-Number(first[1]))<1&&Math.abs(start.y-motions[0].top-Number(first[2]))<1,
          'logo should depart from its sign-in position: '+JSON.stringify({start,first:motions[0]}))
        assert(Math.hypot(Number(first[1]),Number(first[2]))>=3,'visibly travels before docking')
      }
      assert.deepEqual(payloads.map(b=>b.session),['','','fake-challenge'])
      assert(payloads.every(b=>b.user==='owner@example.invalid'))
      await page.getByRole('button',{name:'Chat options',exact:true}).click()
      await page.getByRole('button',{name:'Memory',exact:true}).click()
      const check=page.getByRole('checkbox',{name:'Use source index only'})
      await check.focus()
      const before=await check.isChecked()
      await check.press('Space')
      assert.notEqual(await check.isChecked(),before,'native Space toggles the styled input')
      assert.equal(await check.evaluate(el=>getComputedStyle(el).appearance),'none')
      assert(await check.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'))
      await page.emulateMedia({forcedColors:'active'})
      assert.equal(await check.evaluate(el=>getComputedStyle(el).appearance),'auto')
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
})
