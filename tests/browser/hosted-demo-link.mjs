// npm run build && node --test tests/browser/hosted-demo-link.mjs
// Exercise the production entrypoint, cookie and workspace handlers. AWS
// clients are stubbed; the browser never leaves the loopback test service.
import test from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {readdir} from 'node:fs/promises'
import {CognitoIdentityProviderClient,InitiateAuthCommand} from '@aws-sdk/client-cognito-identity-provider'
import {chromium} from 'playwright'
import {hostedFixture} from '../../server/tests/hostedFixture.js'

test('submitted demo URLs open the real workspace after the normal sign-in',{timeout:90000},async t=>{
  process.env.TRACEBOARD_GUIDE='0'
  const f=await hostedFixture(t),site='https://workspace.invalid'
  t.mock.method(CognitoIdentityProviderClient.prototype,'send',async command=>{
    assert(command instanceof InitiateAuthCommand)
    const credentials=command.input.AuthParameters
    if(credentials.USERNAME!=='judge@example.invalid'||credentials.PASSWORD!=='Fake-invitation!9')throw Error('Invalid fixture credentials')
    return {AuthenticationResult:{IdToken:'viewer'}}
  })
  async function fetchLocal(method,path,body=null,cookie){
    const res=await new Promise((resolve,reject)=>{
      const headers={Host:'test.cloudfront.net','Content-Type':'application/json'}
      if(cookie)headers.Cookie=cookie
      const req=request({host:'127.0.0.1',port:f.port,path,method,headers},resolve)
      req.on('error',reject);req.end(body)
    })
    const chunks=[];for await(const d of res)chunks.push(d)
    return {status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}
  }
  const root=await fetchLocal('GET','/')
  assert.equal(root.status,200)
  for(const path of ['/demo','/demo/']){
    assert.deepEqual((await fetchLocal('GET',path)).body,root.body,path)
    assert.equal((await fetchLocal('HEAD',path)).status,200,path)
  }
  assert.equal((await fetchLocal('GET','/demo/anything')).status,404)
  assert(!(await readdir('dist/assets')).some(name=>name.startsWith('JudgePreview-')),'no new replay assets')
  for(const path of ['/assets/JudgePreview-C6miOkUM.css','/assets/JudgePreview-CaPleOjR.js'])
    assert.equal((await fetchLocal('GET',path)).status,404,'old replay asset: '+path)
  for(const path of ['workspace','folder','history','ask','save'])
    assert.equal((await fetchLocal('POST','/api/'+path,'{}')).status,401,path)

  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  for(const phone of [false,true]){
    const ctx=await browser.newContext({viewport:phone?{width:360,height:780}:{width:1440,height:860},reducedMotion:phone?'reduce':'no-preference',serviceWorkers:'block'})
    const page=await ctx.newPage(),errors=[],api=[]
    const path=phone?'/demo/':'/demo'
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000)
    await page.route('**/*',async route=>{
      try{
        const r=route.request(),u=new URL(r.url())
        assert.equal(u.origin,site,'only this document origin')
        const x=await fetchLocal(r.method(),u.pathname,r.postDataBuffer(),(await r.allHeaders()).cookie)
        const headers={'content-type':x.headers['content-type']||'application/octet-stream'}
        if(x.headers['set-cookie'])headers['set-cookie']=x.headers['set-cookie'][0]
        if(u.pathname.startsWith('/api/'))api.push([u.pathname,x.status])
        return route.fulfill({status:x.status,body:x.body,headers})
      }catch(e){errors.push(e.message);await route.abort().catch(()=>{})}
    })
    try{
      await page.goto(site+path)
      const signin=page.getByRole('heading',{name:'Open your workspace'})
      await signin.waitFor()
      assert.equal(await page.locator('.judge-page').count(),0)
      assert.equal(await page.getByRole('link',{name:'Try the demo without signing in'}).count(),0)
      assert.equal(await page.getByRole('heading',{name:'Repository map'}).count(),0)
      assert.deepEqual(api,[['/api/workspace',401]])
      await page.getByLabel('Email',{exact:true}).fill('judge@example.invalid')
      const password=page.getByLabel('Password',{exact:true})
      await password.fill('Incorrect-password!9')
      await page.getByRole('button',{name:'Sign in',exact:true}).click()
      await page.getByRole('alert').getByText('Sign-in failed. Check the invitation and password.').waitFor()
      assert.deepEqual(await ctx.cookies(),[])
      await password.fill('Fake-invitation!9')
      await page.getByRole('button',{name:'Sign in',exact:true}).click()
      await page.getByRole('heading',{name:'Repository map'}).waitFor()
      assert.equal(new URL(page.url()).pathname,path)
      assert(api.some(([route,status])=>route==='/api/workspace'&&status===200))
      assert.equal(await page.locator('.native-repo').innerText(),'traceboard')
      const cookie=(await ctx.cookies()).find(c=>c.name==='__Host-trace')
      assert(cookie?.secure&&cookie.httpOnly)
      assert.deepEqual(errors,[])
    }finally{await ctx.close()}
  }
})
