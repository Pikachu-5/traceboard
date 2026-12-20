// Run from the checkout after npm run build. This exercises actual folder import
// and the real local index. No fake API responses, account, provider or repo execution.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import test from 'node:test'
import {chromium} from 'playwright'
Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',
  TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../../server/index.js')
const button=(p,name)=>p.getByRole('button',{name,exact:true})
test('local folder and follow-up share one working canvas',{timeout:90000},async t=>{
  const scratch=await mkdtemp(join(tmpdir(),'traceboard-native-local-'))
  t.after(()=>rm(scratch,{recursive:true,force:true}))
  const folder=process.env.TRACEBOARD_NATIVE_FOLDER?resolve(process.env.TRACEBOARD_NATIVE_FOLDER):join(scratch,'sample-checkout')
  if(!process.env.TRACEBOARD_NATIVE_FOLDER){
    await mkdir(join(folder,'src'),{recursive:true})
    await writeFile(join(folder,'src','checkout.js'),"import { subtotal } from './prices.js'\nexport function checkout(cart){return subtotal(cart.items)}\n")
    await writeFile(join(folder,'src','prices.js'),[
      '// Keep money in cents until formatting.',
      'export function subtotal(items) {',
      '  return items.reduce((total, item) =>',
      '    total + item.priceCents * item.quantity, 0)',
      '}',
      '',
      'export const currency = "INR"',''
    ].join('\n'))
  }
  const server=createTraceboardServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(r=>server.close(r)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  for(const width of [1366,390]){
    const page=await browser.newPage({viewport:{width,height:width===390?844:900},reducedMotion:'reduce',serviceWorkers:'block'})
    try{
      const errors=[],calls=[]
      page.on('pageerror',e=>errors.push(e.message))
      page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))calls.push(new URL(r.url()).pathname)})
      await page.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){errors.push(r.request().url());return r.abort()}return r.continue()})
      page.setDefaultTimeout(10000)
      await page.goto(origin)
      await button(page,'Open repo').click()
      const dialog=page.getByRole('dialog',{name:'Open repository'})
      await dialog.getByLabel('Local folder').setInputFiles(folder)
      if(!process.env.TRACEBOARD_NATIVE_FOLDER){
        const firstFile=dialog.getByRole('checkbox',{name:'src/checkout.js'})
        await firstFile.press('Space')
        assert.equal(await firstFile.isChecked(),false)
        await dialog.getByText(/^1 selected \([\d.]+ MB\)/).waitFor()
        await firstFile.press('Space')
        assert.equal(await firstFile.isChecked(),true)
      }
      await button(dialog,'Map selected files').click()
      await dialog.waitFor({state:'hidden'})
      await button(page,'Open repo').getByText(basename(folder),{exact:true}).waitFor()
      const question=page.getByRole('textbox',{name:'Message Traceboard'})
      await question.waitFor()
      assert.equal(await page.getByRole('navigation',{name:'Change review stages'}).count(),0)
      assert.equal(await page.locator('.workspace-tools').count(),0)
      const obsolete=page.getByRole('button',{name:/^(Source|Trace|Plan|Patch|Explore repo|Advanced tools|Trace this change|Sketch change|Share handoff)$/})
      assert.equal(await obsolete.count(),0)
      const graph=page.locator('svg.diagram').first()
      await graph.waitFor()
      const board=page.locator('.native-stage .board')
      await board.evaluate(e=>e.dataset.realLocalFixture='same-canvas')
      const orientation=page.waitForResponse(res=>res.url().endsWith('/api/investigate')&&res.ok())
      await button(page,'Show me where to start').click()
      const firstSteps=(await (await orientation).json()).steps
      assert(firstSteps?.length,'orientation needs a real source anchor')
      const ask=async value=>{
        await question.fill(value)
        const response=page.waitForResponse(res=>res.url().endsWith('/api/investigate')&&res.ok())
        await button(page,'Send message').click()
        return (await response).json()
      }
      const first=await ask(process.env.TRACEBOARD_NATIVE_QUESTION||'Where does checkout get its subtotal?')
      assert(first.steps?.some(s=>new RegExp(process.env.TRACEBOARD_NATIVE_EXPECT||'prices|checkout','i').test(s.id)))
      const opening=page.getByRole('button',{name:/^(Open source|Open .*?:\d+$)/i}).last()
      await opening.click()
      await page.locator('.source-view').waitFor()
      if(!process.env.TRACEBOARD_NATIVE_FOLDER){
        const code=page.getByRole('region',{name:'Source lines'})
        await code.locator('.source-token-keyword').first().waitFor()
        assert.equal(await code.locator('.current button[aria-current=location]').count(),1)
        assert.equal(await code.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(30, 30, 30)')
        const active=code.locator('.current button[aria-current=location]')
        await active.focus()
        assert(await active.evaluate(e=>e===document.activeElement))
        if(process.env.TRACEBOARD_SOURCE_SCREENSHOT)
          await page.screenshot({path:join(process.env.TRACEBOARD_SOURCE_SCREENSHOT,'source-colors-'+width+'.png')})
      }
      const follow=await ask(process.env.TRACEBOARD_NATIVE_FOLLOWUP||'How are prices and quantity combined?')
      assert(follow.steps?.length)
      const marked=page.locator('svg.diagram .box[tabindex]').first()
      await marked.waitFor()
      await question.fill('Keep my unsent draft')
      const beforeInk=calls.length
      await marked.press('b')
      await page.getByRole('button',{name:/Inspect selected source/}).waitFor()
      assert.equal(calls.length,beforeInk)
      assert.equal(await question.inputValue(),'Keep my unsent draft')
      assert.equal(await board.getAttribute('data-real-local-fixture'),'same-canvas')
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
      assert(!calls.some(path=>['/api/ask','/api/patch','/api/sketch','/api/save'].includes(path)),calls.join(','))
      assert.deepEqual(errors,[])
    }finally{await page.close()}
  }
})
