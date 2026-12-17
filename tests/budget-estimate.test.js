import test from 'node:test'
import assert from 'node:assert/strict'
import {estimate,examplePlan} from './budget-estimate.mjs'

test('Q08 planning: all gross line items are counted and an over-limit fixture says to stop',()=>{
  const low=estimate(examplePlan)
  assert.equal(low.grossUsd,11.1536)
  assert.match(low.decision,/Within modeled/)
  const withMore=usdPerUnit=>({...examplePlan,lines:[...examplePlan.lines,
    {name:'extra fixture spend',quantity:1,unit:'allowance',usdPerUnit}]})
  assert.match(estimate(withMore(4)).decision,/PAUSE/)
  assert.match(estimate(withMore(15)).decision,/STOP/)
  assert.throws(()=>estimate(withMore(-1)),/Invalid/)
  assert.throws(()=>estimate(withMore(NaN)),/Invalid/)
})
