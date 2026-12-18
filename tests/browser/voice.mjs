// node tests/browser/voice.mjs — production build, real loopback WebSocket and
// AudioWorklet, synthetic microphone and intercepted SDK. No AWS or real mic.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {build} from 'vite'
import {chromium} from 'playwright'
import {BedrockRuntimeClient,InvokeModelWithBidirectionalStreamCommand,ConverseCommand} from '@aws-sdk/client-bedrock-runtime'

process.env.AWS_EC2_METADATA_DISABLED='true'
// These suites exercise the returning workspace. First-run has its own suite.
process.env.TRACEBOARD_GUIDE='0'
process.env.TRACEBOARD_BEDROCK='1'
process.env.TRACEBOARD_HOSTED='0'
process.env.TRACEBOARD_VOICE_SESSIONS='3'
const {createTraceboardServer}=await import('../../server/index.js')
const {models}=await import('../../server/bedrock.js')
const dir=await mkdtemp(join(tmpdir(),'traceboard-voice-'))
const before=process.cwd()
const frame=event=>({chunk:{bytes:Buffer.from(JSON.stringify({event}))}})
let browser,server,page,nextTurn=1,starts=0,stops=0,modelPlans=0,sketchCalls=0
const errors=[],unexpected=[],contexts=[],investigations=[]
const btn=name=>page.getByRole('button',{name,exact:true})
const voiceName='Show me the cart.'
function* captions(i,role,text,generationStage='FINAL') {
  const contentId=role+'-'+i+'-'+generationStage
  yield frame({contentStart:{contentId,type:'TEXT',role,additionalModelFields:JSON.stringify({generationStage})}})
  yield frame({textOutput:{contentId,content:text}})
  yield frame({contentEnd:{contentId,stopReason:'PARTIAL_TURN'}})
}
const original=BedrockRuntimeClient.prototype.send
BedrockRuntimeClient.prototype.send=async command=>{
  if(command instanceof ConverseCommand) {
    let value
    if(command.input.modelId===models.sketch){
      sketchCalls++
      value={caption:'The mark needs a file.',index:-1}
    }else {
      assert.equal(command.input.modelId,models.text);modelPlans++
      const {context}=JSON.parse(command.input.messages[0].content[0].text)
      if(modelPlans===4)return {stopReason:'max_tokens',output:{message:{content:[{text:'{"steps":['}]}}}
      if(modelPlans===1)assert.equal(context.length,1)
      else assert.equal(context[0].id,'src/orders.js')
      value={steps:[{evidence:context[0].key,label:'static',caption:'Fixture: cart entry.'}]}
    }
    const fence=String.fromCharCode(96).repeat(3)
    return {stopReason:'end_turn',output:{message:{content:[{text:fence+'json\n'+JSON.stringify(value)+'\n'+fence}]}}}
  }
  assert(command instanceof InvokeModelWithBidirectionalStreamCommand)
  assert.equal(command.input.modelId,models.voice)
  starts++
  async function* events() {
    let count=0
    for await(const packet of command.input.body) {
      const event=JSON.parse(packet.chunk.bytes).event
      if(event.textInput)contexts.push(event.textInput.content)
      if(event.sessionEnd)stops++
      if(!event.audioInput)continue
      const pcm=Buffer.from(event.audioInput.content,'base64')
      assert.equal(pcm.length,1024)
      if(nextTurn<=count)continue
      count=nextTurn
      yield* captions(count,'USER',count===1?voiceName:'Where is the total?')
      yield* captions(count,'ASSISTANT','Must not appear.','SPECULATIVE')
      const contentId='audio-'+count
      yield frame({contentStart:{contentId,type:'AUDIO',role:'ASSISTANT'}})
      yield frame({audioOutput:{contentId,content:Buffer.alloc(96000).toString('base64')}})
      yield frame({contentEnd:{contentId,stopReason:'END_TURN'}})
      yield* captions(count,'ASSISTANT','Look at the source.')
      yield frame({usageEvent:{totalInputTokens:23,totalOutputTokens:12}})
    }
  }
  return {body:events()}
}

