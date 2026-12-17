import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {BedrockRuntimeClient,ConverseCommand,InvokeModelWithBidirectionalStreamCommand} from '@aws-sdk/client-bedrock-runtime'
import {WebSocket} from 'ws'
import {folder} from '../import.js'
import {evidence} from '../../src/investigation.js'

// All SDK sends are intercepted in this isolated test process, before enabling
// configuration. There is no account discovery, network provider or metered call.
process.env.AWS_EC2_METADATA_DISABLED='true'
process.env.TRACEBOARD_HOSTED='0'
process.env.TRACEBOARD_BEDROCK='1'
const {ask,patch,sketch,models,buildProposal}=await import('../bedrock.js')
const {connectVoice}=await import('../voice.js')
const source='export function add(x:number){\n  return x+1\n}\n'
const repo=folder({name:'sample',files:{'math.ts':source,'other.ts':'// never include this file'}})
const id='math.ts'
const prompt={consent:true,question:'Increment by two',id,hash:repo.nodes.find(n => n.id === id).hash}
const proposal={summary:'Adjust increment',tests:['Check the new increment'],rollback:'Restore the previous line',edits:[{find:'return x+1',replace:'return x+2'}]}
const pack={...evidence(repo,id,1,'')[0],key:'E3'}
const reviewed={consent:true,question:'What does this function do?',context:JSON.stringify([pack])}
const answer={steps:[{evidence:'E3',label:'static',caption:'The function increments x.'}]}
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xF1kAAAAASUVORK5CYII='
function result(value) {
  return {stopReason:'end_turn',output:{message:{content:[{text:JSON.stringify(value)}]}}}
}
function mock(t,respond) {
  return t.mock.method(BedrockRuntimeClient.prototype,'send',respond)
}

test('only a consented, reviewed, anchored excerpt is forwarded; reject unsupported citations',async t => {
  const sdk=mock(t,async (command,{abortSignal}) => {
    assert(command instanceof ConverseCommand)
    assert.equal(command.input.modelId,models.text)
    assert(abortSignal instanceof AbortSignal)
    const body=JSON.parse(command.input.messages[0].content[0].text)
    assert.deepEqual(body.context,[pack])
    assert(!JSON.stringify(body).includes('other.ts'))
    return result(answer)
  })
  await assert.rejects(ask({...reviewed,consent:false},repo),e => e.code === 'CONSENT_REQUIRED')
  await assert.rejects(ask({...reviewed,context:JSON.stringify([{...pack,text:'altered'}])},repo),e => e.code === 'STALE_REVISION')
  await assert.rejects(ask({...reviewed,question:"password='not-a-secret'"},repo),e => e.code === 'SENSITIVE_INPUT')
  assert.equal(sdk.mock.callCount(),0)
  assert.deepEqual(JSON.parse((await ask(reviewed,repo)).answer),answer)
  sdk.mock.mockImplementation(async () => result({steps:[{...answer.steps[0],evidence:'E1'}]}))
  await assert.rejects(ask(reviewed,repo),e => e.code === 'INVALID_MODEL_OUTPUT')
  sdk.mock.mockImplementation(async () => { throw Object.assign(Error('private provider detail'),{name:'AccessDeniedException'}) })
  await assert.rejects(ask(reviewed,repo),e => e.code === 'MODEL_ACCESS' && !e.message.includes('private provider detail'))
  sdk.mock.mockImplementation(async () => { throw Object.assign(Error('throttle'),{name:'ThrottlingException'}) })
  await assert.rejects(ask(reviewed,repo),e => e.status === 429 && e.retryable)
})

test('model proposal is exact-source, diff-roundtripped, immutable and unverified',async t => {
  const sdk=mock(t,async cmd => {
    assert.equal(cmd.input.modelId,models.patch)
    assert.deepEqual(JSON.parse(cmd.input.messages[0].content[0].text),{id,question:prompt.question,source})
    return result(proposal)
  })
  await assert.rejects(patch({...prompt,consent:false},repo),e => e.code === 'CONSENT_REQUIRED')
  await assert.rejects(patch({...prompt,hash:'stale'},repo),e => e.code === 'STALE_SOURCE')
  assert.equal(sdk.mock.callCount(),0)
  const output=await patch(prompt,repo)
  assert.equal(output.verified,false)
  assert.equal(output.hash,prompt.hash)
  assert.equal(output.after,source.replace('x+1','x+2'))
  assert.match(output.diff,/^\+  return x\+2/m)
  assert.equal(repo.files[id],source)
  for (const edits of [
    [{find:'x',replace:'x+2'}],
    [{find:'missing',replace:'replacement'}],
    [{find:'return x+1',replace:'return +'}],
    [{find:'return x+1',replace:'return 5'},{find:'x+1',replace:'3'}]
  ]) assert.throws(() => buildProposal(id,source,{...proposal,edits},repo.revision),e => e.code === 'INVALID_MODEL_OUTPUT')
})

