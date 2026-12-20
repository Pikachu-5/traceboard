import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {randomUUID} from 'node:crypto'
import {CognitoIdentityProviderClient} from '@aws-sdk/client-cognito-identity-provider'
import {hostedFixture} from './hostedFixture.js'
import {featureEvent,recordActivityAfter} from '../usageEvents.js'

test('only successful allowlisted hosted features for verified subject shapes are countable',t=>{
  const lines=[],sub=randomUUID(),judge='judge-'+sub
  t.mock.method(console,'log',line=>lines.push(JSON.parse(line)))
  const hit=(hosted,actor,event,status=200)=>{
    const res=Object.assign(new EventEmitter(),{statusCode:status})
    recordActivityAfter(res,hosted,actor,event)
    res.emit('finish');res.emit('finish')
  }
  for(const subject of [null,'local','x@example.com',sub+'\nnot-a-log',{},'judge-alice'])hit(true,subject,'question_answered')
  hit(false,sub,'workspace_opened');hit(true,sub,'debug');hit(true,sub,'snapshot_saved',503)
  hit(true,sub,'judge_redeemed');hit(true,judge,'account_signed_in')
  assert.equal(lines.length,0)
  const serverResponse={replyKind:'handoff',handoff:{code:'private-source'}}
  for(const [path,result,expected] of [
    ['/api/workspace',{},'workspace_opened'],['/api/archive',{},'repository_imported'],
    ['/api/github',{},'repository_imported'],['/api/folder',{},'repository_imported'],
    ['/api/ask',{},'question_answered'],['/api/ask',serverResponse,'handoff_generated'],
    ['/api/sketch',{},'sketch_explained'],['/api/patch',{},'patch_suggested'],
    ['/api/save',{},'snapshot_saved'],['/api/narrate',{},'narration_requested']
  ]) {
    assert.equal(featureEvent(path,result),expected)
    hit(true,judge,featureEvent(path,result))
    const row=lines.at(-1)
    assert.deepEqual(Object.keys(row).sort(),['actor','at','event','metric'])
    assert.equal(row.actor,judge);assert.equal(row.event,expected)
    assert.equal(row.metric,'traceboard_activity_v1')
    assert.equal(new Date(row.at).toISOString(),row.at)
  }
  assert.equal(lines.length,10)
  assert.equal(featureEvent('/api/login',{}),undefined)
  assert.equal(featureEvent('/api/history',{}),undefined)
})

test('hosted HTTP counts verified sign-in and completed imports, never login challenges, rejected calls, or raw inputs',async t=>{
  const {post,actors}=await hostedFixture(t,{bedrockConfigured:true})
  const raw=[]
  t.mock.method(console,'log',message=>raw.push(message))
  const input={name:'sensitive-repo',files:{'readings.js':'export const privateSource=1\n'}}
  const secret={user:'person@invalid.example',password:'fixture-password'}
  const cognito=t.mock.method(CognitoIdentityProviderClient.prototype,'send',async()=>({ChallengeName:'NEW_PASSWORD_REQUIRED',Session:'sample-challenge'}))
  await post('invalid','login',secret)
  cognito.mock.mockImplementation(async()=>({AuthenticationResult:{IdToken:'invalid'}}))
  await post('invalid','login',secret,401)
  await post('invalid','folder',input,401)
  assert.equal(raw.length,0)
  cognito.mock.mockImplementation(async()=>({AuthenticationResult:{IdToken:'owner'}}))
  await post('invalid','login',secret)
  const repo=await post('owner','folder',input)
  assert.equal((await post('owner','ask',{snapshotId:repo.snapshotId,question:'private-question',consent:false},403)).code,'CONSENT_REQUIRED')
  await post('invalid','folder',input,401)
  await post('owner','history',{})
  const rows=raw.map(line=>JSON.parse(line))
  assert.deepEqual(rows.map(({event})=>event),['account_signed_in','repository_imported'])
  assert(rows.every(row=>row.actor===actors.owner&&Object.keys(row).length===4))
  assert.doesNotMatch(raw.join(''),/sensitive-repo|readings|privateSource|private-question|person@|fixture-password|sample-challenge/)
})
