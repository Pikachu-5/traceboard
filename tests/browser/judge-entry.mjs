// npm run build && node --test tests/browser/judge-entry.mjs
// No AWS or live credentials: mock the judge redemption and workspace APIs.
import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {analyze} from '../../server/analyze.js'
import {watchArrival,checkArrival} from './brand-arrival-checks.mjs'

const origin='https://traceboard.invalid'
const dist=process.env.TRACEBOARD_SIGNIN_DIST||'dist'
const output=process.env.TRACEBOARD_SIGNIN_SCREENSHOTS
const login='Open your workspace'
const judgeCase='Enter with a judge code'
const workspace={...analyze('traceboard',{'src/http.js':'export const open = true'}),hosted:true,snapshotId:'fixture',
  capabilities:{welcomeGuide:false,judgeGuest:true,text:true,sketch:true,patch:true}}
const codeFor=(page)=>page.getByLabel('Judge access code',{exact:true})

test('judge entry scrubs invite fragments and opens the real workspace only after redemption',{timeout:75000},async t=>{
  if(output)await mkdir(output,{recursive:true})
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  for(const [width,height,reduced] of [[1280,800,false],[390,844,false],[320,660,true]]){
    const phone=width<760
    const context=await browser.newContext({viewport:{width,height},reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'})
    const page=await context.newPage(),errors=[],posts=[]
    await watchArrival(page)
    let modelCalls=0,staticCalls=0
    page.on('pageerror',err=>errors.push(err.message));page.setDefaultTimeout(7500)
    await page.route('**/*',async route=>{
      try{
        const req=route.request(),u=new URL(req.url()),path=u.pathname
        assert.equal(u.origin,origin)
        assert.equal(u.hash,'', 'the HTTP request must not carry the fragment')
        if(path==='/favicon.ico')return route.fulfill({status:204})
        if(path==='/judge-pass/')return route.fulfill({contentType:'text/html',body:'<h1>Create my demo link</h1>'})
        if(['/', '/demo', '/judge', '/judge/'].includes(path)||/^\/assets\/[\w.-]+\.(?:css|js)$/.test(path)){
          const html=['/', '/demo', '/judge', '/judge/'].includes(path)
          return route.fulfill({body:await readFile(join(dist,html?'index.html':path.slice(1))),
            contentType:html?'text/html':path.endsWith('.css')?'text/css':'text/javascript'})
        }
        assert.equal(req.method(),'POST')
        if(path==='/api/workspace'){
          const signed=(await req.allHeaders()).cookie?.includes('__Host-trace-fixture=accepted')
          return signed?route.fulfill({json:workspace}):route.fulfill({status:401,json:{login:true}})
        }
        if(path==='/api/ask'){
          modelCalls++
          assert.equal(req.postDataJSON().consent,true)
          if(modelCalls===1){
            assert.equal(req.postDataJSON().turnMode,'handoff')
            return route.fulfill({json:{provenance:{provider:'bedrock'},revision:workspace.revision,digest:workspace.digest,commit:null,
              handoff:{title:'Fixture handoff from Bedrock',sections:[{heading:'Start here',items:[
                {text:'Open the entry point.',citations:[{id:'src/http.js',line:1}]}
              ]}]}}})
          }
          return route.fulfill({status:429,json:{code:phone?'JUDGE_BUDGET':'JUDGE_SESSION_LIMIT',error:'Fixture allowance exhausted.'}})
        }
        if(path==='/api/investigate'){
          staticCalls++
          return route.fulfill({json:{steps:[{id:'src/http.js',line:1,label:'static',caption:'The entry point exports open.'}]}})
        }
        assert.equal(path,'/api/judge/redeem')
        assert.equal(u.search,'')
        assert.equal((await req.allHeaders()).referer,undefined)
        const sent=req.postDataJSON()
        assert.deepEqual(Object.keys(sent),['code'])
        posts.push(sent.code)
        assert.equal(new URL(page.url()).hash,'','address bar clears before redemption')
        assert.equal(new URL(page.url()).search,'')
        await new Promise(r=>setTimeout(r,90))
        if(sent.code==='pass-for-judge')return route.fulfill({json:{success:true},headers:{
          'Set-Cookie':'__Host-trace-fixture=accepted; Secure; Path=/; SameSite=Strict; HttpOnly'
        }})
        if(sent.code==='full-invite')return route.fulfill({status:429,json:{code:'JUDGE_SEATS'}})
        if(sent.code==='used-allowance')return route.fulfill({status:429,json:{code:'JUDGE_BUDGET'}})
        return route.fulfill({status:403,json:{code:'JUDGE_INVITE',error:'not for displaying'}})
      }catch(e){errors.push(e.message);await route.abort().catch(()=>{})}
    })
    try{
      await page.goto(origin+'/demo')
      await page.getByRole('heading',{name:login}).waitFor()
      const judge=page.getByRole('link',{name:judgeCase})
      assert(await judge.isVisible())
      await judge.press('Enter')
      await page.getByRole('heading',{name:'Judge access'}).waitFor()
      assert.equal(await page.locator('header,[role=banner]').count(),0,'judge sign-in has no header')
      if(output)await page.screenshot({path:join(output,phone?'judge-phone.png':'judge-desktop.png')})
      assert.equal(new URL(page.url()).pathname,'/judge')
      assert(await page.getByRole('button',{name:'Open workspace'}).isDisabled())
      const pass=page.getByRole('link',{name:'Get a judge pass',exact:true})
      await pass.waitFor()
      assert.equal(await pass.getAttribute('href'),'/judge-pass/')
      await page.getByText(/15 requests per session and 50 shared per day/).waitFor()
      assert.equal(await page.getByText(/December 30/).count(),0)
      await pass.click()
      await page.getByRole('heading',{name:'Create my demo link'}).waitFor()
      await page.goBack()
      await codeFor(page).waitFor()
      for(const [code,pattern] of [['wrong-code',/invalid or has expired/],['full-invite',/access limit/],['used-allowance',/judge limit reached.*midnight IST/]]){
        await codeFor(page).fill(code)
        await codeFor(page).press('Enter')
        await page.getByRole('alert').getByText(pattern).waitFor()
        assert.equal(await codeFor(page).inputValue(),'')
        assert.equal(await page.getByRole('heading',{name:'Repository map'}).count(),0)
      }
      await page.getByRole('link',{name:'Back to workspace sign-in'}).click()
      await page.getByRole('heading',{name:login}).waitFor()
      await page.goto(origin+'/judge?invite=pass-for-judge')
      await page.getByRole('heading',{name:'Judge access'}).waitFor()
      assert.equal(new URL(page.url()).search,'')
      assert.deepEqual(posts,['wrong-code','full-invite','used-allowance'],'query strings don’t redeem')
      assert(await page.locator('.tb-auth').evaluate(el=>el.scrollWidth<=el.clientWidth))
      if(phone){
        await codeFor(page).fill(' pass-for-judge ')
      }else{
        await page.goto(origin+'/judge/#invite=pass-for-judge')
        await page.getByRole('heading',{name:'Judge access'}).waitFor()
        assert.equal(await codeFor(page).inputValue(),'pass-for-judge')
        assert.equal(await page.getByRole('link',{name:'Get a judge pass',exact:true}).count(),0)
        assert.equal(new URL(page.url()).hash,'')
        assert.deepEqual(posts,['wrong-code','full-invite','used-allowance'],'opening the invite URL alone does not redeem it')
      }
      await page.getByText(/For usage analytics/).waitFor()
      await page.getByRole('button',{name:'Open workspace'}).click()
      await page.getByRole('heading',{name:'Repository map'}).waitFor()
      await checkArrival(page,reduced)
      assert.equal(page.url(),origin+'/')
      assert.equal(await page.locator('.native-repo').innerText(),'traceboard')
      assert.deepEqual(posts,['wrong-code','full-invite','used-allowance','pass-for-judge'])
      assert.deepEqual(await page.evaluate(()=>Object.values(localStorage).concat(Object.values(sessionStorage)).filter(v=>v.includes('pass-for-judge'))),[])
      await page.getByRole('button',{name:'Workspace tools'}).click()
      for(const name of ['Open repo','Re-index source','Help: quick tour','Shared board','Memory','Start voice','Narrate replies'])
        assert.equal(await page.getByRole('button',{name,exact:true}).count(),0,name)
      await page.keyboard.press('Escape')
      await page.getByRole('button',{name:'Judge workspace options'}).click()
      await page.getByRole('dialog',{name:'Judge workspace'}).waitFor()
      await page.getByRole('button',{name:'Keep exploring'}).click()
      await page.getByRole('button',{name:'Browse files'}).click()
      await page.getByRole('navigation',{name:'Files'}).getByRole('button',{name:'http.js',exact:true}).click()
      await page.getByRole('button',{name:'Handoff',exact:true}).click()
      await page.getByRole('button',{name:'Generate with Bedrock'}).click()
      await page.getByRole('heading',{name:'Fixture handoff from Bedrock'}).waitFor()
      await page.getByRole('button',{name:'Close handoff'}).click()
      const field=page.getByRole('textbox',{name:'Message Traceboard'})
      await field.fill('Explain the entry point.')
      await page.getByRole('button',{name:'Send message'}).click()
      await page.getByRole('status').filter({hasText:phone?/Today’s judge limit reached.*midnight IST/:/Judge limit reached.*session’s AI allowance/}).waitFor()
      await field.fill('Where is the entry point?')
      await page.getByRole('button',{name:'Send message'}).click()
      await page.getByText('The entry point exports open.',{exact:true}).waitFor()
      assert.equal(modelCalls,2)
      assert.equal(staticCalls,1)
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
})
