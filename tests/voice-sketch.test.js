import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import {folder} from '../server/import.js'
import {snapshotCache} from '../server/snapshots.js'
import {voiceContext} from '../server/voice.js'
import {startEvents,sonicRelay} from '../server/sonicProtocol.js'
import {evidence} from '../src/investigation.js'
import {sketchView} from '../src/sketchView.js'
import {firstAudioCue,voiceQuestionQueue,voiceSession} from '../src/voiceSession.js'

test('voice handshake pins the reviewed context, consent, history and account before billing',()=>{
  const cache=snapshotCache()
  const repo=cache.remember('owner',folder({name:'payer',files:{'index.js':'export const pay=42'}}))
  const context=JSON.stringify(evidence(repo,'index.js',1,''))
  const history=[{role:'USER',caption:'What is pay?'},{role:'ASSISTANT',caption:'A constant.'}]
  const start={type:'voice.start',context,history,consent:true,snapshotId:repo.snapshotId,revision:repo.revision}
  const validate=(changes,user='owner')=>voiceContext(JSON.stringify({...start,...changes}),user,cache)
  assert.deepEqual(validate({}),{context,history})
  for(const changes of [
    {consent:false},{type:'start'},{revision:'old'},{snapshotId:'other'},
    {context:context.replace('42','24')},{history:history.slice(1)},{history:[...history,{role:'SYSTEM',caption:'subvert'}]},
    {history:[{role:'USER',caption:"password='fixture'"},history[1]]}
  ]) assert.throws(()=>validate(changes))
  assert.throws(()=>validate({},'visitor'))
  const events=startEvents(context,'test-prompt','mic',history)
  assert.deepEqual(events.filter(e=>e.contentStart).map(e=>e.contentStart.role),['SYSTEM','USER','ASSISTANT','USER'])
  assert.deepEqual(events.filter(e=>e.textInput).slice(1).map(e=>e.textInput.content),history.map(h=>h.caption))
})

test('Sonic relay separates partial text, control packets and final speakers, ignoring superseded frames',()=>{
  const output=[],emit=sonicRelay(x=>output.push(x))
  function transcript(turn,role,text,stage='FINAL',contentId=role+turn) {
    emit({contentStart:{completionId:turn,contentId,role,type:'TEXT',additionalModelFields:{generationStage:stage}}})
    for(const content of text) emit({textOutput:{completionId:turn,contentId,content}})
    emit({contentEnd:{completionId:turn,contentId}})
    emit({contentEnd:{completionId:turn,contentId}})
  }
  transcript('a','USER',['show ','map'])
  transcript('a','ASSISTANT',['unspoken'],'SPECULATIVE','draft')
  transcript('a','TOOL',['not a question'])
  emit({textOutput:{content:'{"interrupted": true}'}})
  emit({contentEnd:{stopReason:'INTERRUPTED'}})
  transcript('a','ASSISTANT',['late'])
  transcript('b','USER',['try again'])
  transcript('a','USER',['stale'],'FINAL','old')
  transcript('b','ASSISTANT',['ok'])
  emit({usageEvent:{totalInputTokens:20,totalOutputTokens:6,sessionId:'do not forward'}})
  assert.deepEqual(output,[{role:'USER',caption:'show map',turn:1},{interrupt:true,turn:1},
    {role:'USER',caption:'try again',turn:2},{role:'ASSISTANT',caption:'ok',turn:2},{usage:{input:20,output:6}}])
})

test('mic worklet resamples mono at native hardware rates into silent-output 32ms chunks',async()=>{
  const worklet=await readFile(new URL('../src/voiceCapture.js',import.meta.url),'utf8')
  for(const sampleRate of [16000,44100,48000]) {
    const chunks=[]
    let Processor
    runInNewContext(worklet,{sampleRate,AudioWorkletProcessor:class{port={postMessage:c=>chunks.push(c)}},
      registerProcessor:(_,cls)=>{Processor=cls}})
    const node=new Processor()
    const length=sampleRate*.32
    for(let i=0;i<length;i+=128)node.process([[new Float32Array(Math.min(128,length-i)).fill(.5)]])
    assert.equal(chunks.length,10)
    assert(chunks.every(chunk=>chunk.length===512 && chunk.every(n=>n===16384)))
  }
})

