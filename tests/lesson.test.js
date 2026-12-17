import test from 'node:test'
import assert from 'node:assert/strict'
import {lessonCues,cloudSpeaker} from '../src/lesson.js'

test('Narration follows cited files and skips setup and repeated highlights',()=>{
  const actions=[{type:'switchView',view:'flow'},{type:'focus',id:'a'},
    {type:'openSource',id:'a'},{type:'highlight',ids:['a','b']}]
  assert.deepEqual(lessonCues(actions,[{id:'a',caption:'Entry.'},{id:'b',caption:'Double.'}]),
    ['','Entry.','','Double.'])
  assert.deepEqual(lessonCues(actions),['','','',''])
})

test('A combined cue retains every citation and qualifies hypotheses',()=>{
  assert.deepEqual(lessonCues([{type:'trace',ids:['a','b']}],
    [{id:'a',caption:'Call.'},{id:'b',label:'hypothesis',caption:'Return.'}]),
    ['Call. Possibly: Return.'])
})

test('Narration cancels stale audio and reuses only the same voice and cue',async t=>{
  const previous=globalThis.AudioContext
  t.after(()=>{if(previous)globalThis.AudioContext=previous;else delete globalThis.AudioContext})
  const played=[],sent=[]
  globalThis.AudioContext=class {
    state='running'
    async resume(){}
    async close(){}
    async decodeAudioData(data){return data}
    createBufferSource(){return {connect(){},start(){played.push(this)},stop(){this.onended()}}}
  }
  const board=cloudSpeaker({snapshotId:'first'},async(path,body)=>{
    assert.equal(path,'narrate')
    assert.equal(body.snapshotId,'first')
    sent.push(body.voice)
    return {audio:'AQID'}
  })
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  let finished=0
  const play=voice=>board.select(voice)('Follow this file.',()=>finished++,assert.fail)
  const cancel=play('Olivia')
  cancel()
  await tick()
  assert.equal(played.length,0)
  play('Olivia')
  await tick()
  assert.equal(finished,0)
  played[0].onended()
  assert.equal(finished,1)
  play('Olivia')
  await tick()
  play('Kiara')
  await tick()
  assert.deepEqual(sent,['Olivia','Olivia','Kiara'])
  board.close()
})
