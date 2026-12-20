// Verify the shipped composer against a real local index. No login, models
// or microphone: choosing prompts, mentions or sources must not send a turn.
import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'

test('one starting action, editable prompt tools and a cited source stack at three widths',{timeout:90000},async t=>{
  Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
  const {createTraceboardServer}=await import('../../server/index.js'),server=createTraceboardServer()
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined),headless:true})
  t.after(()=>browser.close())
  const output=process.env.TRACEBOARD_CHAT_SCREENSHOTS
  if(output)await mkdir(output,{recursive:true})
  for(const [width,height] of [[1440,900],[390,844],[320,700]]){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
    const errors=[],turns=[]
    page.setDefaultTimeout(8000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
      const url=new URL(r.request().url())
      if(url.origin!==origin){errors.push(url.origin);return r.abort()}
      if(/^\/api\/(investigate|ask|learning|voice)/.test(url.pathname))turns.push(url.pathname)
      return r.continue()
    })
    try{
      await page.goto(origin)
      const chat=page.getByRole('region',{name:'Canvas conversation',exact:true})
      const button=name=>chat.getByRole('button',{name,exact:true}),entry=chat.getByRole('textbox',{name:'Message Traceboard'})
      const tools=button('Chat options'),sheet=chat.getByRole('group',{name:'Chat options'}),start=button('Show me where to start')
      const capture=async name=>{if(output)await page.screenshot({path:join(output,'after-'+name+'-'+width+'.png')})}
      const active=el=>el.evaluate(n=>n===n.ownerDocument.activeElement)
      const hit=el=>el.evaluate(n=>{const b=n.getBoundingClientRect();return b.width>0&&b.height>0&&n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))})
      await start.waitFor()
      await page.evaluate(()=>document.fonts.ready)
      assert.equal(await chat.getByRole('heading',{name:'Chat'}).count(),1)
      assert.equal(await chat.getByRole('button').count(),4)
      assert(await hit(start));assert(await hit(entry));assert(await hit(tools))
      assert.equal(await entry.getAttribute('aria-describedby'),await chat.locator('.ntv-hint').getAttribute('id'))
      assert(await chat.evaluate(n=>n.scrollWidth<=n.clientWidth))
      await capture('initial')
      await entry.fill('My own follow-up')
      await tools.press('Enter');await sheet.waitFor()
      await capture('tools')
      for(const name of ['Mention a file','Trace a dependency','Explore change impact','Memory'])assert(await hit(button(name)),name+' at '+width)
      await tools.press('Tab')
      assert(await active(button('Mention a file')))
      await page.keyboard.press('Tab');await page.keyboard.press('Enter')
      const keep=button('Keep draft');await keep.waitFor()
      assert.equal(await entry.inputValue(),'My own follow-up')
      await keep.press('Enter')
      assert(await active(entry));assert.equal(await entry.inputValue(),'My own follow-up')
      await tools.press('Enter');await button('Explore change impact').press('Enter')
      await button('Replace draft').press('Enter');assert.match(await entry.inputValue(),/affected/)
      await entry.fill('');await tools.press('Space')
      await button('Mention a file').press('Enter')
      const deck=chat.getByRole('listbox',{name:'Mention a file'})
      await deck.waitFor();await entry.press('ArrowDown')
      // Make the fast "pick mention, open Options" sequence deterministic:
      // a late frame from inserting the mention must not steal Options focus.
      await page.evaluate(()=>{
        const frame=requestAnimationFrame,pending=[]
        window.requestAnimationFrame=fn=>(pending.push(fn),0)
        document.addEventListener('release-prompt-frame',()=>{
          window.requestAnimationFrame=frame
          for(const fn of pending)fn(performance.now())
        },{once:true})
      })
      await entry.press('Enter')
      assert.match(await entry.inputValue(),/^@\S.* $/)
      await entry.fill('');await tools.press('Enter')
      await page.evaluate(()=>document.dispatchEvent(new Event('release-prompt-frame')))
      assert(await active(tools),'inserting a mention must not take focus from Options later')
      await button('Memory').press('Enter')
      await chat.getByRole('heading',{name:'Repository memory'}).waitFor()
      await button('Close memory').press('Escape');assert(await active(tools))
      assert.deepEqual(turns,[])
      await start.press('Enter')
      const stack=chat.locator('.source-stack').first()
      const first=stack.getByRole('button',{name:/^Open source /})
      await first.waitFor()
      assert(await active(entry),'the keyboard can follow up immediately after Start')
      assert.equal(await first.count(),1)
      const lead=await first.getAttribute('aria-label'),all=stack.getByRole('button',{name:/View all .* sources/})
      await capture('evidence')
      await all.press('Enter')
      const card=stack.locator('.stack-preview')
      assert.equal(await card.getByRole('button').getAttribute('aria-label'),lead)
      await page.keyboard.press('ArrowRight');assert.notEqual(await card.getByRole('button').getAttribute('aria-label'),lead)
      await page.keyboard.press('Home');assert.equal(await card.getByRole('button').getAttribute('aria-label'),lead)
      await page.keyboard.press('Escape');assert(await active(all))
      await first.press('Enter')
      const source=page.getByRole('complementary',{name:'Source',exact:true})
      await source.getByRole('heading').first().waitFor()
      await entry.fill('/impact');await entry.press('Tab')
      assert.match(await entry.inputValue(),/affected/)
      await entry.press('Shift+Enter')
      assert((await entry.inputValue()).includes('\n'))
      assert.deepEqual(turns,['/api/investigate'])
      assert.deepEqual(errors,[])
    }finally{await page.close()}
  }
})
