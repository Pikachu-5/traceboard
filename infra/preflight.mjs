// Offline only. No network, Docker daemon, AWS SDK, deployment, or write operations.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'

const lifetime=72*3600*1000
const timestamp=ms=>new Date(ms).toISOString().slice(0,19)
const ref=key=>({Ref:key})
const json=value=>JSON.stringify(value)
const check=(ok,label)=>assert.ok(ok,label)

export function verifyTemplate(template,region) {
  const {Resources:r,Parameters:params,Conditions}=template
  const resources=Object.values(r)
  function one(type) {
    const found=resources.filter(v=>v.Type===(type.startsWith('Custom::')?type:'AWS::'+type))
    assert.equal(found.length,1,'Expected one '+type)
    return found[0].Properties
  }
  const task=one('ECS::TaskDefinition')
  const web=task.ContainerDefinitions[0]
  const env=Object.fromEntries(web.Environment.map(x=>[x.Name,x.Value]))
  assert.equal(env.TRACEBOARD_HOST_REGION,region)
  assert.equal(env.TRACEBOARD_HOSTED,'1')
  assert.equal(env.TRACEBOARD_RUNNER,'0')
  assert.deepEqual(env.TRACEBOARD_BEDROCK,ref('EnableBedrock'))
  assert.deepEqual(env.EXPIRES,{'Fn::Join':['',[ref('DeleteAtUTC'),'Z']]})
  const cdn=env.TRACEBOARD_PUBLIC_HOST['Fn::GetAtt']
  check(cdn[1]==='DomainName' && r[cdn[0]]?.Type==='AWS::CloudFront::Distribution','Missing host pin')
  check(web.ReadonlyRootFilesystem && web.User==='1000:1000' && !web.Privileged,'Unsafe container privileges')
  check(!Object.keys(env).some(k=>/ACCESS_KEY|SESSION_TOKEN|SECRET|PASSWORD|PRIVATE_KEY/i.test(k)),'Unexpected plaintext credentials')
  const appSecret=['UseGitHubAppSecret','GitHubAppSecretArn']
  const webhookSecret=['UseGitHubWebhookSecret','GitHubWebhookSecretArn']
  const expectedSecrets=[
    [...appSecret,'TRACEBOARD_GITHUB_APP_CLIENT_ID','clientId'],
    [...appSecret,'TRACEBOARD_GITHUB_APP_PRIVATE_KEY','privateKey'],
    [...appSecret,'TRACEBOARD_GITHUB_APP_REPOS','repositories'],
    [...webhookSecret,'TRACEBOARD_GITHUB_WEBHOOK_SECRET','key'],
    [...webhookSecret,'TRACEBOARD_GITHUB_WEBHOOK_ROUTES','routes']
  ]
  assert.deepEqual(web.Secrets,expectedSecrets.map(([condition,param,Name,key])=>({'Fn::If':[
    condition,{Name,ValueFrom:{'Fn::Join':[':',[ref(param),key+'::']]}},ref('AWS::NoValue')
  ]})))
  assert.equal(params.GitHubAppSecretArn.Default,'off')
  assert.equal(params.GitHubWebhookSecretArn.Default,'off')
  assert.equal(params.EnableGovernance.Default,'0')
  assert.equal(params.AllowGovernedRuns.Default,'0')
  assert.equal(params.FixtureMode.Default,'off')
  assert.equal(r.GovernedDeletion.Condition,'GovernanceEnabled')
  assert.equal(r.InvokeQualifiedFixture.Condition,'AllowRestrictedFixture')
  assert.equal(web.LogConfiguration.LogDriver,'awslogs')
  assert.equal(one('ECS::Service').DesiredCount,1)
  assert.equal(one('ElasticLoadBalancingV2::LoadBalancer').Scheme,'internal')
  const origin=resources.find(v=>v.Type==='AWS::CloudFront::VpcOrigin')
  check(origin?.DependsOn?.some(k=>r[k]?.Type==='AWS::ElasticLoadBalancingV2::Listener' && r[k].Properties.Port===80),
    'The private origin must wait for the ALB listener')
  check(origin?.DependsOn?.some(k=>r[k]?.Type==='AWS::EC2::VPCGatewayAttachment'),'Missing VPC internet gateway dependency')
  const incoming=resources.filter(v=>v.Type==='AWS::EC2::SecurityGroupIngress').map(v=>v.Properties)
    .concat(resources.filter(v=>v.Type==='AWS::EC2::SecurityGroup').flatMap(v=>v.Properties.SecurityGroupIngress||[]))
  check(incoming.length===2 && incoming.every(rule=>rule.IpProtocol==='tcp'&&rule.FromPort===rule.ToPort &&
    !rule.CidrIp&&!rule.CidrIpv6&&((rule.FromPort===80 && rule.SourcePrefixListId?.Ref==='CloudFrontPrefixListId') ||
    (rule.FromPort===4140&&rule.SourceSecurityGroupId))),'Expected CloudFront to ALB and ALB to task only')
  check(resources.filter(v=>v.Type==='AWS::CloudFront::Distribution').length===2,'Expected one application distribution and one judge portal')
  one('CloudFront::VpcOrigin')
  const cf=r[cdn[0]].Properties.DistributionConfig
  assert.equal(cf.DefaultCacheBehavior.ViewerProtocolPolicy,'https-only')
  check(cf.Origins.length===1&&cf.Origins[0].VpcOriginConfig,'Missing VPC origin')
  const portal=r.JudgePortalDistribution?.Properties.DistributionConfig
  check(portal&&cdn[0]!=='JudgePortalDistribution','The judge portal must be separate from the application')
  assert.deepEqual(portal.Origins,cf.Origins,'Judge portal must reuse the private VPC origin')
  assert.equal(portal.DefaultCacheBehavior.TargetOriginId,cf.Origins[0].Id)
  assert.equal(portal.DefaultCacheBehavior.ViewerProtocolPolicy,'https-only')
  assert.deepEqual(portal.DefaultCacheBehavior.AllowedMethods,['GET','HEAD'])
  assert.equal(portal.CacheBehaviors?.length||0,0,'Judge portal must not add API routes')
  assert.equal(portal.DefaultCacheBehavior.CachePolicyId,'4135ea2d-6df8-44a3-9df3-4b5a84be39ad')
  assert.equal(portal.DefaultCacheBehavior.OriginRequestPolicyId,'216adef6-5c7f-47e4-b989-5492eafa07d3')
  assert.deepEqual(env.TRACEBOARD_JUDGE_PORTAL_ORIGIN,{'Fn::Join':['',['https://',{'Fn::GetAtt':['JudgePortalDistribution','DomainName']}]]})
  assert.deepEqual(template.Outputs.JudgePortalOrigin.Value,env.TRACEBOARD_JUDGE_PORTAL_ORIGIN)
  check(one('Cognito::UserPool').AdminCreateUserConfig.AllowAdminCreateUserOnly,'Public sign-up must be disabled')
  const appClient=one('Cognito::UserPoolClient')
  check(appClient.AllowedOAuthFlowsUserPoolClient===false&&!appClient.CallbackURLs,'Unexpected OAuth callback')
  check(params.OwnerEmail.NoEcho && !params.OwnerEmail.Default,'Invitation address must not be embedded')
  const bucket=one('S3::Bucket')
  check(Object.values(bucket.PublicAccessBlockConfiguration).filter(Boolean).length===4&&bucket.BucketEncryption,'Private encrypted S3 required')
  one('Custom::S3AutoDeleteObjects')
  assert.equal(one('DynamoDB::Table').TimeToLiveSpecification.AttributeName,'expires')
  check(resources.some(v=>v.Type==='AWS::SQS::Queue'&&v.Properties.RedrivePolicy?.maxReceiveCount===3),'Missing queue dead letter policy')
  one('StepFunctions::StateMachine')
  assert.equal(params.EnableBedrock.Default,'0')
  assert.deepEqual(Conditions.AllowMeteredModels,{'Fn::Equals':[ref('EnableBedrock'),'1']})
  const policies=resources.filter(p=>p.Type==='AWS::IAM::Policy')
  const bedrock=policies.filter(x=>json(x).includes('bedrock:'))
  check(bedrock.length===1&&bedrock[0].Condition==='AllowMeteredModels','Unexpected Bedrock policies')
  const rules=bedrock[0].Properties.PolicyDocument.Statement
  assert.equal(rules.length,3)
  check(rules.every(s=>s.Action==='bedrock:InvokeModel'&&s.Effect==='Allow'),'Unexpected inference permission')
  const direct=rules.find(s=>!s.Condition).Resource
  check(direct.length===3&&direct.includes('arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-5-sonic'),'Unexpected direct model')
  for(const id of ['amazon.ergo-1.0','amazon.nova-2-lite-v1:0']) {
    const profile={'Fn::Join':['',['arn:aws:bedrock:us-east-1:',ref('AWS::AccountId'),':inference-profile/us.'+id]]}
    check(direct.some(a=>json(a)===json(profile)),'Missing profile: '+id)
    const rule=rules.find(x=>x.Resource==='arn:aws:bedrock:us-*::foundation-model/'+id)
    assert.deepEqual(rule?.Condition?.StringEquals?.['bedrock:InferenceProfileArn'],profile)
  }
  const budget=one('Budgets::Budget')
  assert.deepEqual(budget.Budget.BudgetLimit,{Amount:15,Unit:'USD'})
  assert.deepEqual(budget.NotificationsWithSubscribers.map(n=>n.Notification.Threshold),[50,80,100])
  const schedule=one('Scheduler::Schedule')
  assert.equal(schedule.ScheduleExpressionTimezone,'UTC')
  assert.deepEqual(schedule.ScheduleExpression,{'Fn::Join':['',['at(',ref('DeleteAtUTC'),')']]})
  assert.equal(schedule.Target.Arn,'arn:aws:scheduler:::aws-sdk:cloudformation:deleteStack')
  check(json(schedule.Target.Input).includes('AWS::StackId'),'Not targeting this stack')
  const role=schedule.Target.RoleArn['Fn::GetAtt'][0]
  const assume=r[role].Properties.AssumeRolePolicyDocument.Statement[0]
  assert.deepEqual(assume.Condition.StringEquals['aws:SourceArn'],{'Fn::GetAtt':[schedule.GroupName.Ref,'Arn']})
  assert.deepEqual(assume.Condition.StringEquals['aws:SourceAccount'],ref('AWS::AccountId'))
  const rights=policies.filter(p=>p.Properties.Roles.some(v=>v.Ref===role)).flatMap(p=>p.Properties.PolicyDocument.Statement)
  assert.deepEqual(rights,[{Action:'cloudformation:DeleteStack',Effect:'Allow',Resource:ref('AWS::StackId')}])
  // Detect reference cycles before submitting a private-origin stack.
  const refs=value=>!value||typeof value!=='object'?[]:[
    value.Ref,value['Fn::GetAtt']?.[0],...Object.values(value).flatMap(refs)].filter(key=>Object.hasOwn(r,key))
  const seen=new Set(),active=new Set()
  function visit(key) {
    if(seen.has(key))return
    check(!active.has(key),'Deployment dependency cycle: '+key)
    active.add(key)
    for(const dep of [...refs(r[key]),...[r[key].DependsOn||[]].flat()])visit(dep)
    active.delete(key);seen.add(key)
  }
  for(const key of Object.keys(r))visit(key)
  return {region,resources:resources.length}
}