try {
  await build({logLevel:'error',build:{outDir:join(dir,'dist'),emptyOutDir:false}})
  await mkdir(join(dir,'src'))
  await writeFile(join(dir,'src','cart.js'),"import {total} from './orders.js'\nexport const cart=items=>total(items)\n")
  await writeFile(join(dir,'src','orders.js'),'export function total(items){return items.length}\n')
  process.chdir(dir)
  server=createTraceboardServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const channel=process.env.TRACEBOARD_BROWSER||(process.platform==='win32'?'msedge':undefined)
  browser=await chromium.launch({headless:true,channel})
  page=await browser.newPage({viewport:{width:1366,height:920}})
  page.setDefaultTimeout(8500)
  page.on('pageerror',error=>errors.push(error.message))
  page.on('dialog',dialog=>dialog.accept())
  page.on('request',request=>{
    if(request.url()===origin+'/api/investigate')investigations.push(request.postDataJSON())
  })
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin){unexpected.push(url.origin);return route.abort()}
    return route.continue()
  })
  await page.addInitScript(()=>{
    window.spoken=[]
    window.cancels=0
    Object.defineProperty(window,'speechSynthesis',{value:Object.assign(new EventTarget(),{
      getVoices:()=>[{localService:true,lang:'en-US'}],
      speak:u=>window.spoken.push(u.text),cancel:()=>window.cancels++
    })})
    window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}}
    window.voiceFixture={played:0,interrupted:0,tracks:[],deny:false}
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      if(window.voiceFixture.deny)throw new DOMException('Fixture denial','NotAllowedError')
      const audio=new AudioContext(), silent=audio.createConstantSource(), out=audio.createMediaStreamDestination()
      silent.offset.value=0;silent.connect(out);silent.start();await audio.resume()
      window.voiceFixture.tracks.push(...out.stream.getTracks())
      return out.stream
    }})
    for(const [method,key] of [['start','played'],['stop','interrupted']]) {
      const actual=AudioBufferSourceNode.prototype[method]
      AudioBufferSourceNode.prototype[method]=function(...args){window.voiceFixture[key]++;return actual.apply(this,args)}
    }
  })
  await page.goto(origin)
  await page.getByLabel('Workspace options',{exact:true}).click()
  await page.getByRole('button',{name:'Explore repo',exact:true}).click()
  await page.locator('svg.diagram .box[aria-label="src/cart.js"]').first().click()
  await btn('Review microphone access').click()
  await page.locator('.voice-panel[open]').waitFor()
  assert.equal(starts,0,'Opening the review must not start voice')
  assert.equal(await page.evaluate(()=>window.voiceFixture.tracks.length),0,'Opening the review must not request the microphone')
  await page.locator('.voice-panel label').filter({hasText:'Also send up to'}).locator('input').uncheck()
  await btn('Start voice').click()
  await page.getByText('Look at the source.',{exact:false}).first().waitFor()
  await page.getByText('Static investigation',{exact:true}).waitFor()
  assert.equal(await page.getByLabel('Investigation question').inputValue(),voiceName)
  assert.equal(await page.getByText('Must not appear.').count(),0)
  assert.equal(starts,1);assert.equal(modelPlans,0)
  assert(!contexts[0].includes('return items.length'))
  assert.equal(await page.evaluate(()=>window.voiceFixture.played),1)
  await btn('Interrupt').click()
  assert.equal(await page.evaluate(()=>window.voiceFixture.interrupted),1)
  await btn('Mute').click()
  assert(await page.evaluate(()=>!window.voiceFixture.tracks[0].enabled))
  await btn('Unmute').click()
  // Change focus without leaving voice or widening its approved excerpts.
  await page.locator('svg.diagram .box[aria-label="src/orders.js"]').first().press('b')
  assert.equal(await page.locator('.crumb strong').innerText(),'src/orders.js:1')
  nextTurn=2
  await page.waitForFunction(()=>window.voiceFixture.played===2)
  await page.locator('.trace-panel .quote').filter({hasText:'Where is the total?'}).waitFor()
  assert.equal(investigations.at(-1).id,'src/orders.js')
  await page.locator('.voice-panel button').filter({hasText:'Resume trace'}).click()
  await page.waitForFunction(()=>document.querySelector('[aria-label="Investigation question"]').value==='Show me the cart.')
  await page.locator('.trace-panel .quote').filter({hasText:voiceName}).waitFor()
  assert.equal(investigations.at(-1).id,'src/cart.js')
  assert.deepEqual(investigations.at(-1).targets,[])
  assert.equal(await page.locator('.crumb strong').innerText(),'src/cart.js:1')
  assert.equal(await page.locator('.trace-panel .selection').count(),0)
  await btn('Stop voice').click()
  await btn('Start voice').waitFor()
  assert(await page.evaluate(()=>window.voiceFixture.tracks[0].readyState==='ended'))
  assert.equal(modelPlans,0)
  await page.locator('.voice-panel label').filter({hasText:'Also send up to'}).locator('input').check()
  await page.locator('.voice-panel label').filter({hasText:'Resume with'}).locator('input').check()
  await btn('Start voice').click()
  await page.getByText('Fixture: cart entry.',{exact:false}).first().waitFor()
  assert.equal(starts,2);assert.equal(modelPlans,1)
  assert(contexts.includes('Where is the total?') && contexts.includes('Look at the source.'))
  await btn('Stop voice').click()
  await page.evaluate(()=>{window.voiceFixture.deny=true})
  await btn('Start voice').click()
  await page.getByText(/Microphone permission denied/).waitFor()
  assert.equal(starts,2)
  assert.equal(stops,2)
  await page.getByLabel('Investigation question').fill('How does the cart call total?')
  await btn('Trace in source').click()
  await page.locator('.trace-panel .quote').filter({hasText:'How does the cart call total?'}).waitFor()
  assert.equal(modelPlans,1)
  await btn('Close panel').click()
  await btn('Draw box').click()
  const cart=await page.locator('svg.diagram .box[aria-label="src/cart.js"]').first().boundingBox()
  await page.mouse.move(cart.x-3,cart.y-3);await page.mouse.down()
  await page.mouse.move(cart.x+cart.width+3,cart.y+cart.height+3,{steps:8});await page.mouse.up()
  await btn('Interpret ink').click()
  assert.equal(sketchCalls,0)
  await btn('Send to Bedrock').click()
  await page.getByText('The mark needs a file.').waitFor()
  assert.equal(sketchCalls,1);assert(await btn('Trace selection').isDisabled())
  await page.getByLabel('Sketch target').selectOption('src/orders.js')
  await page.getByLabel('Edit interpretation').fill('Explain the total function')
  await btn('Trace selection').click()
  await page.waitForFunction(()=>document.querySelector('[aria-label="Investigation question"]').value==='Explain the total function')
  assert.equal(modelPlans,1)
  await btn('Trace in source').waitFor()
  const entry=page.getByLabel('Investigation question')
  await entry.fill('What does this do?')
  await entry.press('Enter')
  await btn('Enable AI & ask').waitFor()
  assert.equal(modelPlans,1)
  await btn('Narrate').click()
  await btn('Enable AI & ask').click()
  await page.waitForFunction(()=>window.spoken.length===1)
  assert.equal(modelPlans,2)
  await btn('Stop walkthrough').click()
  await page.waitForFunction(()=>window.cancels===1)
  await entry.fill('Explain this function again.')
  await entry.press('Enter')
  await page.waitForFunction(()=>window.spoken.length===2)
  assert.equal(modelPlans,3)
  const before=investigations.length
  await entry.fill('Trace a longer walkthrough.')
  await entry.press('Enter')
  await page.getByText(/No paid retry was made/).waitFor()
  assert.equal(modelPlans,4)
  assert.equal(investigations.length,before+1)
  assert.equal(await page.evaluate(()=>window.spoken.length),2)
  await btn('Narrate').click()
  await btn('Revoke AI access').click()
  await entry.press('Enter')
  await btn('Enable AI & ask').waitFor()
  assert.equal(modelPlans,4)
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
  console.log('PASS: synthetic mic → real worklet/WS → stub Sonic → captions + playback + static map; interrupt/mute/resume/stop, consented model plan, denied mic, fenced sketch correction. No AWS.')
} catch(error) {
  if(page)console.error('Voice state:',await page.locator('.voice-panel').innerText().catch(()=>''),'Browser errors:',errors)
  throw error
} finally {
  await browser?.close()
  server?.close()
  BedrockRuntimeClient.prototype.send=original
  process.chdir(before)
  if(dirname(resolve(dir))===resolve(tmpdir()) && resolve(dir).startsWith(join(tmpdir(),'traceboard-voice-')))
    await rm(dir,{recursive:true,force:true})
}
