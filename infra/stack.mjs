import {App,Aws,Stack,Duration,RemovalPolicy,CfnParameter,CfnCondition,Fn,CfnOutput,Tags,aws_ec2 as ec2,aws_ecs as ecs,aws_elasticloadbalancingv2 as elb,aws_cloudfront as cf,aws_cloudfront_origins as origins,aws_logs as logs,aws_s3 as s3,aws_dynamodb as db,aws_cognito as auth,aws_budgets as budgets,aws_iam as iam,aws_scheduler as scheduler,aws_sqs as sqs,aws_stepfunctions as sfn,aws_stepfunctions_tasks as tasks} from 'aws-cdk-lib'

import {addHostedExperiments} from './experiments.mjs'
import {CliCredentialsStackSynthesizer} from 'aws-cdk-lib'

const app=new App({outdir:process.env.CDK_OUTDIR || 'cdk.out'})
const hostingRegion=process.env.TRACEBOARD_HOST_REGION || 'ap-southeast-2'
if(!['ap-southeast-2','us-east-1'].includes(hostingRegion)) throw Error('Unsupported Traceboard hosting region')
// Optional isolated release bucket. Assets are published with the signed-in
// CLI identity and the change set uses a dedicated CloudFormation role.
const isolated=process.env.TRACEBOARD_RELEASE_ASSETS==='1'
const stack=new Stack(app,'TraceboardDemo',{env:{region:hostingRegion},
  synthesizer:isolated?new CliCredentialsStackSynthesizer({
    fileAssetsBucketName:'traceboard-demo-assets-${AWS::AccountId}-${AWS::Region}'
  }):undefined})
stack.templateOptions.metadata={...stack.templateOptions.metadata,AWSToolsMetrics:{...stack.templateOptions.metadata?.AWSToolsMetrics,AWSAgentToolkit:'aws-cloudformation@3'}}
Tags.of(stack).add('Project','TraceboardDemo')
const email=new CfnParameter(stack,'OwnerEmail',{type:'String',noEcho:true,allowedPattern:'[^ @]+@[^ @]+'}).valueAsString
// Supply the regional AWS-managed origin-facing IPv4 list, never a CIDR.
const cloudFrontList=new CfnParameter(stack,'CloudFrontPrefixListId',{
  type:'String',description:'ID of com.amazonaws.global.cloudfront.origin-facing in the hosting region',
  allowedPattern:'pl-([0-9a-f]{8}|[0-9a-f]{17})'
}).valueAsString
const expires=new CfnParameter(stack,'DeleteAtUTC',{type:'String',description:'UTC start plus 72 hours, YYYY-MM-DDTHH:mm:ss',allowedPattern:'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}'}).valueAsString
const image=new CfnParameter(stack,'Image',{type:'String',allowedPattern:'[0-9]{12}\\.dkr\\.ecr\\.'+hostingRegion+'\\.amazonaws\\.com/traceboard-demo@sha256:[0-9a-f]{64}'}).valueAsString
// A synthesized or deployed demo must not silently switch on metered inference.
const enableModels=new CfnParameter(stack,'EnableBedrock',{type:'String',allowedValues:['0','1'],default:'0',description:'Set to 1 only after approving metered US model use and reviewing permissions.'}).valueAsString
const modelCondition=new CfnCondition(stack,'AllowMeteredModels',{expression:Fn.conditionEquals(enableModels,'1')})
const governance=new CfnParameter(stack,'EnableGovernance',{type:'String',allowedValues:['0','1'],default:'0'}).valueAsString
const governanceCondition=new CfnCondition(stack,'GovernanceEnabled',{expression:Fn.conditionEquals(governance,'1')})
const roles=new CfnParameter(stack,'WorkspaceRoles',{type:'String',noEcho:true,default:'{}',allowedPattern:'.{2,4096}',
  description:'Compact JSON object mapping selected Cognito subject IDs to verified workspace roles'}).valueAsString