// Produce only a UTC timestamp on stdout; never echo the invitation address.
export function releaseTime(env,mode,now=Date.now()) {
  const {TRACEBOARD_HOST_REGION:region='ap-southeast-2',TRACEBOARD_ACCOUNT:account,
    TRACEBOARD_IMAGE:image,TRACEBOARD_CF_PREFIX:prefix,TRACEBOARD_OWNER:owner,TRACEBOARD_DELETE_AT:expires}=env
  check(['ap-southeast-2','us-east-1'].includes(region),'Unsupported hosting region')
  check(typeof account==='string'&&/^\d{12}$/.test(account),'Supply a 12-digit TRACEBOARD_ACCOUNT')
  const repo=account+'.dkr.ecr.'+region+'.amazonaws.com/traceboard-demo@sha256:'
  check(image?.startsWith(repo)&&/^[a-f0-9]{64}$/.test(image.slice(repo.length)),'Wrong ECR account, region, repository or digest')
  check(/^pl-(?:[a-f0-9]{8}|[a-f0-9]{17})$/.test(prefix),'Supply the AWS origin-facing IPv4 prefix list ID')
  check(typeof owner==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)&&owner.length<=254,'Supply the approved owner email')
  if(mode==='--new'){
    check(!expires,'Refusing to reset existing expiry; use --update')
    return timestamp(now+lifetime)
  }
  check(mode==='--update'&&typeof expires==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(expires),'Supply original TRACEBOARD_DELETE_AT as YYYY-MM-DDTHH:mm:ss')
  const end=Date.parse(expires+'Z')
  check(Number.isFinite(end)&&timestamp(end)===expires&&end>now&&end<=now+lifetime,'Expiry must be valid, future and within 72 hours')
  return expires
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const out=process.env.CDK_OUTDIR||'cdk.out'
    const template=JSON.parse(await readFile(join(out,'TraceboardDemo.template.json'),'utf8'))
    const result=verifyTemplate(template,process.env.TRACEBOARD_HOST_REGION||'ap-southeast-2')
    if(process.argv[2])console.log(releaseTime(process.env,process.argv[2]))
    else console.log('Offline template checks passed:',result.region,result.resources,'resources. No AWS account or image was tested.')
  }catch(err){
    console.error('Offline preflight failed:',err.message)
    process.exitCode=1
  }
}
