// node tests/browser/client-regressions.mjs
// Production client with generated inputs. Every HTTP request stays intercepted.
import assert from 'node:assert/strict'
import {build} from 'vite'
import {chromium} from 'playwright'
import {folder} from '../../server/import.js'
import {investigate} from '../../server/investigate.js'
import {identity} from '../../src/evidence.js'

const origin='http://127.0.0.1:4162'
const api='src/api.js',store='src/store.js',cache='src/cache.js',isolated='other/isolated.js'
const files={
  [api]:"import {query} from './store.js'\nimport {clear} from './cache.js'\nexport const load=()=>query()\n",
  [store]:'export function query(){return 1}\n',
  [cache]:'export function clear(){}\n',
  [isolated]:'export const unrelated=7\n'
}
const source=(name,data)=>({...folder({name,files:data}),snapshotId:name,capabilities:{sketch:true}})
const repo=source('review',files),next=source('replacement',{'other.js':'export const answer=3\n'})
const {output}=await build({configFile:false,logLevel:'error',build:{write:false,emptyOutDir:false}})
const assets=new Map(output.map(a=>['/'+a.fileName,a.code??a.source]))
const browser=await chromium.launch({headless:true,
  channel:process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)})
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
page.setDefaultTimeout(6000)
const errors=[],queries=[],confirmations=[],privateSaves=[]
let refresh,trace,saveHistory,mockHosted=false,logoutRequests=0
const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
const graph=page.locator('svg.diagram')
const box=id=>graph.locator('.box[aria-label="'+id+'"]')
const boot=async()=>{await page.goto(origin);await page.getByRole('button',{name:'Explore repo',exact:true}).click();await box(api).waitFor()}
const waitFrame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))

page.on('dialog',async d=>{
  if(d.type()==='confirm'){
    confirmations.push(d.message())
    if(/^(Store a private copy|Replace the matching fields)/.test(d.message()))await d.accept()
    else await d.dismiss()
  }
  else await d.accept()
})
page.on('pageerror',error=>errors.push(error.message))
await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.origin!==origin){errors.push('Unexpected external URL');return route.abort()}
  const path=url.pathname
  if(path==='/api/workspace'){
    if(!refresh)return route.fulfill({json:mockHosted?{...repo,hosted:true,hostingRegion:'ap-southeast-2'}:repo})
    refresh.started.resolve()
    await refresh.ready.promise
    return route.fulfill({json:next})
  }
  if(path==='/api/investigate'){
    const body=req.postDataJSON()
    queries.push(body)
    if(trace){trace.started.resolve();await trace.ready.promise}
    return route.fulfill({json:investigate(repo,body)})
  }
  if(mockHosted && path==='/api/save'){
    const {notebook}=req.postDataJSON()
    const id='fake-private-save-'+(privateSaves.length+1)
    privateSaves.push({id,notebook})
    return route.fulfill({json:{id}})
  }
  if(mockHosted && path==='/api/history'){
    const current=saveHistory
    current?.started.resolve()
    await current?.ready.promise
    return route.fulfill({json:{items:privateSaves.map(({id})=>({
      id,revision:repo.revision,commit:repo.commit,hasNotebook:true
    }))}})
  }
  if(mockHosted && path==='/api/login'){
    assert.deepEqual(req.postDataJSON(),{logout:true})
    logoutRequests++
    return route.fulfill({json:{loggedOut:true}})
  }
  if(path==='/favicon.ico')return route.fulfill({status:204})
  const data=assets.get(path==='/'?'/index.html':path)
  if(data==null){errors.push('Unexpected request '+path);return route.abort()}
  return route.fulfill({body:data,contentType:path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css'})
})
const gate=()=>({started:Promise.withResolvers(),ready:Promise.withResolvers()})
const failures=[]
async function check(name,exercise,{hosted=false}={}) {
  mockHosted=hosted
  try {
    await boot()
    await exercise()
    console.log('PASS:',name)
  }catch(error){
    failures.push(name+': '+error.message)
  }finally{
    refresh?.ready.resolve();trace?.ready.resolve();saveHistory?.ready.resolve()
    refresh=trace=saveHistory=null
  }
}

