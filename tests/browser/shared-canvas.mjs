// npm run build && node tests/browser/shared-canvas.mjs
// Two isolated browser contexts exercise real UI, collaboration sockets and
// hosted HTTP handlers. The reserved .invalid origin is intercepted entirely;
// every service request is bridged to a loopback-only, in-memory fixture.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {WebSocket} from 'ws'
import {hostedFixture} from '../../server/tests/hostedFixture.js'

// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
const origin='https://traceboard.invalid'
const input={name:'team/fixture',files:{'api.js':"import './db.js'\nexport const clue=1\n",'db.js':'export const total=3\n'}}
const button=(base,name)=>base.getByRole('button',{name,exact:true})

const live=p=>p.getByRole('group',{name:'Shared board'})

const ink=p=>p.locator('.live-overlay > g > polyline:not([data-live-id])')
const viewport={width:1536,height:960}

test('shared canvas: invite, camera, jump to source, reconcile ink and revoke',{timeout:75_000},async t=>{
  const service=await hostedFixture(t)
  if(process.env.TRACEBOARD_TEST_ROOT)process.chdir(process.env.TRACEBOARD_TEST_ROOT)
  const errors=[],sockets=new Map()
  const browser=await chromium.launch({channel:process.env.TRACEBOARD_BROWSER ||
    (process.platform==='win32'?'msedge':undefined),headless:true})
  async function page(who) {
    const p=await browser.newPage({viewport,serviceWorkers:'block'})
    p.setDefaultTimeout(7000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('dialog',dialog=>dialog.accept())
    await p.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname
      try {
        assert.equal(url.origin,origin)
        if(path==='/' || /^\/assets\/[\w-]+\.(js|css)$/.test(path)) {
          const type=path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css'
          const body=await readFile(path==='/'?'dist/index.html':'dist'+path)
          return await route.fulfill({body,contentType:type+'; charset=utf-8'})
        }
        if(path==='/favicon.ico')return await route.fulfill({status:204})
        assert.equal(req.method(),'POST')
        assert.match(path,/^\/api\/(workspace|history|save|restore|walkthrough|governance|live|capabilities)$/)
        const json=path==='/api/workspace'?await service.post(who,'folder',input):
          await service.post(who,path.slice(5),req.postDataJSON())
        await route.fulfill({json})
      } catch(e) {errors.push(e.message);await route.abort().catch(()=>{})}
    })
    await p.routeWebSocket('**/*',socket=>{
      if(socket.url()!=='wss://traceboard.invalid/collaboration') {
        errors.push('Unexpected WebSocket')
        return socket.close({code:4403})
      }
      const peer=new WebSocket('ws://127.0.0.1:'+service.port+'/collaboration',{headers:service.headers(who)})
      sockets.set(who,peer)
      socket.onMessage(data=>{
        if(peer.readyState===WebSocket.OPEN)peer.send(data)
        else if(peer.readyState===WebSocket.CONNECTING)peer.once('open',()=>peer.send(data))
      })
      peer.on('message',bytes=>socket.send(bytes.toString()))
      socket.onClose(()=>peer.close())
      peer.on('error',e=>errors.push(e.message))
      peer.on('close',code=>socket.close({code:code===1006?4410:code}).catch(()=>{}))
    })
    await p.goto(origin)
    await p.locator('svg.diagram .box').first().waitFor()
    return p
  }
  async function join(p,code,name) {
    await button(p,'Live board').click()
    const dialog=p.getByRole('dialog',{name:'Live board'})
    await dialog.getByLabel('Walkthrough code').fill(code)
    await dialog.getByLabel('Display name').fill(name)
    await button(dialog,'Join board').click()
    await button(live(p),'Shared pen').waitFor()
  }
  async function drag(p,x,y,dx,dy) {
    await p.mouse.move(x,y)
    await p.mouse.down()
    await p.mouse.move(x+dx,y+dy,{steps:5})
    await p.mouse.up()
  }
  async function draft(p,dx,dy) {
    await button(live(p),'Draft move').click()
    const point=await p.locator('[data-live-id]').first().evaluate(el=>{
      const v=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM())
      return [v.x,v.y]
    })
    await drag(p,...point,dx,dy)
    await live(p).getByText(/1 unsynced change/).waitFor()
    assert.equal(await button(live(p),'Retry change').count(),0)
  }

  try {
    const owner=await page('owner'),editor=await page('editor')
    await button(editor,'Live board').click()
    await button(editor,'Show my member ID').click()
    const member=await editor.getByLabel('member ID',{exact:true}).inputValue()
    assert.equal(member,service.actors.editor)
    await button(editor,'Cancel').click()
    await button(owner,'Live board').click()
    await owner.getByText('Share with one member',{exact:true}).click()
    await owner.getByLabel(/Recipient.s member ID/).fill(member)
    await button(owner,'Grant access').click()
    const code=await owner.getByLabel('walkthrough code',{exact:true}).inputValue()
    await button(owner,'Join live board').click()
    assert.equal(await owner.locator('input[name=invite]').inputValue(),code)
    await owner.getByLabel('Display name').fill('River')
    await button(owner,'Join board').click()
    await join(editor,code,'Brook')
    await button(owner,'Present').click()
    await button(editor,'Follow River').click()
    const svg=owner.locator('svg.diagram')
    const before=await svg.getAttribute('viewBox')
    await svg.hover()
    await owner.mouse.wheel(0,-180)
    await owner.waitForFunction(old=>document.querySelector('svg.diagram').getAttribute('viewBox')!==old,before)
    await editor.waitForFunction(box=>document.querySelector('svg.diagram').getAttribute('viewBox')===box,await svg.getAttribute('viewBox'))
    await button(editor,'Stop following').click()
    await button(owner,'Stop presenting').click()
    await button(owner,'Shared overview').click()
    await button(editor,'Shared overview').click()
    await owner.locator('svg.diagram .box[aria-label="api.js"]').click()
    await button(owner,'Send location').click()
    await button(editor,'Open api.js:1').click()
    await editor.locator('.source-view').waitFor()
    await button(live(owner),'Shared pen').click()
    const map=await owner.locator('svg.diagram').boundingBox()
    // Cursor delivery is intentionally rate-limited. Check it before the drag,
    // while the layout is stable, and keep moving until a sample is observed.
    const cursor=editor.locator('.live-overlay text').filter({hasText:'River'})
    for(let i=0;i<4 && !await cursor.isVisible();i++) {
      await owner.mouse.move(map.x+map.width*.48+i*8,map.y+map.height*.62,{steps:4})
      await cursor.waitFor({timeout:450}).catch(e=>{if(e.name!=='TimeoutError')throw e})
    }
    assert(await cursor.isVisible(),'recipient should see the named cursor')
    await drag(owner,map.x+map.width*.41,map.y+map.height*.47,80,32)
    await ink(editor).first().waitFor()
    await live(owner).locator('.live-recovery').waitFor({state:'detached'})
    assert.equal(await ink(owner).count(),1)
    assert.equal(await ink(editor).count(),1)
    for(const peer of sockets.values())peer.terminate()
    await draft(owner,44,0);await draft(editor,0,55)
    await button(live(owner),'Reconnect').click()
    await button(live(owner),'Retry change').click()
    await live(owner).locator('.live-recovery').waitFor({state:'detached'})
    await button(live(editor),'Reconnect').click()
    await button(live(editor),'Add mine separately').click()
    await live(editor).locator('.live-recovery').waitFor({state:'detached'})
    await ink(owner).nth(1).waitFor()
    const positions=async p=>ink(p).evaluateAll(paths=>paths.map(path=>path.getAttribute('points')))
    const accepted=await positions(owner)
    assert.equal(accepted.length,2)
    assert.notEqual(accepted[0],accepted[1])
    assert.deepEqual(await positions(editor),accepted)

    await button(owner,'Leave').click()
    await button(owner,'Live board').click()
    await owner.getByText('Manage access across projects',{exact:true}).click()
    await button(owner,'Refresh my grants').click()
    await button(owner,'Revoke access').click()
    await live(editor).getByText(/Access ended/).waitFor()
    assert.equal(await ink(editor).count(),0)
    assert.equal(service.read('walkthrough#'+service.actors.owner)[0].live,undefined)
    assert.deepEqual(errors,[])
  } catch(e) {
    for(const page of browser.contexts().flatMap(c=>c.pages())) {
      const text=await page.locator('body').innerText().catch(()=>'')
      console.error(text.slice(-900))
    }
    if(errors.length)console.error(errors)
    throw e
  } finally {
    for(const peer of sockets.values())peer.terminate()
    await browser.close()
  }
})
