import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

test('the task and ECR image share the project region while Bedrock stays in the US',async()=>{
  const template=JSON.parse(await readFile('cdk.out/TraceboardDemo.template.json','utf8'))
  const region=process.env.TRACEBOARD_HOST_REGION||'ap-southeast-2'
  const resources=Object.values(template.Resources)
  const task=resources.find(r=>r.Type==='AWS::ECS::TaskDefinition')
  const env=task.Properties.ContainerDefinitions[0].Environment
  assert.equal(env.find(v=>v.Name==='TRACEBOARD_HOST_REGION').Value,region)
  const pattern=new RegExp('^'+template.Parameters.Image.AllowedPattern+'$')
  const accepts=r=>pattern.test('000000000000.dkr.ecr.'+r+'.amazonaws.com/traceboard-demo@sha256:'+'a'.repeat(64))
  assert(accepts(region))
  assert(!accepts(region==='us-east-1'?'ap-southeast-2':'us-east-1'))
  const policies=JSON.stringify(resources.filter(r=>r.Type==='AWS::IAM::Policy'))
  assert(policies.includes('arn:aws:ecr:'+region+':'))
  assert(policies.includes('arn:aws:bedrock:us-east-1:'))
  assert(!policies.includes('arn:aws:bedrock:ap-southeast-2:'))
  assert.equal(template.Parameters.EnableBedrock.Default,'0')
})