test('sketch output selects only a visible box; no fallback to invented selections',async t => {
  const sdk=mock(t,async command => {
    assert.equal(command.input.modelId,models.sketch)
    assert.equal(command.input.messages[0].content[0].image.format,'png')
    return result({caption:'Ink surrounds the first box',index:0})
  })
  await assert.rejects(sketch({image,count:2}),e => e.code === 'CONSENT_REQUIRED')
  await assert.rejects(sketch({image:'not png',count:2,consent:true}))
  assert.equal(sdk.mock.callCount(),0)
  assert.equal((await sketch({image,count:2,consent:true})).index,0)
  sdk.mock.mockImplementation(async () => result({caption:'No such box',index:2}))
  await assert.rejects(sketch({image,count:2,consent:true}),e => e.code === 'INVALID_MODEL_OUTPUT')
})

test('voice bridge delivers final captions, PCM and interruption, then closes the provider stream',{timeout:6000},async t => {
  const events=[]
  const frame=event => ({chunk:{bytes:Buffer.from(JSON.stringify({event}))}})
  const sdk=mock(t,async command => {
    assert(command instanceof InvokeModelWithBidirectionalStreamCommand)
    assert.equal(command.input.modelId,models.voice)
    async function* response() {
      for await (const input of command.input.body) {
        const event=JSON.parse(input.chunk.bytes).event
        events.push(event)
        if (event.audioInput) {
          yield frame({contentStart:{contentId:'draft',type:'TEXT',role:'ASSISTANT',additionalModelFields:'{"generationStage":"SPECULATIVE"}'}})
          yield frame({textOutput:{contentId:'draft',content:'not final'}})
          yield frame({contentEnd:{contentId:'draft'}})
          yield frame({contentStart:{contentId:'asr',type:'TEXT',role:'USER',additionalModelFields:'{"generationStage":"FINAL"}'}})
          yield frame({textOutput:{contentId:'asr',content:'Show me the '}})
          yield frame({textOutput:{contentId:'asr',content:'declaration'}})
          yield frame({contentEnd:{contentId:'asr',stopReason:'PARTIAL_TURN'}})
          yield frame({contentStart:{contentId:'pcm',type:'AUDIO',role:'ASSISTANT'}})
          yield frame({audioOutput:{contentId:'pcm',content:Buffer.from([1,2]).toString('base64')}})
          yield frame({contentEnd:{contentId:'pcm',stopReason:'INTERRUPTED'}})
        }
      }
    }
    return {body:response()}
  })
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port
  const {snapshotCache}=await import('../snapshots.js')
  const cache=snapshotCache(),snapshot=cache.remember('local',repo)
  connectVoice(server,port,cache)
  const socket=new WebSocket('ws://127.0.0.1:'+port+'/voice',{origin:'http://127.0.0.1:'+port})
  t.after(() => { socket.terminate(); server.close() })
  const incoming=[]
  socket.on('message',(data,binary) => incoming.push(binary ? [...data] : JSON.parse(data.toString())))
  await once(socket,'open')
  socket.send(JSON.stringify({type:'voice.start',snapshotId:snapshot.snapshotId,revision:snapshot.revision,context:reviewed.context,consent:true}))
  socket.send(Buffer.from([3,4]))
  socket.send('STOP')
  const [code]=await once(socket,'close')
  assert.equal(code,1000)
  assert.equal(sdk.mock.callCount(),1)
  assert.deepEqual(incoming,[{caption:'Show me the declaration',role:'USER',turn:1},[1,2],{interrupt:true,turn:1}])
  assert.deepEqual(events.slice(-3).map(e => Object.keys(e)[0]),['contentEnd','promptEnd','sessionEnd'])
  assert.equal(events.at(-2).promptEnd.promptName,events[1].promptStart.promptName)
})