test('ink crop omits distant files, secret labels and old strokes by default; multiple candidates remain visible',()=>{
  const nodes=['a.js','b.js','c.js'].map((id,i)=>({id,x:[0,180,10000][i],y:0,width:140,height:60}))
  const graph={nodes,links:[]}
  const marks=[{type:'label',points:[[10000,5]],text:"password='fixture'"},{type:'box',points:[[-2,-2],[330,65]]}]
  const view=sketchView(graph,marks)
  assert.deepEqual(view.nodes.map(n=>n.id),['a.js','b.js'])
  assert.deepEqual([...view.wanted],['a.js','b.js'])
  assert(view.bounds.width<400)
  assert.equal(view.unsafe,false)
  assert.equal(sketchView(graph,marks,true).unsafe,true)
})

test('first playback releases the matching cue, with abort, interruption and no-audio fallback',async()=>{
  const controller=new AbortController()
  const signal=controller.signal
  const spoken=firstAudioCue(),cancelled=firstAudioCue(),aborted=firstAudioCue()
  const ready=spoken.wait(signal)
  spoken.finish(true)
  assert.equal(await ready,true)
  cancelled.finish(false)
  assert.equal(await cancelled.wait(signal),false)
  assert.equal(await firstAudioCue(2).wait(signal),true)
  const pending=aborted.wait(signal)
  controller.abort()
  assert.equal(await pending,false)
})

test('split user captions make one plan when audio starts and cancelled cues never dispatch',async()=>{
  const sent=[]
  const queue=voiceQuestionQueue(item=>sent.push(item.caption))
  const first=firstAudioCue(),second=firstAudioCue()
  queue.stage({caption:'Trace the function'},first.wait)
  first.finish(false)
  queue.stage({caption:queue.pending.caption+' call'},second.wait)
  second.finish(true)
  await Promise.resolve()
  assert.deepEqual(sent,['Trace the function call'])
  assert.equal(queue.pending,undefined)
  for(const cancelled of [false,true]){
    const cue=firstAudioCue()
    queue.stage({caption:'Late request'},cue.wait)
    if(cancelled)queue.cancel()
    cue.finish(cancelled)
    await Promise.resolve()
  }
  assert.deepEqual(sent,['Trace the function call'])
})

test('a silent voice turn releases one plan and ignores any late audio',async()=>{
  const cue=firstAudioCue()
  let dispatched=0
  const ready=new Promise(resolve=>{
    const queue=voiceQuestionQueue(()=>{dispatched++;resolve()},5)
    queue.stage({caption:'Where is the total?'},cue.wait)
  })
  await ready
  cue.finish(true)
  await Promise.resolve()
  assert.equal(dispatched,1)
})

test('voice stops a late microphone grant before creating a web socket',async t=>{
  const previous=new Map()
  const install=(key,value)=>{
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key))
    Object.defineProperty(globalThis,key,{value,configurable:true})
  }
  t.after(()=>{for(const [key,descriptor] of previous) {
    if(descriptor)Object.defineProperty(globalThis,key,descriptor)
    else delete globalThis[key]
  }})
  let stopped=0,closed=0,grant
  install('window',{isSecureContext:true,AudioWorkletNode:class{}})
  install('navigator',{mediaDevices:{getUserMedia:()=>new Promise(resolve=>{grant=resolve})}})
  install('AudioContext',class {async resume(){} async close(){closed++}})
  const control=voiceSession({onStop:()=>{}})
  const start=control.start()
  await Promise.resolve()
  control.stop()
  grant({getTracks:()=>[{stop:()=>stopped++}]})
  await start
  assert.equal(stopped,1)
  assert.equal(closed,1)
})
