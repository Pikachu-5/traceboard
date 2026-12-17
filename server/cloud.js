import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {CognitoIdentityProviderClient,InitiateAuthCommand,RespondToAuthChallengeCommand} from '@aws-sdk/client-cognito-identity-provider'
import {S3Client,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3'
import {DynamoDBClient,PutItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb'
import {SQSClient,ReceiveMessageCommand,DeleteMessageCommand} from '@aws-sdk/client-sqs'
import {SFNClient,StartExecutionCommand} from '@aws-sdk/client-sfn'
import {randomUUID,createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'

const {POOL,CLIENT,TABLE,BUCKET,WORKFLOW,QUEUE,EXPIRES}=process.env
export const hosted=process.env.TRACEBOARD_HOSTED==='1'
if(hosted&&(![POOL,CLIENT,TABLE,BUCKET,WORKFLOW,QUEUE].every(Boolean)||!Number.isFinite(Date.parse(EXPIRES))))throw Error('Incomplete hosted environment')
const verifier=hosted&&CognitoJwtVerifier.create({userPoolId:POOL,clientId:CLIENT,tokenUse:'id'})
const config={region:'us-east-1',maxAttempts:2}
const cognito=new CognitoIdentityProviderClient(config),s3=new S3Client(config),db=new DynamoDBClient(config),sfn=new SFNClient(config),sqs=new SQSClient(config)
const counts=new Map()
export function permit(key,max,period=60000){
  const now=Date.now()
  if(!counts.has(key)||counts.get(key).until<=now) counts.set(key,{until:now+period,used:0})
  return ++counts.get(key).used<=max
}
export function trusted(req,port){
  const host=req.headers.host
  return hosted?Date.now()<Date.parse(EXPIRES)&&/^[a-z0-9]+\.cloudfront\.net$/.test(host)&&(!req.headers.origin||req.headers.origin==='https://'+host):
    ['127.0.0.1:'+port,'localhost:'+port].includes(host)&&(!req.headers.origin||req.headers.origin==='http://'+host)
}
export async function actor(req){
  if(!hosted)return 'local'
  const token=req.headers.cookie?.match(/(?:^|; *)__Host-trace=([^;]+)/)?.[1]
  if(!token)return null
  try{return (await verifier.verify(token)).sub}catch{return null}
}
export async function login(body,res){
  const cookie='; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='
  if(body.logout){
    res.setHeader('Set-Cookie','__Host-trace='+cookie+'0')
    return {}
  }
  if(!permit('login',10)) throw Error('Too many attempts. Wait one minute.')
  try{
    const params={ClientId:CLIENT}
    const data=await cognito.send(body.session?new RespondToAuthChallengeCommand({...params,ChallengeName:'NEW_PASSWORD_REQUIRED',Session:body.session,ChallengeResponses:{USERNAME:body.user,NEW_PASSWORD:body.password}}):
      new InitiateAuthCommand({...params,AuthFlow:'USER_PASSWORD_AUTH',AuthParameters:{USERNAME:body.user,PASSWORD:body.password}}))
    if(data.ChallengeName==='NEW_PASSWORD_REQUIRED')return {session:data.Session,user:data.ChallengeParameters.USER_ID_FOR_SRP||body.user}
    const token=data.AuthenticationResult.IdToken
    await verifier.verify(token)
    res.setHeader('Set-Cookie','__Host-trace='+token+cookie+'3500')
    return {success:true}
  }catch{throw Error('Sign-in failed. Check the invitation and password.')}
}
export async function save(user,repo){
  const id=randomUUID(),key=user+'/'+id+'.json.gz'
  const bytes=gzipSync(JSON.stringify(repo))
  const digest=createHash('sha256').update(bytes).digest('hex')
  await s3.send(new PutObjectCommand({Bucket:BUCKET,Key:key,Body:bytes,ServerSideEncryption:'AES256'}))
  const input=JSON.stringify({user,id,digest,revision:repo.revision,time:new Date().toISOString()})
  await sfn.send(new StartExecutionCommand({stateMachineArn:WORKFLOW,name:id,input}))
  return {id}
}
export async function history(user){
  const result=await db.send(new QueryCommand({TableName:TABLE,KeyConditionExpression:'pk = :u',ExpressionAttributeValues:{':u':{S:user}},Limit:20,ScanIndexForward:false}))
  return {items:result.Items.map(i=>({id:i.id.S,revision:i.revision.S,time:i.sk.S.split('#')[0]}))}
}
export async function restore(user,id){
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid snapshot')
  const item=await s3.send(new GetObjectCommand({Bucket:BUCKET,Key:user+'/'+id+'.json.gz'}))
  const bytes=await item.Body.transformToByteArray()
  const hash=createHash('sha256').update(bytes).digest('hex')
  const result=await db.send(new QueryCommand({TableName:TABLE,KeyConditionExpression:'pk = :u',FilterExpression:'id = :id AND digest = :h',ExpressionAttributeValues:{':u':{S:user},':id':{S:id},':h':{S:hash}}}))
  if(!result.Count)throw Error('Snapshot unavailable or incomplete')
  return JSON.parse(gunzipSync(bytes,{maxOutputLength:32000000}))
}
export async function consume(){
  while(Date.now()<Date.parse(EXPIRES)){
    try{
      const batch=await sqs.send(new ReceiveMessageCommand({QueueUrl:QUEUE,WaitTimeSeconds:15,MaxNumberOfMessages:5}))
      for(const m of batch.Messages||[]){
        const {user,id,digest,revision,time}=JSON.parse(m.Body)
        await db.send(new PutItemCommand({TableName:TABLE,Item:{pk:{S:user},sk:{S:time+'#'+id},id:{S:id},digest:{S:digest},revision:{S:revision}}}))
        await sqs.send(new DeleteMessageCommand({QueueUrl:QUEUE,ReceiptHandle:m.ReceiptHandle}))
      }
    }catch{console.warn('Snapshot worker retry');await new Promise(resolve=>setTimeout(resolve,5000))}
  }
}
