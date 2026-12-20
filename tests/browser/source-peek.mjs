// Run after npm run build. Exercise a real folder import and its original text,
// with no model, AWS, microphone or external network access.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'

Object.assign(process.env,{TRACEBOARD_GUIDE:'0',TRACEBOARD_HOSTED:'0',TRACEBOARD_BEDROCK:'0',
  TRACEBOARD_RUNNER:'0',TRACEBOARD_FIXTURE_RUNNER:'0',AWS_EC2_METADATA_DISABLED:'true'})
const {createTraceboardServer}=await import('../../server/index.js')
const prices=[
  '// Keep money in cents until formatting.',
  'export function subtotal(items) {',
  '  return items.reduce((total, item) =>',
  '    total + item.priceCents * item.quantity, 0)',
  '}',
  '',
  'export const currency = "INR"',
  '',
  'export function format(cents) {',
  '  return new Intl.NumberFormat("en-IN", {',
  '    style: "currency",',
  '    currency,',
  '  }).format(cents / 100)',
  '}'
]
test('one file title and eight real source lines on desktop and narrow screens',{timeout:90000},async t=>{
  const scratch=await mkdtemp(join(tmpdir(),'traceboard-peek-'))
  t.after(()=>rm(scratch,{recursive:true,force:true}))
  const folder=join(scratch,'sample-checkout')
  await mkdir(join(folder,'src'),{recursive:true})
  await writeFile(join(folder,'src','checkout.js'),"import { subtotal } from './prices.js'\nexport function checkout(cart){return subtotal(cart.items)}\n")
  await writeFile(join(folder,'src','prices.js'),prices.join('\r\n')+'\r\n')
  const server=createTraceboardServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
  t.after(()=>browser.close())
  for(const [width,height] of [[1366,900],[390,844],[320,700]]){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
    try{
      const errors=[],requests=[]
      page.on('pageerror',e=>errors.push(e.message))
      page.setDefaultTimeout(9000)
      await page.route('**/*',route=>{
        const url=new URL(route.request().url())
        if(url.origin!==origin){errors.push('External request: '+url.origin);return route.abort()}
        if(url.pathname.startsWith('/api/'))requests.push(url.pathname)
        return route.continue()
      })
      const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true})
      await page.goto(origin)
      await btn('Open repo').click()
      const dialog=page.getByRole('dialog',{name:'Open repository'})
      await dialog.getByLabel('Local folder').setInputFiles(folder)
      await btn('Map selected files',dialog).click()
      await dialog.waitFor({state:'hidden'})
      await btn('Collapse chat').click()
      await btn('Browse files').click()
      const tree=page.getByRole('navigation',{name:'Files',exact:true})
      await btn('prices.js',tree).press('Enter')
      const source=page.getByRole('complementary',{name:'Source',exact:true})
      const heading=source.getByRole('heading',{name:'src/prices.js'})
      await heading.waitFor()
      assert(await heading.evaluate(el=>el===document.activeElement),'focus enters the opened excerpt')
      const code=source.getByRole('region',{name:'Source lines'})
      await btn('Select line 2',code).click()
      assert.deepEqual(await code.locator(':scope > div > code').allTextContents(),prices.slice(0,8))
      assert.equal(await code.locator(':scope > div > code').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)')
      assert.equal((await source.innerText()).split('src/prices.js').length-1,1)
      assert.doesNotMatch(await source.innerText(),/[·•]/)
      assert.equal(await page.locator('.native-focus').count(),0)
      assert.equal(await page.locator('.ntv-selection span').innerText(),'Line 2 selected')
      const field=page.getByRole('textbox',{name:'Message Traceboard'})
      assert.match(await field.getAttribute('placeholder'),/this code/)
      await code.locator('.source-token-keyword').first().waitFor()
      const view=await source.boundingBox(),stage=await page.locator('.native-stage').boundingBox()
      assert(view.height<stage.height-30,'peek should leave the map visible')
      if(width<=390){
        // A Playwright click may first scroll a clipped control into view. Test
        // all three surfaces before scrolling: file on map, last line, footer.
        const initiallyVisible=el=>{
          const r=el.getBoundingClientRect()
          return r.width>0&&r.height>0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }
        assert(await btn('src/prices.js',page.locator('.diagram')).evaluate(initiallyVisible),'selected map file is not covered by the excerpt')
        assert(await btn('Select line 8',code).evaluate(initiallyVisible),'eighth source line is visible immediately')
        const disclosure=btn('Open full file',source)
        const clipped=await disclosure.evaluate(el=>new Promise(resolve=>{
          const observer=new IntersectionObserver(([entry])=>{observer.disconnect();resolve(entry.intersectionRatio<.999)})
          observer.observe(el)
        }))
        assert(!clipped&&await disclosure.evaluate(initiallyVisible),'full-file disclosure is entirely visible without scrolling')
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
      if(width===320){
        const guttersStayPut=await code.evaluate(el=>{
          el.scrollLeft=el.scrollWidth
          const at=el.getBoundingClientRect().left+el.clientLeft
          const aligned=el.scrollLeft>0&&[...el.querySelectorAll(':scope > div > button')].every(button=>
            Math.abs(at-button.getBoundingClientRect().left)<1)
          el.scrollLeft=0
          return aligned
        })
        assert(guttersStayPut,'all line numbers remain pinned when the code scrolls sideways')
      }
      if(process.env.TRACEBOARD_PEEK_SCREENSHOTS){
        await mkdir(process.env.TRACEBOARD_PEEK_SCREENSHOTS,{recursive:true})
        await page.mouse.move(1,1)
        await page.screenshot({path:join(process.env.TRACEBOARD_PEEK_SCREENSHOTS,'source-peek-'+width+'.png')})
      }
      await btn('Open full file',source).click()
      const line=source.getByRole('spinbutton',{name:'Line number'})
      await line.fill('13');await line.press('Enter')
      assert.equal(await btn('Select line 13',code).getAttribute('aria-current'),'location')
      await btn('Back to excerpt',source).click()
      const rows=await code.locator(':scope > div > code').allTextContents()
      assert.equal(rows.length,8)
      assert(rows.includes(prices[12])&&!rows.includes(prices[0]))
      await btn('Back',source).click()
      assert.equal(await btn('Select line 2',code).getAttribute('aria-current'),'location')
      assert(await btn('Back',source).evaluate(el=>el===document.activeElement))
      await btn('Forward',source).click()
      assert.equal(await btn('Select line 13',code).getAttribute('aria-current'),'location')
      await btn('Close panel',source).press('Escape')
      await source.waitFor({state:'hidden'})
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Browse files')
      const inspect=page.getByRole('button',{name:'Inspect selected source src/prices.js:13',exact:true})
      await inspect.press('Enter')
      await heading.waitFor()
      await btn('Close panel',source).click()
      await page.waitForFunction(()=>document.activeElement?.classList.contains('native-focus'))
      assert.deepEqual(errors,[])
      assert(requests.every(s=>s==='/api/workspace'||s==='/api/folder'),requests.join(', '))
    }finally{await page.close()}
  }
})