try{
  await check('An edit during a delayed refresh is not silently discarded',async()=>{
    await box(api).click()
    refresh=gate()
    await button('Workspace tools').click()
    await button('Re-index source').click()
    await refresh.started.promise
    await button('What if?').click()
    const goal=page.getByRole('textbox',{name:'Goal',exact:true})
    await goal.fill('Do not lose this proposal')
    refresh.ready.resolve()
    await page.locator('.loading').waitFor({state:'detached'})
    assert.match(confirmations.at(-1)||'',/Replace this board/)
    assert.equal(await goal.inputValue(),'Do not lose this proposal')
    assert.equal(await box(api).count(),1)
  })

  await check('Comparison copy changes preserve the map and dependency choices still retarget it',async()=>{
    await box(api).click()
    await button('What if?').click()
    await page.getByLabel('Proposed change').selectOption('insert')
    await page.getByRole('combobox',{name:/^Canvas view:/}).click()
    await page.getByRole('option',{name:'Compare',exact:true}).click()
    const compare=page.getByRole('group',{name:'Proposed architecture comparison'})
    await compare.waitFor()
    const original=await graph.elementHandle()
    await page.getByLabel('New component or route').pressSequentially('Memory cache')
    await page.getByLabel('What must remain true?').fill('Never drop a request')
    await compare.getByText(/Memory cache/).waitFor()
    assert(await original.evaluate(svg=>svg.isConnected),'Copy edits tore down the diagram')
    const dependency=page.getByLabel('Current dependency')
    const target=await dependency.inputValue()===cache?store:cache
    await dependency.selectOption(target)
    await compare.getByText(/Memory cache/).filter({hasText:target.split('/').at(-1)}).waitFor()
  })

  await check('Undo and redo keep zoom; undoing the last mark closes its review',async()=>{
    await box(api).press('b')
    await graph.press('=')
    const camera=await graph.getAttribute('viewBox')
    await button('Interpret ink').click()
    const sketch=page.getByRole('region',{name:'Review your sketch'})
    await sketch.waitFor()
    await button('Undo').click()
    assert.deepEqual([await graph.getAttribute('viewBox'),await sketch.count()],[camera,0])
    await button('Workspace tools').click()
    await button('Redo').click()
    assert.equal(await graph.getAttribute('viewBox'),camera)
    assert.equal(await sketch.count(),0,'Old approval screen reopened on redo')
    await button('Interpret ink').waitFor()
  })

  await check('Clearing a traced selection cancels its stale answer and allows a fresh trace',async()=>{
    await box(api).press('a')
    await box(store).press('a')
    await page.getByLabel('Ask about this map').fill('Follow this selection')
    trace=gate()
    await button('Investigate map').click()
    await trace.started.promise
    assert.deepEqual(queries.at(-1).targets,[store])
    await button('Clear selection').click()
    trace.ready.resolve()
    await button('Trace in source').waitFor()
    await waitFrame()
    assert.equal(await page.locator('.trace-panel .quote').count(),0,'Old selection was still published')
    trace=null
    await button('Trace in source').click()
    await page.locator('.trace-panel .quote').waitFor()
    assert.deepEqual(queries.at(-1).targets,[])
  })

  await check('A handoff with no cited investigation steps stays out of the editor',async()=>{
    await button('Handoff',page.locator('header.top')).click()
    const pane=page.getByRole('region',{name:'Handoff notebook'})
    await button('Share',pane).click()
    const invalid={type:'handoff',version:2,...identity(repo),steps:[],
      context:{investigation:{question:'Where?',steps:[]}}}
    await pane.getByLabel('Import handoff or trace').setInputFiles({
      name:'uncited.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalid))
    })
    await pane.locator('.nt-feedback').waitFor()
    assert.match(await pane.locator('.nt-feedback').innerText(),/Invalid investigation/)
    assert.equal(await button('Restore board',pane).count(),0)
  })

  await check('Removing a run cannot leave an invisible event-kind filter on the remaining timeline',async()=>{
    await button('Handoff',page.locator('header.top')).click()
    const pane=page.getByRole('region',{name:'Handoff notebook'})
    await button('Traces',pane).click()
    const add=async(runId,kind)=>{
      const run={type:'trace',version:1,...identity(repo),origin:'synthetic',runId,
        scenario:'answer',patchHash:runId,harnessHash:'test',imageDigest:'test',fixtureDigest:'test',
        adapter:'external',limits:'test',seed:'7',events:[{eventId:runId,worker:'main',kind,request:'A',
          symbol:'load',sequence:1,summary:'Response '+runId,id:api,line:1}]}
      await pane.getByLabel('Import handoff or trace').setInputFiles({
        name:'run.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(run))
      })
      await pane.locator('summary').filter({hasText:runId}).waitFor()
    }
    await add('original-run','read')
    await add('revised-run','write')
    await pane.getByLabel('Event kind').selectOption('write')
    await pane.getByText('Response revised-run').waitFor()
    await pane.locator('summary').filter({hasText:'revised-run'}).click()
    await button('Remove run B',pane).click()
    await waitFrame()
    assert.equal(await pane.getByLabel('Event kind').inputValue(),'')
    assert.equal(await pane.getByText('Response original-run').count(),1,'All events was selected but no data shown')
  })

  await check('Restoring a checkpoint keeps its zoom and layer with a source cursor from another layer',async()=>{
    await box(api).click()
    await graph.press('=')
    const savedCamera=await graph.getAttribute('viewBox')
    const pane=page.getByRole('region',{name:'Handoff notebook'})
    const handoff=()=>button('Handoff',page.locator('header.top')).click()
    const leave=async()=>{
      await box(isolated).click()
      await button('Workspace tools').click()
      await button('Nearby files').click()
      await graph.locator('desc').filter({hasText:'Files near '+isolated+'.'}).waitFor({state:'attached'})
      assert.equal(await box(api).count(),0,'The active layer must exclude the checkpoint cursor')
    }
    await handoff()
    await button('Capture board',pane).click()
    await pane.getByText('Board checkpoint captured.').waitFor()
    await leave()
    await handoff()
    await button('Restore board',pane).click()
    await pane.getByText('Restored the captured board fields.').waitFor()
    await box(api).waitFor()
    await graph.locator('desc').filter({hasText:'Repository overview.'}).waitFor({state:'attached'})
    assert.equal(await graph.getAttribute('viewBox'),savedCamera)

    await leave()
    await button('Explorer',page.locator('header.top')).click()
    await page.getByRole('navigation',{name:'Files'}).getByTitle(api).click()
    await graph.locator('desc').filter({hasText:'Files near '+api+'.'}).waitFor({state:'attached'})
    assert.equal(await box(api).count(),1,'Ordinary file navigation must still expand the visible layer')
  })

  await check('A delayed private save receipt cannot clear newer notes or their sign-out warning',async()=>{
    await box(api).click()
    await button('Handoff',page.locator('header.top')).click()
    const pane=page.getByRole('region',{name:'Handoff notebook'})
    const note=page.getByLabel('Chapter note')
    const add=async text=>{
      await note.fill(text)
      await button('Add chapter',pane).click()
      await pane.getByText(text,{exact:true}).waitFor()
    }
    const dialog=page.getByRole('dialog')
    const openDialog=()=>button('Open repo',page.locator('header.top')).click()
    await add('Earlier reviewed chapter')
    await button('Share',pane).click()
    await button('Save privately',pane).click()
    saveHistory=gate()
    await button('Check private save',pane).click()
    await saveHistory.started.promise
    assert.deepEqual(privateSaves[0].notebook.steps.map(s=>s.caption),['Earlier reviewed chapter'])
    await button('Tour',pane).click()
    await add('New unsaved chapter')
    saveHistory.ready.resolve()
    await pane.getByText(/Saved privately/).waitFor()
    await openDialog()
    const notices=confirmations.length
    await button('Sign out',dialog).click()
    assert.match(confirmations[notices]||'',/discard unsaved changes/i)
    assert.equal(logoutRequests,0)
    await button('Close',dialog).click()

    // A receipt for the current draft still clears the warning.
    saveHistory=null
    await button('Share',pane).click()
    await button('Save privately',pane).click()
    await button('Check private save',pane).click()
    await pane.getByText(/Saved privately/).waitFor()
    assert.deepEqual(privateSaves[1].notebook.steps.map(s=>s.caption),['Earlier reviewed chapter','New unsaved chapter'])
    await openDialog()
    const logout=page.waitForResponse(res=>res.url()===origin+'/api/login')
    await button('Sign out',dialog).click()
    await logout
    assert.equal(logoutRequests,1)
  },{hosted:true})

  assert.deepEqual(errors,[])
  assert.deepEqual(failures,[])
}finally{await browser.close()}
