import assert from 'node:assert/strict'
import test from 'node:test'
import {judgeLimitMessage,untilNextISTDay} from '../src/judgeLimits.js'

test('the daily judge allowance rolls over at midnight India time, not UTC or device time',()=>{
  assert.equal(untilNextISTDay(Date.parse('2026-12-20T18:29:59.750Z')),250)
  assert.equal(untilNextISTDay(Date.parse('2026-12-20T18:30:00.000Z')),86_400_000)
  assert.match(judgeLimitMessage('JUDGE_BUDGET'),/midnight IST/)
  assert.doesNotMatch(judgeLimitMessage('JUDGE_SESSION_LIMIT'),/midnight/)
  assert.equal(judgeLimitMessage('JUDGE_SEATS'),'')
})
