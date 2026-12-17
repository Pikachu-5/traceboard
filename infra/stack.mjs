import {App,Stack,Duration,RemovalPolicy,CfnParameter,CfnCondition,Fn,CfnOutput,Tags,aws_ec2 as ec2,aws_ecs as ecs,aws_elasticloadbalancingv2 as elb,aws_cloudfront as cf,aws_cloudfront_origins as origins,aws_logs as logs,aws_s3 as s3,aws_dynamodb as db,aws_cognito as auth,aws_budgets as budgets,aws_iam as iam,aws_scheduler as scheduler,aws_sqs as sqs,aws_stepfunctions as sfn,aws_stepfunctions_tasks as tasks} from 'aws-cdk-lib'

const app=new App({outdir:'cdk.out'})
const hostingRegion=process.env.TRACEBOARD_HOST_REGION || 'ap-southeast-2'
if(!['ap-southeast-2','us-east-1'].includes(hostingRegion)) throw Error('Unsupported Traceboard hosting region')
const stack=new Stack(app,'TraceboardDemo',{env:{region:hostingRegion}})
Tags.of(stack).add('Project','TraceboardDemo')
const email=new CfnParameter(stack,'OwnerEmail',{type:'String',noEcho:true,allowedPattern:'[^ @]+@[^ @]+'}).valueAsString
const expires=new CfnParameter(stack,'DeleteAtUTC',{type:'String',description:'UTC start plus 72 hours, YYYY-MM-DDTHH:mm:ss',allowedPattern:'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}'}).valueAsString
const image=new CfnParameter(stack,'Image',{type:'String',allowedPattern:'[0-9]{12}\\.dkr\\.ecr\\.'+hostingRegion+'\\.amazonaws\\.com/traceboard-demo@sha256:[0-9a-f]{64}'}).valueAsString
// A synthesized or deployed demo must not silently switch on metered inference.
const enableModels=new CfnParameter(stack,'EnableBedrock',{type:'String',allowedValues:['0','1'],default:'0',description:'Set to 1 only after approving metered US model use and reviewing permissions.'}).valueAsString
const modelCondition=new CfnCondition(stack,'AllowMeteredModels',{expression:Fn.conditionEquals(enableModels,'1')})
const removalPolicy=RemovalPolicy.DESTROY
new budgets.CfnBudget(stack,'AccountAlert',{
  budget:{budgetName:'Traceboard-72h-account-alert',budgetType:'COST',timeUnit:'MONTHLY',budgetLimit:{amount:15,unit:'USD'}},
  notificationsWithSubscribers:[50,80,100].map(threshold=>({notification:{comparisonOperator:'GREATER_THAN',notificationType:'ACTUAL',threshold,thresholdType:'PERCENTAGE'},subscribers:[{subscriptionType:'EMAIL',address:email}]}))
})
const cleanup=new iam.Role(stack,'ExpiryRole',{assumedBy:new iam.ServicePrincipal('scheduler.amazonaws.com',{conditions:{StringEquals:{'aws:SourceAccount':stack.account}}})})
cleanup.addToPolicy(new iam.PolicyStatement({actions:['cloudformation:DeleteStack'],resources:[stack.stackId]}))
new scheduler.CfnSchedule(stack,'Expiry',{
  flexibleTimeWindow:{mode:'OFF'},scheduleExpression:'at('+expires+')',scheduleExpressionTimezone:'UTC',
  target:{arn:'arn:aws:scheduler:::aws-sdk:cloudformation:deleteStack',roleArn:cleanup.roleArn,input:stack.toJsonString({StackName:stack.stackId}),retryPolicy:{maximumRetryAttempts:5,maximumEventAgeInSeconds:3600}}
})
const pool=new auth.UserPool(stack,'Invites',{selfSignUpEnabled:false,signInAliases:{email:true},removalPolicy,accountRecovery:auth.AccountRecovery.EMAIL_ONLY})
const client=pool.addClient('Browser',{authFlows:{userPassword:true},preventUserExistenceErrors:true,idTokenValidity:Duration.hours(1)})
new auth.CfnUserPoolUser(stack,'Owner',{userPoolId:pool.userPoolId,username:email,desiredDeliveryMediums:['EMAIL'],userAttributes:[{name:'email',value:email}]})
const bucket=new s3.Bucket(stack,'PrivateSnapshots',{blockPublicAccess:s3.BlockPublicAccess.BLOCK_ALL,enforceSSL:true,autoDeleteObjects:true,lifecycleRules:[{expiration:Duration.days(4)}],removalPolicy,encryption:s3.BucketEncryption.S3_MANAGED})
const table=new db.Table(stack,'Boards',{partitionKey:{name:'pk',type:db.AttributeType.STRING},sortKey:{name:'sk',type:db.AttributeType.STRING},billingMode:db.BillingMode.PAY_PER_REQUEST,timeToLiveAttribute:'expires',removalPolicy})
const dead=new sqs.Queue(stack,'Dead',{enforceSSL:true})
const queue=new sqs.Queue(stack,'Updates',{enforceSSL:true,deadLetterQueue:{queue:dead,maxReceiveCount:3},visibilityTimeout:Duration.minutes(2)})
const jobs=new sfn.StateMachine(stack,'Publish',{timeout:Duration.minutes(1),definitionBody:sfn.DefinitionBody.fromChainable(new tasks.SqsSendMessage(stack,'QueueSnapshot',{queue,messageBody:sfn.TaskInput.fromJsonPathAt('$')}))})
const vpc=new ec2.Vpc(stack,'DemoNetwork',{maxAzs:2,natGateways:0,subnetConfiguration:[{name:'Ingress',subnetType:ec2.SubnetType.PRIVATE_ISOLATED},{name:'Service',subnetType:ec2.SubnetType.PUBLIC}]})
const alb=new elb.ApplicationLoadBalancer(stack,'PrivateAlb',{vpc,internetFacing:false,vpcSubnets:{subnetType:ec2.SubnetType.PRIVATE_ISOLATED},idleTimeout:Duration.seconds(120)})
alb.connections.allowFrom(ec2.Peer.ipv4(vpc.vpcCidrBlock),ec2.Port.tcp(80))
const listener=alb.addListener('Internal',{port:80,open:false})
const task=new ecs.FargateTaskDefinition(stack,'WebTask',{cpu:512,memoryLimitMiB:1024})
const logGroup=new logs.LogGroup(stack,'Logs',{retention:logs.RetentionDays.THREE_DAYS,removalPolicy})
task.addContainer('Traceboard',{image:ecs.ContainerImage.fromRegistry(image),logging:ecs.LogDrivers.awsLogs({streamPrefix:'web',logGroup}),portMappings:[{containerPort:4140}],environment:{
  TRACEBOARD_HOST_REGION:hostingRegion,TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:enableModels,POOL:pool.userPoolId,CLIENT:client.userPoolClientId,BUCKET:bucket.bucketName,TABLE:table.tableName,WORKFLOW:jobs.stateMachineArn,QUEUE:queue.queueUrl,EXPIRES:expires+'Z'
}})
task.addToExecutionRolePolicy(new iam.PolicyStatement({actions:['ecr:GetAuthorizationToken'],resources:['*']}))
task.addToExecutionRolePolicy(new iam.PolicyStatement({actions:['ecr:BatchGetImage','ecr:GetDownloadUrlForLayer','ecr:BatchCheckLayerAvailability'],resources:['arn:aws:ecr:'+hostingRegion+':'+stack.account+':repository/traceboard-demo']}))
task.addToTaskRolePolicy(new iam.PolicyStatement({actions:['s3:GetObject','s3:PutObject'],resources:[bucket.arnForObjects('*')]}))
task.addToTaskRolePolicy(new iam.PolicyStatement({actions:['dynamodb:PutItem','dynamodb:Query'],resources:[table.tableArn]}))
jobs.grantStartExecution(task.taskRole);queue.grantConsumeMessages(task.taskRole)
// Both Converse and InvokeModelWithBidirectionalStream use the InvokeModel
// permission. No blanket model access, arbitrary profiles or streaming text.
const modelPolicy=new iam.CfnPolicy(stack,'ReviewedModelAccess',{
  roles:[task.taskRole.roleName],policyName:'TraceboardReviewedModels',
  policyDocument:new iam.PolicyDocument({statements:[new iam.PolicyStatement({actions:['bedrock:InvokeModel'],resources:[
    ...['us.amazon.ergo-1.0','us.amazon.nova-2-lite-v1:0'].map(id=>'arn:aws:bedrock:us-east-1:'+stack.account+':inference-profile/'+id),
    ...['amazon.ergo-1.0','amazon.nova-2-lite-v1:0'].map(id=>'arn:aws:bedrock:us-*::foundation-model/'+id),
    'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-5-sonic'
  ]})]}).toJSON()
})
modelPolicy.cfnOptions.condition=modelCondition
const service=new ecs.FargateService(stack,'Web',{cluster:new ecs.Cluster(stack,'Cluster',{vpc}),taskDefinition:task,desiredCount:1,assignPublicIp:true,vpcSubnets:{subnetType:ec2.SubnetType.PUBLIC},circuitBreaker:{rollback:true}})
listener.addTargets('App',{port:4140,protocol:elb.ApplicationProtocol.HTTP,targets:[service],healthCheck:{path:'/health'},deregistrationDelay:Duration.seconds(10)})
const cdn=new cf.Distribution(stack,'Https',{defaultBehavior:{origin:origins.VpcOrigin.withApplicationLoadBalancer(alb,{protocolPolicy:cf.OriginProtocolPolicy.HTTP_ONLY,readTimeout:Duration.seconds(60)}),viewerProtocolPolicy:cf.ViewerProtocolPolicy.HTTPS_ONLY,allowedMethods:cf.AllowedMethods.ALLOW_ALL,cachePolicy:cf.CachePolicy.CACHING_DISABLED,originRequestPolicy:cf.OriginRequestPolicy.ALL_VIEWER}})
new CfnOutput(stack,'DemoUrl',{value:'https://'+cdn.distributionDomainName})
app.synth()
