import test from 'node:test'
import assert from 'node:assert/strict'
import {createNarrator} from '../narration.js'

const signal=new AbortController().signal
const sample=(text)=>({steps:[{id:'lib.js',label:'static',caption:text}],plan:{actions:[{type:'focus',id:'lib.js'}]}})
const body={snapshotId:'snapshot',voice:'Olivia',text:'The result is fourteen.',consent:true}

test('Polly accepts only approved captions from the same identity and snapshot',async()=>{
  const calls=[]
  const speech=createNarrator({send:async cmd=>{
    calls.push(cmd.input)
    return {AudioStream:{transformToByteArray:async()=>new Uint8Array([1,2,3])}}
  }})
  speech.remember('me',body.snapshotId,sample(body.text))
  for(const change of [{voice:'other'},{text:'other'},{snapshotId:'other'},{consent:false}]){
    await assert.rejects(speech.speak('me',{...body,...change},signal))
  }
  await assert.rejects(speech.speak('visitor',body,signal))
  assert.equal((await speech.speak('me',body,signal)).audio,'AQID')
  assert.deepEqual(calls,[{Engine:'generative',TextType:'text',VoiceId:'Olivia',Text:body.text,OutputFormat:'mp3'}])
})

test('Parallel and failed requests count against the same 20k allowance',async()=>{
  let count=0
  const speech=createNarrator({send:async()=>{count++;throw Error('private')}})
  const text='a'.repeat(1000)
  speech.remember('me',body.snapshotId,sample(text))
  const results=await Promise.allSettled(Array.from({length:21},()=>speech.speak('me',{...body,text},signal)))
  assert.equal(count,20)
  assert.equal(results.at(-1).reason.code,'SPEECH_LIMIT')
  assert.ok(results.every(r=>!r.reason.message.includes('private')))
})
