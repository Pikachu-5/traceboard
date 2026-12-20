import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceRows,sourceWindow} from '../src/sourceWindow.js'

test('show actual source lines and preserve meaningful blank lines, without an EOF filler',()=>{
  assert.deepEqual(sourceRows(''),[])
  assert.deepEqual(sourceRows('a'),['a'])
  assert.deepEqual(sourceRows('a\n'),['a'])
  assert.deepEqual(sourceRows('\na\n\n'),['','a',''])
  assert.deepEqual(sourceRows('\n'),[''])
})
test('an excerpt centers on the one-based anchor and never pads at either file boundary',()=>{
  assert.deepEqual(sourceWindow(0,1),{line:0,start:0,end:0})
  assert.deepEqual(sourceWindow(3,1),{line:1,start:0,end:3})
  assert.deepEqual(sourceWindow(40,15),{line:15,start:11,end:19})
  assert.deepEqual(sourceWindow(40,1),{line:1,start:0,end:8})
  assert.deepEqual(sourceWindow(40,40),{line:40,start:32,end:40})
  assert.deepEqual(sourceWindow(2,3),{line:0,start:0,end:2})
  assert.deepEqual(sourceWindow(40,41),{line:0,start:32,end:40})
  assert.deepEqual(sourceWindow(40,-2),{line:0,start:0,end:8})
})
test('the same line stays visible in the bounded full-file reader',()=>{
  for(const total of [1,8,9,249,250,251,1200]){
    for(let line=1;line<=total;line++){
      for(const full of [true,false]){
        const view=sourceWindow(total,line,full)
        assert.equal(view.line,line)
        assert(view.start>=0&&view.start<line&&view.end>=line&&view.end<=total)
        assert.equal(view.end-view.start,Math.min(total,full?250:8))
      }
    }
  }
})
