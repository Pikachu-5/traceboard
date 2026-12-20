// Verify the actual default local workspace, not a component mock or remote service.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright'

Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../../server/index.js')

test('one workspace tool menu keeps the live canvas and source focused', {timeout:75000},async t=>{
  const server=createTraceboardServer()
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
  t.after(()=>browser.close())
  const faults=[]
  for(const [width,height] of [[1366,900],[390,844],[320,700]]){
    const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
    try{
      p.setDefaultTimeout(4500)
      p.on('pageerror',e=>faults.push(e.message))
      await p.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(faults.push(route.request().url()),route.abort()))
      await p.goto(origin)
      const btn=n=>p.getByRole('button',{name:n,exact:true})
      const tools=btn('Workspace tools'),pop=p.getByRole('region',{name:'Workspace tools',exact:true}),draw=btn('Draw'),select=btn('Select or move files')
      const graph=p.locator('svg.diagram')
      const toolOpen=p.locator('.workspace-tool-menu:popover-open')
      const toolClosed=async()=>{
        await toolOpen.waitFor({state:'hidden'})
        await p.locator('.workspace-tools-trigger[aria-expanded=false]').waitFor()
      }
      await graph.waitFor()
      await p.evaluate(()=>document.fonts.ready)
      assert.equal(await btn('Re-index source').count(),0)
      assert.equal(await btn('Draw box').count(),0)
      for(const label of ['Files','Tools','Handoff'])assert(await p.locator('.native-top button>span').filter({hasText:new RegExp('^'+label+'$')}).isVisible(),label)
      assert.equal(await p.locator('.native-top button:visible').count(),4)
      assert.equal(await p.locator('.board-footer .scope').count(),0)
      assert.doesNotMatch(await p.locator('.board-footer').innerText(),/Neighborhood|\d+ (files?|links?)/i)
      assert.match(await graph.locator('desc').textContent(),/^Files near /)
      assert.equal(await graph.getAttribute('aria-describedby'),await graph.locator('desc').getAttribute('id'))
      const seam=await p.locator('.native-top').evaluate(e=>getComputedStyle(e).borderBottomWidth)
      assert.equal(seam,'2px')
      const direct=await p.locator('.board-footer button:visible').evaluateAll(els=>els.map(e=>e.getAttribute('aria-label')||e.innerText))
      assert.deepEqual(direct,['Select or move files','Draw','Overview','Fit diagram'])
      if(width<=390){
        const heights=await p.locator('.board-footer button:visible').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return r.y+r.height/2}))
        assert(Math.max(...heights)-Math.min(...heights)<8,'phone canvas commands should share one row')
      }
      const full=await p.locator('button:visible:not(svg button),[role=combobox]:visible').count()
      t.diagnostic(width+'px: 4 header actions; '+direct.length+' canvas footer actions; '+full+' visible buttons and comboboxes in this local revision.')
      const out=process.env.TRACEBOARD_TOOL_SHOTS
      if(out){await mkdir(out,{recursive:true});await p.screenshot({path:join(out,'workspace-'+width+'.png')})}
      await draw.click()
      assert.equal(await draw.getAttribute('aria-pressed'),'true')
      await tools.focus();await tools.press('Enter');await pop.waitFor()
      await p.keyboard.press('Tab')
      assert(await pop.evaluate(el=>el.contains(document.activeElement)),'Tab into disclosed actions')
      if(out)await p.screenshot({path:join(out,'tools-'+width+'.png')})
      await p.keyboard.press('Escape')
      await toolClosed()
      assert.equal(await draw.getAttribute('aria-pressed'),'true','Escape closes only the menu')
      assert(await tools.evaluate(el=>el===document.activeElement))
      // Reopen repeatedly; don't wait for the queued ARIA update before
      // keyboard focus leaves, since quick Tab was the regression.
      for(let attempt=0;attempt<3;attempt++){
        await tools.click()
        await toolOpen.waitFor()
        await btn('Help: quick tour').focus()
        await p.keyboard.press('Tab')
        await toolClosed()
        assert(await btn('Handoff').evaluate(el=>el===document.activeElement))
      }
      await tools.click();await toolOpen.waitFor();await btn('Draw arrow').click()
      assert.equal(await graph.getAttribute('class'),'diagram arrow')
      await toolClosed()
      await select.click()
      await tools.click();await btn('Zoom in').click();assert.match(await btn('Fit diagram').textContent(),/125%/)
      await p.keyboard.press('Escape');await btn('Fit diagram').click()
      await tools.click();await btn('Map insights').click()
      const insights=p.getByRole('region',{name:'Map evidence'})
      await insights.waitFor();await btn('Close map insights').click()
      assert(await tools.evaluate(el=>el===document.activeElement))
      await p.locator('.studio-first-source').click()
      const source=p.locator('.source-code')
      await source.waitFor()
      await tools.click();await btn('Export SVG').focus();await p.keyboard.press('Escape')
      assert(await source.isVisible(),'Escape must not close the underlying source panel')
      await tools.click();await btn('Browse files').click()
      await toolClosed()
      await btn('Browse files').click()
      const nearby=graph.locator('.box[aria-keyshortcuts]:not([aria-label="server/index.js"])').first()
      const nearbyPath=await nearby.getAttribute('aria-label')
      await nearby.press('Enter')
      await tools.click()
      await btn('Nearby files').click()
      await graph.locator('desc').filter({hasText:'Files near '+nearbyPath+'.'}).waitFor({state:'attached'})
      await btn('Overview').click()
      await graph.locator('desc').filter({hasText:'Repository overview.'}).waitFor({state:'attached'})
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    }finally{await p.close()}
  }
  assert.deepEqual(faults,[])
})
