import {fileURLToPath} from 'node:url'
import {readdirSync} from 'node:fs'
import {CfnCondition,CfnParameter,CfnOutput,Fn,aws_iam as iam,aws_ec2 as ec2,
  aws_s3_assets as assets,aws_lambda as lambda} from 'aws-cdk-lib'
import worker from '../server/runner/index.cjs'

const {harnessHash}=worker
const uuid='[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}'

// No public endpoint, no repository-specific build, no dynamic layer, no
// ambient application permissions. The task can invoke *one* immutable version
// only after a separate operator qualification and explicit approver selection.
export function addHostedExperiments(stack,{task,table}) {
  const mode=new CfnParameter(stack,'FixtureMode',{type:'String',default:'off',
    allowedValues:['off','qualify','approved'],description:'Qualify provisions the restricted worker without granting the app access.'}).valueAsString
  const digest=new CfnParameter(stack,'QualifiedFixtureDigest',{type:'String',default:'',
    allowedPattern:'([a-f0-9]{64})?',description:'SHA-256 of the exact manually qualified fixture harness.'}).valueAsString
  const approver=new CfnParameter(stack,'FixtureApproverSub',{type:'String',noEcho:true,default:'',
    allowedPattern:'('+uuid+')?',description:'One authorized Cognito user sub, not an email.'}).valueAsString
  const provision=new CfnCondition(stack,'CreateRestrictedFixture',{expression:Fn.conditionNot(Fn.conditionEquals(mode,'off'))})
  const approved=new CfnCondition(stack,'AllowRestrictedFixture',{expression:Fn.conditionAnd(
    Fn.conditionEquals(mode,'approved'),Fn.conditionEquals(digest,harnessHash),
    Fn.conditionNot(Fn.conditionEquals(approver,'')))})
  function gated(resource,condition=provision) {
    resource.cfnOptions.condition=condition
    return resource
  }

  // A new, unpeered network with no resolvers, gateways, endpoints or external
  // routes. The unusable egress sentinel avoids EC2's default allow-all rule.
  const cidr='10.254.252.0/26'
  const network=gated(new ec2.CfnVPC(stack,'FixtureNetwork',{cidrBlock:cidr,
    enableDnsHostnames:false,enableDnsSupport:false}))
  const subnet=gated(new ec2.CfnSubnet(stack,'FixtureSubnet',{vpcId:network.ref,cidrBlock:cidr,
    mapPublicIpOnLaunch:false}))
  const group=gated(new ec2.CfnSecurityGroup(stack,'FixtureNoTraffic',{vpcId:network.ref,
    groupDescription:'No fixture traffic',securityGroupEgress:[
      {ipProtocol:'icmp',fromPort:252,toPort:86,cidrIp:'255.255.255.255/32',description:'No usable egress'}
    ]}))
  const role=gated(new iam.CfnRole(stack,'FixtureSupervisorRole',{
    assumeRolePolicyDocument:{Version:'2012-10-17',Statement:[{Effect:'Allow',Principal:{Service:'lambda.amazonaws.com'},Action:'sts:AssumeRole'}]},
    policies:[{policyName:'OnlyServiceManagedNetwork',policyDocument:{Version:'2012-10-17',Statement:[
      {Effect:'Allow',Resource:'*',Action:['ec2:CreateNetworkInterface','ec2:DescribeNetworkInterfaces','ec2:DescribeSubnets',
        'ec2:DeleteNetworkInterface','ec2:AssignPrivateIpAddresses','ec2:UnassignPrivateIpAddresses']},
      // lambda:SourceFunctionArn is present for calls by the function code,
      // not ENI management by Lambda. Do not even grant CloudWatch log writes.
      {Effect:'Deny',Resource:'*',Action:'*',Condition:{Null:{'lambda:SourceFunctionArn':'false'}}}
    ]}}]
  }))
  const directory=fileURLToPath(new URL('../server/runner/',import.meta.url))
  const files=readdirSync(directory,{withFileTypes:true})
  if (files.some(file=>!file.isFile()) || files.map(file=>file.name).sort().join(',')!=='index.cjs,program.cjs')
    throw Error('Only the two reviewed fixture programs may be packaged')
  const asset=new assets.Asset(stack,'FixtureCode',{path:directory})
  const fn=gated(new lambda.CfnFunction(stack,'RestrictedFixture',{
    runtime:'nodejs22.x',handler:'index.handler',role:role.attrArn,architectures:['x86_64'],
    code:{s3Bucket:asset.s3BucketName,s3Key:asset.s3ObjectKey},
    memorySize:256,timeout:20,reservedConcurrentExecutions:1,
    vpcConfig:{securityGroupIds:[group.attrGroupId],subnetIds:[subnet.ref],ipv6AllowedForDualStack:false}
  }))
  const version=gated(new lambda.CfnVersion(stack,'FixtureVersion'+harnessHash.slice(0,24),{
    functionName:fn.ref,description:'Restricted integer harness '+harnessHash
  }))
  gated(new iam.CfnPolicy(stack,'InvokeQualifiedFixture',{
    roles:[task.taskRole.roleName],policyName:'TraceboardRestrictedFixture',
    policyDocument:{Version:'2012-10-17',Statement:[
      {Effect:'Allow',Action:'lambda:InvokeFunction',Resource:version.ref},
      {Effect:'Allow',Action:'dynamodb:UpdateItem',Resource:table.tableArn,Condition:{
        'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['budget#fixture-v1']},Null:{'dynamodb:LeadingKeys':'false'}
      }}
    ]}
  }),approved)
  for(const [key,value] of Object.entries({RUNNER:'1',FUNCTION:version.ref,DIGEST:digest,APPROVER:approver}))
    task.defaultContainer.addEnvironment('TRACEBOARD_FIXTURE_'+key,Fn.conditionIf(approved.logicalId,value,key==='RUNNER'?'0':'').toString())
  new CfnOutput(stack,'FixtureHarnessDigest',{value:harnessHash})
  new CfnOutput(stack,'FixtureVersionArn',{value:version.ref,condition:provision})
}
