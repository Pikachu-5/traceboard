// Generate a temporary Sydney release stack without shared CDK administrator roles.
// The deployment identity publishes the CDK file assets. Only CloudFormation
// for TraceboardDemo can assume the execution role after the local login ends.
const sub=s=>({'Fn::Sub':s})
const account='${AWS::AccountId}',region='${AWS::Region}'
const prefix='arn:aws:iam::'+account+':role/'
const bucket='traceboard-demo-assets-'+account+'-'+region
const allow=(actions,Resource='*',Condition)=>({Effect:'Allow',Action:actions.split(' '),Resource,Condition})
const regional={StringEquals:{'aws:RequestedRegion':'ap-southeast-2'}}
const resources={
 Assets:{Type:'AWS::S3::Bucket',Properties:{
  BucketName:sub(bucket),
  BucketEncryption:{ServerSideEncryptionConfiguration:[{ServerSideEncryptionByDefault:{SSEAlgorithm:'AES256'}}]},
  LifecycleConfiguration:{Rules:[{Status:'Enabled',ExpirationInDays:5}]},
  PublicAccessBlockConfiguration:{BlockPublicAcls:true,BlockPublicPolicy:true,IgnorePublicAcls:true,RestrictPublicBuckets:true}
 }},
 Execution:{Type:'AWS::IAM::Role',Properties:{
  RoleName:'TraceboardRelease-Execution',
  AssumeRolePolicyDocument:{Version:'2012-10-17',Statement:[{
   Effect:'Allow',Principal:{Service:'cloudformation.amazonaws.com'},Action:'sts:AssumeRole',
   Condition:{StringEquals:{'aws:SourceAccount':{Ref:'AWS::AccountId'}},ArnLike:{'aws:SourceArn':sub('arn:aws:cloudformation:'+region+':'+account+':stack/TraceboardDemo/*')}}
  }]},
  Policies:[{PolicyName:'TraceboardRelease',PolicyDocument:{Version:'2012-10-17',Statement:[
   allow('iam:CreateRole iam:DeleteRole iam:GetRole iam:UpdateAssumeRolePolicy iam:PutRolePolicy iam:GetRolePolicy iam:DeleteRolePolicy iam:ListRolePolicies iam:ListAttachedRolePolicies iam:AttachRolePolicy iam:DetachRolePolicy iam:TagRole iam:UntagRole iam:PassRole',sub(prefix+'TraceboardDemo-*')),
   allow('iam:CreateServiceLinkedRole','*',{StringEquals:{'iam:AWSServiceName':['elasticloadbalancing.amazonaws.com','ecs.amazonaws.com','vpcorigin.cloudfront.amazonaws.com','cognito-idp.amazonaws.com']}}),
   allow('s3:GetObject s3:GetObjectVersion',sub('arn:aws:s3:::'+bucket+'/*')),
   allow('s3:CreateBucket s3:DeleteBucket s3:GetBucket* s3:PutBucket* s3:DeleteBucketPolicy s3:ListBucket s3:PutEncryptionConfiguration s3:GetEncryptionConfiguration s3:PutLifecycleConfiguration s3:GetLifecycleConfiguration',['arn:aws:s3:::traceboarddemo-privatesnapshots*']),
   allow('budgets:CreateBudget budgets:ModifyBudget budgets:ViewBudget budgets:Describe* budgets:DeleteBudget budgets:TagResource budgets:ListTagsForResource budgets:UpdateBudget budgets:CreateNotification budgets:CreateSubscriber budgets:DeleteNotification budgets:DeleteSubscriber',sub('arn:aws:budgets::'+account+':budget/Traceboard-72h-account-alert')),
   allow('cloudfront:CreateDistribution* cloudfront:GetDistribution* cloudfront:UpdateDistribution cloudfront:DeleteDistribution cloudfront:CreateVpcOrigin cloudfront:GetVpcOrigin cloudfront:UpdateVpcOrigin cloudfront:DeleteVpcOrigin cloudfront:TagResource cloudfront:UntagResource cloudfront:ListTagsForResource'),
   allow('cloudformation:DescribeStacks cloudformation:DescribeStackEvents cloudformation:DescribeStackResource cloudformation:DescribeStackResources cloudformation:ListStackResources',sub('arn:aws:cloudformation:'+region+':'+account+':stack/TraceboardDemo/*')),
   allow('ec2:Describe* ec2:ValidateSecurityGroupQuotasForInterface ec2:CreateVpc ec2:DeleteVpc ec2:ModifyVpcAttribute ec2:CreateSubnet ec2:DeleteSubnet ec2:ModifySubnetAttribute ec2:CreateRoute* ec2:DeleteRoute* ec2:AssociateRouteTable ec2:DisassociateRouteTable ec2:CreateInternetGateway ec2:DeleteInternetGateway ec2:AttachInternetGateway ec2:DetachInternetGateway ec2:CreateTags ec2:DeleteTags ec2:CreateSecurityGroup ec2:DeleteSecurityGroup ec2:AuthorizeSecurityGroup* ec2:RevokeSecurityGroup* ec2:CreateNetworkInterface ec2:DeleteNetworkInterface ec2:CreateNetworkInterfacePermission','*',regional),
   allow('elasticloadbalancing:Describe* elasticloadbalancing:CreateLoadBalancer elasticloadbalancing:DeleteLoadBalancer elasticloadbalancing:ModifyLoadBalancerAttributes elasticloadbalancing:CreateTargetGroup elasticloadbalancing:DeleteTargetGroup elasticloadbalancing:ModifyTargetGroup* elasticloadbalancing:CreateListener elasticloadbalancing:ModifyListener elasticloadbalancing:DeleteListener elasticloadbalancing:AddTags elasticloadbalancing:RemoveTags elasticloadbalancing:RegisterTargets elasticloadbalancing:DeregisterTargets','*',regional),
   allow('ecs:CreateCluster ecs:Describe* ecs:List* ecs:DeleteCluster ecs:RegisterTaskDefinition ecs:DeregisterTaskDefinition ecs:CreateService ecs:UpdateService ecs:DeleteService ecs:TagResource ecs:UntagResource','*',regional),
   allow('cognito-idp:CreateUserPool* cognito-idp:UpdateUserPool* cognito-idp:DeleteUserPool* cognito-idp:DescribeUserPool* cognito-idp:AdminCreateUser cognito-idp:AdminGetUser cognito-idp:AdminDeleteUser cognito-idp:TagResource cognito-idp:ListTagsForResource','*',regional),
   allow('dynamodb:CreateTable dynamodb:DeleteTable dynamodb:Describe* dynamodb:UpdateTimeToLive dynamodb:ListTagsOfResource dynamodb:TagResource dynamodb:UntagResource',sub('arn:aws:dynamodb:'+region+':'+account+':table/TraceboardDemo-*')),
   allow('sqs:CreateQueue sqs:GetQueue* sqs:DeleteQueue sqs:SetQueueAttributes sqs:ListQueueTags sqs:TagQueue sqs:UntagQueue',sub('arn:aws:sqs:'+region+':'+account+':TraceboardDemo-*')),
   allow('lambda:CreateFunction lambda:GetFunction* lambda:DeleteFunction lambda:UpdateFunction* lambda:ListTags lambda:TagResource lambda:InvokeFunction lambda:UntagResource',sub('arn:aws:lambda:'+region+':'+account+':function:TraceboardDemo-*')),
   allow('logs:CreateLogGroup logs:DeleteLogGroup logs:DescribeLogGroups logs:TagResource logs:ListTagsForResource logs:PutRetentionPolicy logs:ListTagsLogGroup logs:TagLogGroup states:CreateStateMachine states:DescribeStateMachine states:DeleteStateMachine states:UpdateStateMachine states:ListTagsForResource states:TagResource scheduler:CreateSchedule* scheduler:GetSchedule* scheduler:DeleteSchedule* scheduler:UpdateSchedule scheduler:ListTagsForResource scheduler:TagResource','*',regional)
  ]}}]
 }}
}
console.log(JSON.stringify({Resources:resources}))
