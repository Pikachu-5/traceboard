import test from 'node:test'
import assert from 'node:assert/strict'
import {lessonCues} from '../src/lesson.js'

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
