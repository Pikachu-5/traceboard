import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {releaseTime,verifyTemplate} from '../infra/preflight.mjs'

const region=process.env.TRACEBOARD_HOST_REGION||'ap-southeast-2'
const template=JSON.parse(await readFile(join(process.env.CDK_OUTDIR||'cdk.out','TraceboardDemo.template.json'),'utf8'))
const example={
  TRACEBOARD_HOST_REGION:region,TRACEBOARD_ACCOUNT:'000000000000',
  TRACEBOARD_IMAGE:'000000000000.dkr.ecr.'+region+'.amazonaws.com/traceboard-demo@sha256:'+'1'.repeat(64),
  TRACEBOARD_CF_PREFIX:'pl-12345678',TRACEBOARD_OWNER:'fixture@example.invalid'
}
test('offline release verifies private ingress, auth, scoped model roles, storage, alerts and cycle-free expiry',()=>{
  assert.equal(verifyTemplate(template,region).region,region)
  for(const mutate of [
    t=>{t.Parameters.EnableBedrock.Default='1'},
    t=>{t.Resources.ReviewedModelAccess.Properties.PolicyDocument.Statement[1].Resource='*'},
    t=>{t.Resources.Expiry.Properties.Target.Input='unrelated'},
    t=>{t.Resources.JudgePortalDistribution.Properties.DistributionConfig.DefaultCacheBehavior.AllowedMethods.push('POST')},
    t=>{t.Resources.JudgePortalDistribution.Properties.DistributionConfig.Origins[0].DomainName='different.example'},
    t=>{const [name,entry]=Object.entries(t.Resources).find(([,v])=>v.Type==='AWS::CloudFront::VpcOrigin')
      entry.DependsOn.push(name)},
    t=>{Object.values(t.Resources).find(v=>v.Type==='AWS::Cognito::UserPoolClient').Properties.CallbackURLs=['https://example.com']}
  ]){
    const copy=structuredClone(template)
    mutate(copy)
    assert.throws(()=>verifyTemplate(copy,region))
  }
})

test('release preflight pins account, digest and profile; updates do not refresh the 72-hour clock',()=>{
  const start=Date.parse('2026-12-17T23:59:59.512Z')
  const expires=releaseTime(example,'--new',start)
  assert.equal(expires,'2026-12-20T23:59:59')
  const update={...example,TRACEBOARD_DELETE_AT:expires}
  assert.equal(releaseTime(update,'--update',start+3_600_000),expires)
  assert.throws(()=>releaseTime(update,'--new',start))
  assert.throws(()=>releaseTime(example,'--update',start))
  assert.throws(()=>releaseTime(update,'--update',start+72*3_600_000))
  assert.throws(()=>releaseTime({...update,TRACEBOARD_DELETE_AT:'2026-12-21T01:00:00'},'--update',start))
  assert.throws(()=>releaseTime({...example,TRACEBOARD_ACCOUNT:'111111111111'},'--new',start))
  assert.throws(()=>releaseTime({...example,TRACEBOARD_IMAGE:example.TRACEBOARD_IMAGE.split('@')[0]+':latest'},'--new',start))
  assert.throws(()=>releaseTime({...example,TRACEBOARD_CF_PREFIX:'0.0.0.0/0'},'--new',start))
})

test('hosted requests are bound to one exact distribution and fail closed at expiry',async t=>{
  Object.assign(process.env,{TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:'0',AWS_EC2_METADATA_DISABLED:'true',
    POOL:'ap-southeast-2_Fixture',CLIENT:'test',TABLE:'test',BUCKET:'test',WORKFLOW:'test',QUEUE:'test',
    TRACEBOARD_HOST_REGION:'ap-southeast-2',TRACEBOARD_PUBLIC_HOST:'d123.cloudfront.net',
    EXPIRES:new Date(Date.now()+30_000).toISOString()})
  const {trusted}=await import('../server/cloud.js')
  const valid={host:'d123.cloudfront.net',origin:'https://d123.cloudfront.net'}
  assert(trusted({headers:valid},4140))
  assert(!trusted({headers:{host:'unrelated.cloudfront.net',origin:'https://unrelated.cloudfront.net'}},4140))
  assert(!trusted({headers:{...valid,origin:'http://d123.cloudfront.net'}},4140))
  t.mock.method(Date,'now',()=>Date.parse(process.env.EXPIRES))
  assert(!trusted({headers:valid},4140))
})