const fallbackRole=new CfnParameter(stack,'WorkspaceFallbackRole',{type:'String',allowedValues:['owner','editor','viewer','approver'],default:'viewer'}).valueAsString
const runApprovers=new CfnParameter(stack,'AllowGovernedRuns',{type:'String',allowedValues:['0','1'],default:'0'}).valueAsString
function optionalSecret(key,description){
  const value=new CfnParameter(stack,key+'Arn',{type:'String',default:'off',noEcho:true,description,
    allowedPattern:'(?:off|arn:aws:secretsmanager:'+hostingRegion+':[0-9]{12}:secret:[A-Za-z0-9/_+=.@-]+-[A-Za-z0-9]{6})'}).valueAsString
  const condition=new CfnCondition(stack,'Use'+key,{expression:Fn.conditionNot(Fn.conditionEquals(value,'off'))})
  return {value,condition}
}
const gitApp=optionalSecret('GitHubAppSecret','Same-region Secrets Manager JSON secret ARN, or off')
const gitHooks=optionalSecret('GitHubWebhookSecret','Same-region Secrets Manager JSON secret ARN, or off')
const removalPolicy=RemovalPolicy.DESTROY
new budgets.CfnBudget(stack,'AccountAlert',{
  budget:{budgetName:'Traceboard-72h-account-alert',budgetType:'COST',timeUnit:'MONTHLY',budgetLimit:{amount:15,unit:'USD'}},
  notificationsWithSubscribers:[50,80,100].map(threshold=>({notification:{comparisonOperator:'GREATER_THAN',notificationType:'ACTUAL',threshold,thresholdType:'PERCENTAGE'},subscribers:[{subscriptionType:'EMAIL',address:email}]}))
})
const scheduleGroup=new scheduler.CfnScheduleGroup(stack,'ExpiryGroup',{})
const cleanup=new iam.Role(stack,'ExpiryRole',{assumedBy:new iam.ServicePrincipal('scheduler.amazonaws.com',{
  conditions:{StringEquals:{'aws:SourceAccount':stack.account,'aws:SourceArn':scheduleGroup.attrArn}}
})})
cleanup.addToPolicy(new iam.PolicyStatement({actions:['cloudformation:DeleteStack'],resources:[stack.stackId]}))
new scheduler.CfnSchedule(stack,'Expiry',{
  groupName:scheduleGroup.ref,flexibleTimeWindow:{mode:'OFF'},scheduleExpression:'at('+expires+')',scheduleExpressionTimezone:'UTC',
  target:{arn:'arn:aws:scheduler:::aws-sdk:cloudformation:deleteStack',roleArn:cleanup.roleArn,input:stack.toJsonString({StackName:stack.stackId}),retryPolicy:{maximumRetryAttempts:5,maximumEventAgeInSeconds:3600}}
})
const pool=new auth.UserPool(stack,'Invites',{selfSignUpEnabled:false,signInAliases:{email:true},removalPolicy,accountRecovery:auth.AccountRecovery.EMAIL_ONLY})
const client=pool.addClient('Browser',{authFlows:{userPassword:true},disableOAuth:true,preventUserExistenceErrors:true,idTokenValidity:Duration.hours(1)})
new auth.CfnUserPoolUser(stack,'Owner',{userPoolId:pool.userPoolId,username:email,desiredDeliveryMediums:['EMAIL'],userAttributes:[{name:'email',value:email}]})
const bucket=new s3.Bucket(stack,'PrivateSnapshots',{blockPublicAccess:s3.BlockPublicAccess.BLOCK_ALL,enforceSSL:true,autoDeleteObjects:true,lifecycleRules:[{expiration:Duration.days(4)}],removalPolicy,encryption:s3.BucketEncryption.S3_MANAGED})
const table=new db.Table(stack,'Boards',{partitionKey:{name:'pk',type:db.AttributeType.STRING},sortKey:{name:'sk',type:db.AttributeType.STRING},billingMode:db.BillingMode.PAY_PER_REQUEST,timeToLiveAttribute:'expires',removalPolicy})
const dead=new sqs.Queue(stack,'Dead',{enforceSSL:true})
const queue=new sqs.Queue(stack,'Updates',{enforceSSL:true,deadLetterQueue:{queue:dead,maxReceiveCount:3},visibilityTimeout:Duration.minutes(2)})
const jobs=new sfn.StateMachine(stack,'Publish',{timeout:Duration.minutes(1),definitionBody:sfn.DefinitionBody.fromChainable(new tasks.SqsSendMessage(stack,'QueueSnapshot',{queue,messageBody:sfn.TaskInput.fromJsonPathAt('$')}))})
const vpc=new ec2.Vpc(stack,'DemoNetwork',{maxAzs:2,natGateways:0,subnetConfiguration:[{name:'Ingress',subnetType:ec2.SubnetType.PRIVATE_ISOLATED},{name:'Service',subnetType:ec2.SubnetType.PUBLIC}]})
const alb=new elb.ApplicationLoadBalancer(stack,'PrivateAlb',{vpc,internetFacing:false,vpcSubnets:{subnetType:ec2.SubnetType.PRIVATE_ISOLATED},idleTimeout:Duration.seconds(120)})
alb.connections.allowFrom(ec2.Peer.prefixList(cloudFrontList),ec2.Port.tcp(80),'Only CloudFront origin-facing addresses')
const listener=alb.addListener('Internal',{port:80,open:false})
const cdn=new cf.Distribution(stack,'Https',{defaultBehavior:{origin:origins.VpcOrigin.withApplicationLoadBalancer(alb,{protocolPolicy:cf.OriginProtocolPolicy.HTTP_ONLY,readTimeout:Duration.seconds(60)}),viewerProtocolPolicy:cf.ViewerProtocolPolicy.HTTPS_ONLY,allowedMethods:cf.AllowedMethods.ALLOW_ALL,cachePolicy:cf.CachePolicy.CACHING_DISABLED,originRequestPolicy:cf.OriginRequestPolicy.ALL_VIEWER}})
// A distinct browser origin using the existing private load balancer/VPC origin.
// The main host handles issuance. This host serves only four public static files.
const appCdnConfig=stack.resolve(cdn.node.defaultChild.distributionConfig)
const judgeCdn=new cf.CfnDistribution(stack,'JudgePortalDistribution',{distributionConfig:{
  comment:'Traceboard judge portal: static GET/HEAD only',enabled:true,ipv6Enabled:true,httpVersion:'http2',priceClass:'PriceClass_100',
  origins:appCdnConfig.origins,defaultCacheBehavior:{targetOriginId:appCdnConfig.defaultCacheBehavior.targetOriginId,
    viewerProtocolPolicy:'https-only',compress:true,allowedMethods:['GET','HEAD'],cachedMethods:['GET','HEAD'],
    cachePolicyId:cf.CachePolicy.CACHING_DISABLED.cachePolicyId,originRequestPolicyId:cf.OriginRequestPolicy.ALL_VIEWER.originRequestPolicyId}
}})
const judgePortalOrigin='https://'+judgeCdn.attrDomainName
judgeCdn.cfnOptions.metadata={'com.aws.cloudformation.Context':{
  why:'Publish only the judge portal static assets on a separate host.',must:'Reuse the existing private origin and stack expiry; read-only viewer methods.'
}}
// The application talks to provider APIs, GitHub, registry and logs over TLS.
// VPC resolver traffic does not need a security-group rule.
const webGroup=new ec2.SecurityGroup(stack,'AppNetwork',{vpc,allowAllOutbound:false})
webGroup.addEgressRule(ec2.Peer.anyIpv4(),ec2.Port.tcp(443),'HTTPS APIs and image pulls')
const task=new ecs.FargateTaskDefinition(stack,'WebTask',{cpu:512,memoryLimitMiB:1024})
const logGroup=new logs.LogGroup(stack,'Logs',{retention:logs.RetentionDays.THREE_DAYS,removalPolicy})
task.addContainer('Traceboard',{user:'1000:1000',readonlyRootFilesystem:true,image:ecs.ContainerImage.fromRegistry(image),logging:ecs.LogDrivers.awsLogs({streamPrefix:'web',logGroup}),portMappings:[{containerPort:4140}],environment:{
  TRACEBOARD_PUBLIC_HOST:cdn.distributionDomainName,TRACEBOARD_JUDGE_PORTAL_ORIGIN:judgePortalOrigin,
  TRACEBOARD_GOVERNANCE:governance,TRACEBOARD_WORKSPACE_ROLES:roles,
  TRACEBOARD_WORKSPACE_ROLE:fallbackRole,TRACEBOARD_RUN_APPROVER:runApprovers,
  TRACEBOARD_RUNNER:'0',TRACEBOARD_CODE_VISION_USD:'5',TRACEBOARD_VOICE_SESSIONS:'18',
  TRACEBOARD_HOST_REGION:hostingRegion,TRACEBOARD_HOSTED:'1',TRACEBOARD_POLLY:hostingRegion==='ap-southeast-2'?'1':'0',TRACEBOARD_BEDROCK:enableModels,POOL:pool.userPoolId,CLIENT:client.userPoolClientId,BUCKET:bucket.bucketName,TABLE:table.tableName,WORKFLOW:jobs.stateMachineArn,QUEUE:queue.queueUrl,EXPIRES:expires+'Z'
}})
task.addToExecutionRolePolicy(new iam.PolicyStatement({actions:['ecr:GetAuthorizationToken'],resources:['*']}))
task.addToExecutionRolePolicy(new iam.PolicyStatement({actions:['ecr:BatchGetImage','ecr:GetDownloadUrlForLayer','ecr:BatchCheckLayerAvailability'],resources:['arn:aws:ecr:'+hostingRegion+':'+stack.account+':repository/traceboard-demo']}))
task.addToTaskRolePolicy(new iam.PolicyStatement({actions:['s3:GetObject','s3:PutObject'],resources:[bucket.arnForObjects('*')]}))
task.addToTaskRolePolicy(new iam.PolicyStatement({actions:['dynamodb:PutItem','dynamodb:Query'],resources:[table.tableArn]}))
const governedWrites=new iam.CfnPolicy(stack,'GovernedDeletion',{
  roles:[task.taskRole.roleName],policyName:'TraceboardGovernedDeletion',
  policyDocument:new iam.PolicyDocument({statements:[
    new iam.PolicyStatement({actions:['s3:DeleteObject'],resources:[bucket.arnForObjects('*')]}),
    new iam.PolicyStatement({actions:['dynamodb:DeleteItem'],resources:[table.tableArn],
      conditions:{'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['governance-due']},Null:{'dynamodb:LeadingKeys':'false'}}})
  ]}).toJSON()
})
governedWrites.cfnOptions.condition=governanceCondition
function readInjection(id,secret){
  const role=new iam.CfnPolicy(stack,id,{roles:[task.executionRole.roleName],policyName:id,
    policyDocument:new iam.PolicyDocument({statements:[new iam.PolicyStatement({
      actions:['secretsmanager:GetSecretValue'],resources:[secret.value]
    })]}).toJSON()})
  role.cfnOptions.condition=secret.condition
}
readInjection('TraceboardGitHubAppConfig',gitApp)
readInjection('TraceboardGitHubHookConfig',gitHooks)
const inject=(secret,name,key)=>Fn.conditionIf(secret.condition.logicalId,
  {Name:name,ValueFrom:Fn.join(':',[secret.value,key,'',''])},Aws.NO_VALUE)
task.node.defaultChild.addPropertyOverride('ContainerDefinitions.0.Secrets',[
  inject(gitApp,'TRACEBOARD_GITHUB_APP_CLIENT_ID','clientId'),
  inject(gitApp,'TRACEBOARD_GITHUB_APP_PRIVATE_KEY','privateKey'),
  inject(gitApp,'TRACEBOARD_GITHUB_APP_REPOS','repositories'),
  inject(gitHooks,'TRACEBOARD_GITHUB_WEBHOOK_SECRET','key'),
  inject(gitHooks,'TRACEBOARD_GITHUB_WEBHOOK_ROUTES','routes')
])
addHostedExperiments(stack,{task,table})
jobs.grantStartExecution(task.taskRole);queue.grantConsumeMessages(task.taskRole)
// Both Converse and InvokeModelWithBidirectionalStream use the InvokeModel
// permission. No blanket model access, arbitrary profiles or streaming text.
const profileModels=['amazon.ergo-1.0','amazon.nova-2-lite-v1:0']
const profileArn=id=>'arn:aws:bedrock:us-east-1:'+stack.account+':inference-profile/us.'+id
const invoke=['bedrock:InvokeModel']
const modelPolicy=new iam.CfnPolicy(stack,'ReviewedModelAccess',{
  roles:[task.taskRole.roleName],policyName:'TraceboardReviewedModels',
  policyDocument:new iam.PolicyDocument({statements:[
    new iam.PolicyStatement({actions:invoke,resources:[
      ...profileModels.map(profileArn),'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-5-sonic'
    ]}),
    ...profileModels.map(id=>new iam.PolicyStatement({
      actions:invoke,resources:['arn:aws:bedrock:us-*::foundation-model/'+id],
      conditions:{StringEquals:{'bedrock:InferenceProfileArn':profileArn(id)}}
    }))
  ]}).toJSON()
})
modelPolicy.cfnOptions.condition=modelCondition
if(hostingRegion==='ap-southeast-2'){
  const speech=new iam.CfnPolicy(stack,'LessonSpeech',{
    roles:[task.taskRole.roleName],policyName:'TraceboardLessonSpeech',
    policyDocument:{Version:'2012-10-17',Statement:[{Effect:'Allow',Action:'polly:SynthesizeSpeech',
      Resource:'*',Condition:{StringEquals:{'aws:RequestedRegion':hostingRegion}}}]}
  })
  speech.cfnOptions.condition=modelCondition
}
const service=new ecs.FargateService(stack,'Web',{cluster:new ecs.Cluster(stack,'Cluster',{vpc}),taskDefinition:task,desiredCount:1,securityGroups:[webGroup],assignPublicIp:true,vpcSubnets:{subnetType:ec2.SubnetType.PUBLIC},circuitBreaker:{rollback:true}})
listener.addTargets('App',{port:4140,protocol:elb.ApplicationProtocol.HTTP,targets:[service],healthCheck:{path:'/health'},deregistrationDelay:Duration.seconds(10)})
// VPC origin creation requires a fully provisioned internal origin and an
// attached internet gateway. Do not depend on the service: it needs the CDN
// hostname to validate incoming requests, and that would create a cycle.
const nodes=stack.node.findAll()
for(const origin of nodes.filter(x=>x instanceof cf.CfnVpcOrigin)) {
  origin.addResourceDependency(listener.node.defaultChild)
  for(const prereq of nodes) {
    if(prereq instanceof ec2.CfnVPCGatewayAttachment ||
      (prereq instanceof ec2.CfnSecurityGroupIngress && prereq.sourcePrefixListId))
      origin.addResourceDependency(prereq)
  }
}
new CfnOutput(stack,'ExpiresAt',{value:expires+'Z'})
new CfnOutput(stack,'OwnerPoolId',{value:pool.userPoolId})
new CfnOutput(stack,'DemoUrl',{value:'https://'+cdn.distributionDomainName})
new CfnOutput(stack,'JudgePortalOrigin',{value:judgePortalOrigin})
app.synth()
