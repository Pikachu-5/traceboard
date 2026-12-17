import {spawnSync} from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import worker from '../server/runner/index.cjs'

const t=JSON.parse(await readFile(join(process.env.CDK_OUTDIR||'cdk.out','TraceboardDemo.template.json'),'utf8'))
const r=t.Resources
const ref=Ref=>({Ref})
const eq=(key,value)=>({'Fn::Equals':[ref(key),value]})
const version=t.Outputs.FixtureVersionArn.Value.Ref

test('fixture infrastructure and access are independently conditional, pinned and disabled by default',()=>{
  assert.equal(t.Parameters.FixtureMode.Default,'off')
  assert.equal(t.Parameters.QualifiedFixtureDigest.Default,'')
  assert.equal(t.Parameters.FixtureApproverSub.Default,'')
  assert.equal(t.Parameters.FixtureApproverSub.NoEcho,true)
  assert.deepEqual(t.Conditions.CreateRestrictedFixture,{'Fn::Not':[eq('FixtureMode','off')]})
  assert.deepEqual(t.Conditions.AllowRestrictedFixture,{'Fn::And':[
    eq('FixtureMode','approved'),eq('QualifiedFixtureDigest',worker.harnessHash),
    {'Fn::Not':[eq('FixtureApproverSub','')]}
  ]})
  assert.equal(t.Outputs.FixtureHarnessDigest.Value,worker.harnessHash)
  for (const name of ['FixtureNetwork','FixtureSubnet','FixtureNoTraffic','FixtureSupervisorRole','RestrictedFixture',version])
    assert.equal(r[name].Condition,'CreateRestrictedFixture')
  assert.equal(r[version].Type,'AWS::Lambda::Version')
  assert.deepEqual(r[version].Properties.FunctionName,ref('RestrictedFixture'))
  const web=Object.values(r).find(x=>x.Type==='AWS::ECS::TaskDefinition').Properties.ContainerDefinitions[0]
  const env=Object.fromEntries(web.Environment.map(x=>[x.Name,x.Value]))
  assert.equal(env.TRACEBOARD_RUNNER,'0')
  for(const [key,value] of Object.entries({RUNNER:'1',FUNCTION:ref(version),
      DIGEST:ref('QualifiedFixtureDigest'),APPROVER:ref('FixtureApproverSub')}))
    assert.deepEqual(env['TRACEBOARD_FIXTURE_'+key],{'Fn::If':['AllowRestrictedFixture',value,key==='RUNNER'?'0':'']})
  const policy=r.InvokeQualifiedFixture
  assert.equal(policy.Condition,'AllowRestrictedFixture')
  const [invoke,quota]=policy.Properties.PolicyDocument.Statement
  assert.deepEqual(invoke,{Effect:'Allow',Action:'lambda:InvokeFunction',Resource:ref(version)})
  assert.equal(quota.Action,'dynamodb:UpdateItem')
  assert.deepEqual(quota.Condition,{'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['budget#fixture-v1']},
    Null:{'dynamodb:LeadingKeys':'false'}})
  assert.deepEqual(r[quota.Resource['Fn::GetAtt'][0]].Type,'AWS::DynamoDB::Table')
})

test('fixture role cannot access application data, and the worker has no public endpoint, resolver or usable egress',()=>{
  const fn=r.RestrictedFixture.Properties
  assert.equal(fn.Timeout,20)
  assert.equal(fn.MemorySize,256)
  assert.equal(fn.ReservedConcurrentExecutions,1)
  assert.equal(fn.Runtime,'nodejs22.x')
  assert.equal(fn.Handler,'index.handler')
  assert.equal(fn.Environment,undefined)
  assert.equal(fn.Layers,undefined)
  assert.deepEqual(fn.Role,{'Fn::GetAtt':['FixtureSupervisorRole','Arn']})
  assert.deepEqual(fn.VpcConfig,{Ipv6AllowedForDualStack:false,
    SecurityGroupIds:[{'Fn::GetAtt':['FixtureNoTraffic','GroupId']}],SubnetIds:[ref('FixtureSubnet')]})
  assert.equal(r.FixtureNetwork.Properties.EnableDnsSupport,false)
  assert.equal(r.FixtureNetwork.Properties.EnableDnsHostnames,false)
  assert.deepEqual(r.FixtureSubnet.Properties.VpcId,ref('FixtureNetwork'))
  assert.equal(r.FixtureSubnet.Properties.MapPublicIpOnLaunch,false)
  const sg=r.FixtureNoTraffic.Properties
  assert.deepEqual(sg.VpcId,ref('FixtureNetwork'))
  assert.equal(sg.SecurityGroupIngress,undefined)
  assert.deepEqual(sg.SecurityGroupEgress,[{IpProtocol:'icmp',FromPort:252,ToPort:86,CidrIp:'255.255.255.255/32',Description:'No usable egress'}])
  for(const [name,x] of Object.entries(r)){
    if(['FixtureSubnet','FixtureNoTraffic','RestrictedFixture',version].includes(name))continue
    if(x.Type.startsWith('AWS::EC2::') || x.Type.startsWith('AWS::Lambda::'))
      assert.doesNotMatch(JSON.stringify(x.Properties),/FixtureNetwork|FixtureSubnet|FixtureNoTraffic|RestrictedFixture/)
  }
  const role=r.FixtureSupervisorRole.Properties
  assert(!role.ManagedPolicyArns)
  assert.equal(role.Policies.length,1)
  const [service,deny]=role.Policies[0].PolicyDocument.Statement
  assert.deepEqual(service.Action,['ec2:CreateNetworkInterface','ec2:DescribeNetworkInterfaces','ec2:DescribeSubnets',
    'ec2:DeleteNetworkInterface','ec2:AssignPrivateIpAddresses','ec2:UnassignPrivateIpAddresses'])
  assert.deepEqual(deny,{Effect:'Deny',Resource:'*',Action:'*',Condition:{Null:{'lambda:SourceFunctionArn':'false'}}})
})

test('the standalone qualification event and expected request hash round-trip through the worker locally',async()=>{
  const generated=spawnSync(process.execPath,['infra/fixture-challenge.mjs','7'],{
    env:{},windowsHide:true,encoding:'utf8',timeout:15000
  })
  assert.equal(generated.status,0,generated.stderr)
  const job=JSON.parse(generated.stdout)
  const receipt=await worker.handler(job,{functionVersion:'7',getRemainingTimeInMillis:()=>18000})
  assert.equal(receipt.version,'7')
  assert.equal(receipt.harnessHash,t.Outputs.FixtureHarnessDigest.Value)
  assert.equal(receipt.challenge,job.challenge)
  assert.equal(receipt.requestHash,worker.hash(JSON.stringify(job)))
  assert(generated.stderr.includes('Expected requestHash: '+receipt.requestHash))
  assert.equal(receipt.observation.value,5)
  assert.deepEqual(receipt.observation.events.map(event=>event[2]),['return','fault','return','fault'])
})
