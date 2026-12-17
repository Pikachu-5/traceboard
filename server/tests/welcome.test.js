import test from 'node:test'
import assert from 'node:assert/strict'
import {hostedFixture} from './hostedFixture.js'
import {claimLocalWelcome,welcomeKey} from '../../src/welcome.js'

test('anonymous first visit is once per available profile and storage failure is quiet',async()=>{
  const profile=()=>{
    const items=new Map()
    return {localStorage:{getItem:key=>items.get(key)??null,setItem:(key,value)=>items.set(key,value)},items}
  }
  const first=profile(),second=profile()
  assert.equal(await claimLocalWelcome({window:first}),true)
  assert.equal(await claimLocalWelcome({window:first}),false)
  assert.deepEqual([...first.items],[[welcomeKey,'1']])
  assert.equal(await claimLocalWelcome({window:second}),true)
  const blocked={get localStorage(){throw Error('storage disabled')}}
  assert.equal(await claimLocalWelcome({window:blocked}),false)
  assert.equal(await claimLocalWelcome({window:blocked}),false)
})

test('hosted claim uses authenticated identity, is atomic across requests and is separate from history',async t=>{
  process.env.TRACEBOARD_GUIDE='1'
  const f=await hostedFixture(t)
  const twins=await Promise.all(Array.from({length:6},()=>f.post('owner','welcome/claim')))
  assert.equal(twins.filter(r=>r.show).length,1)
  // A caller cannot choose whose account is claimed.
  assert.equal((await f.post('editor','welcome/claim',{user:f.actors.viewer})).show,true)
  assert.equal((await f.post('viewer','welcome/claim')).show,true)
  assert.equal((await f.post('editor','welcome/claim')).show,false)
  assert.equal(f.rows.size,3)
  assert.deepEqual(f.read('guide#'+f.actors.owner).map(row=>row.sk.S),['welcome'])
  assert(!JSON.stringify(twins).includes(f.actors.owner))
  assert.deepEqual((await f.post('owner','history')).items,[])
  f.invalid.add('secondOwner')
  assert.equal((await f.post('secondOwner','welcome/claim',{},401)).login,true)
  assert.equal(f.read('guide#'+f.actors.secondOwner).length,0)
  f.invalid.delete('secondOwner')
  assert.equal((await f.post('secondOwner','welcome/claim')).show,true)
})


test('unavailable preference storage suppresses only the automatic hosted prompt',async()=>{
  const {createWelcomeClaim}=await import('../welcome.js')
  let tries=0
  const claim=createWelcomeClaim({table:'fixture',expiresAt:'2099-01-01T00:00:00Z',
    send:async()=>{tries++;throw Error('mock datastore outage')}})
  assert.equal(await claim('account',undefined),false)
  assert.equal(await claim('local',undefined),false)
  assert.equal(await claim('account',AbortSignal.abort()),false)
  assert.equal(tries,1)
})
