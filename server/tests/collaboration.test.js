import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {request} from 'node:http'
import {WebSocket} from 'ws'
import {CognitoJwtVerifier} from 'aws-jwt-verify'
import {DynamoDBClient,QueryCommand,PutItemCommand} from '@aws-sdk/client-dynamodb'
import {SQSClient} from '@aws-sdk/client-sqs'
import {identity} from '../../src/evidence.js'
import {applyEdit,boardView,emptyBoard,validEdit} from '../liveInk.js'

const layer='e'.repeat(64)
const stroke=(seq=1)=>({kind:'add',seq,id:randomUUID(),layer,points:[[10,20],[30,40]]})
const move=(target,base,seq=1)=>({kind:'move',seq,id:randomUUID(),layer,target,base,dx:4,dy:-4})

test('shared ink is bounded, author-aware, and undo cannot replace a competing edit',()=>{
  for(const extra of [{source:'secret'},{seq:0},{points:[[1,2],[3,NaN]]},{points:Array(97).fill([1,2])},
    {points:[[1,2],[3,50001]]},{layer:'filename.js'},{points:[['1',2],[3,4]]}])
    assert.equal(validEdit({...stroke(),...extra}),false)
  const a=stroke(),b=stroke()
  let board=applyEdit(emptyBoard(),'owner',a).board
  const originalUndo=board.heads.owner.undo
  board=applyEdit(board,'guest',b).board
  assert.equal(board.marks.length,2)
  assert.equal(boardView(board,'owner').head.id,a.id)
  assert(!JSON.stringify(boardView(board,'guest')).includes('heads'))
  const edit=move(a.id,1,2)
  board=applyEdit(board,'guest',edit).board
  assert.equal(applyEdit(board,'guest',edit).replay,true)
  assert.equal(applyEdit(board,'owner',{...originalUndo,id:randomUUID(),seq:2}).issue,'conflict')
  assert.equal(applyEdit(board,'guest',{...originalUndo,base:3,id:randomUUID(),seq:3}).issue,'forbidden')
  board=applyEdit(board,'guest',{...board.heads.guest.undo,id:randomUUID(),seq:3}).board
  assert.deepEqual(board.marks[0].points,a.points)
  board=applyEdit(board,'owner',{...originalUndo,id:randomUUID(),seq:2,base:4}).board
  assert.equal(board.marks.length,1)
  assert.equal(applyEdit(board,'owner',a).issue,'conflict')
  board=applyEdit(board,'owner',{...board.heads.owner.undo,id:randomUUID(),seq:3}).board
  assert.equal(board.marks.length,2)
  for(let seq=4;seq<=65;seq++)board=applyEdit(board,'owner',stroke(seq)).board
  assert.equal(applyEdit(board,'owner',stroke(66)).issue,'full')
})

test('authenticated sockets, HTTPS fallback, role gates, revoke and stale snapshot protection', {timeout:15_000},async t=>{
  const actors={owner:randomUUID(),guest:randomUUID(),viewer:randomUUID(),stranger:randomUUID()}
  const host='test.cloudfront.net',origin='https://'+host
  Object.assign(process.env,{TRACEBOARD_HOSTED:'1',TRACEBOARD_BEDROCK:'0',TRACEBOARD_GOVERNANCE:'1',
    TRACEBOARD_WORKSPACE_ROLES:JSON.stringify({[actors.owner]:'owner',[actors.guest]:'editor',[actors.viewer]:'viewer'}),
    AWS_EC2_METADATA_DISABLED:'true',POOL:'ap-southeast-2_Fixture',CLIENT:'test',TABLE:'test',BUCKET:'test',
    WORKFLOW:'test',QUEUE:'test',TRACEBOARD_HOST_REGION:'ap-southeast-2',TRACEBOARD_PUBLIC_HOST:host,
    EXPIRES:new Date(Date.now()+36*60*60*1000).toISOString()})
  t.mock.method(CognitoJwtVerifier,'create',()=>({verify:async token=>{
    if(!Object.hasOwn(actors,token))throw Error()
    return {sub:actors[token]}
  }}))
  t.mock.method(SQSClient.prototype,'send',(_,opts)=>new Promise(resolve=>
    opts.abortSignal.addEventListener('abort',()=>resolve({}),{once:true})))
  const rows=new Map()
  let lostAck=false,raceRevoke=false
  t.mock.method(DynamoDBClient.prototype,'send',async command=>{
    const q=command.input,values=q.ExpressionAttributeValues
    if(command instanceof QueryCommand) {
      assert.equal(q.ConsistentRead,true)
      const item=rows.get(values[':p'].S+'/'+values[':s']?.S)
      return {Items:item?[structuredClone(item)]:[]}
    }
    assert(command instanceof PutItemCommand)
    const key=q.Item.pk.S+'/'+q.Item.sk.S,old=rows.get(key)
    if(q.Item.live) {
      assert.match(q.ConditionExpression,/attribute_not_exists\(#revoked\)/)
      assert.match(q.ConditionExpression,/#expires > :now/)
      assert.match(q.ConditionExpression,/#version/)
      if(raceRevoke) {
        rows.set(key,{pk:old.pk,sk:old.sk,revoked:{BOOL:true},expires:old.expires})
        throw Error('concurrent revoke')
      }
      if(old.revoked?.BOOL || old.liveVersion?.N!==values[':base']?.N)throw Error('stale board')
    } else if(old && q.ConditionExpression==='attribute_not_exists(pk)')throw Error('duplicate grant')
    rows.set(key,structuredClone(q.Item))
    if(q.Item.live && lostAck){lostAck=false;throw Error('response dropped')}
    return {}
  })
  const {createTraceboardServer}=await import('../index.js')
  const {snapshotCache}=await import('../snapshots.js')
  const cache=snapshotCache(),server=createTraceboardServer({cache}),sockets=[]
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>{for(const socket of sockets)socket.terminate();server.close()})
  const port=server.address().port
  const headers=user=>({Host:host,Origin:origin,Cookie:'__Host-trace='+user,'Content-Type':'application/json'})
  async function call(user,path,body,expected=200) {
    const res=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,path:'/api/'+path,method:'POST',headers:headers(user)},resolve)
      req.once('error',reject);req.end(JSON.stringify(body))
    })
    let text=''
    for await(const chunk of res)text+=chunk
    assert.equal(res.statusCode,expected,text.slice(0,180))
    return JSON.parse(text)
  }
  const url='ws://127.0.0.1:'+port+'/collaboration'
  const open=(who,from=origin)=>{
    const socket=new WebSocket(url,{headers:{...headers(who),Origin:from}})
    sockets.push(socket)
    return socket
  }
  for(const [user,from] of [['invalid',origin],['guest','https://wrong.invalid']]) {
    const socket=open(user,from)
    await once(socket,'error')
    assert.notEqual(socket.readyState,1)
  }
  async function connect(user,id,pin,name) {
    const socket=open(user),messages=[]
    socket.on('message',data=>messages.push(JSON.parse(data)))
    const send=m=>socket.send(JSON.stringify(m))
    const close=once(socket,'close')
    await once(socket,'open')
    send({type:'join',name,id,pin})
    async function take(type) {
      while(!messages.some(m=>m.type===type))await once(socket,'message',{signal:AbortSignal.timeout(2000)})
      return messages.splice(messages.findIndex(m=>m.type===type),1)[0]
    }
    return {close,send,take,messages}
  }
  const input={name:'demo',files:{'handler.js':'export const privateValue=17\n'}}
  const pin=repo=>({snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null})
  const repo=await call('owner','folder',input),owner=pin(repo)
  const guest=pin(await call('guest','folder',input)),viewer=pin(await call('viewer','folder',input))
  const stranger=pin(await call('stranger','folder',input))
  const issue={op:'issue',...owner,recipient:actors.guest,requestId:randomUUID(),allowFork:false,approved:true,
    notebook:{type:'handoff',version:2,...identity(repo),steps:[{id:'handler.js',line:1,caption:'Private note'}],
      context:{canvas:{marks:[],pins:[],layer:'[null,null]'}}}}
  const grant=async(overrides={})=>(await call('owner','walkthrough',{...issue,...overrides})).grant
  const view=await grant()
  assert.equal(view.allowLive,false)
  await call('owner','walkthrough',{...issue,allowLive:true},403)
  const denied=await connect('owner',view.id,owner,'Owner')
  assert.equal((await denied.close)[0],4403)
  const {id}=await grant({allowLive:true,requestId:randomUUID()})
  const read={op:'read',id,pin:guest}
  await call('guest','live',{...read,pin:owner},410)
  await call('guest','live',{...read,pin:{...guest,digest:'a'.repeat(64)}},409)
  await call('guest','live',{...read,pin:{...guest,commit:'b'.repeat(40)}},409)
  await call('guest','live',{...read,pin:pin(cache.remember(actors.guest,{...repo,access:'installation'}))},403)
  await call('stranger','live',{...read,pin:stranger},403)
  await call('guest','live',{...read,edit:stroke()},422)
  const outsider=await connect('stranger',id,stranger,'Anon')
  assert.equal((await outsider.close)[0],4403)
  const a=await connect('owner',id,owner,'River')
  assert.equal((await a.take('ready')).role,'owner')
  const b=await connect('guest',id,guest,'Brook')
  assert.equal((await b.take('ready')).role,'guest')
  assert.deepEqual((await a.take('peer')).peer,{role:'guest',name:'Brook'})
  assert.equal((await b.take('peer')).peer.name,'River')
  const size=rows.size
  a.send({type:'location',file:0,line:1})
  assert.deepEqual(await b.take('location'),{type:'location',file:0,line:1})
  for(const camera of [[30,-2,1.75],null]){
    a.send({type:'present',layer,camera})
    assert.deepEqual(await b.take('present'),{type:'present',layer,camera})
  }
  a.send({type:'pointer',layer,point:[31,79]})
  assert.deepEqual(await b.take('pointer'),{type:'pointer',layer,point:[31,79]})
  assert.equal(rows.size,size)
  const add=stroke()
  lostAck=true
  a.send({type:'edit',edit:add})
  assert.equal((await a.take('ack')).id,add.id)
  const snapshot=await b.take('board')
  assert.equal(snapshot.board.marks[0].author,'owner')
  assert.equal(snapshot.board.head,null)
  const first=move(add.id,1)
  const written=await call('guest','live',{...read,op:'write',edit:first})
  assert.equal(written.board.revision,2)
  assert.equal((await b.take('board')).board.revision,2)
  assert.equal((await call('guest','live',{...read,op:'write',edit:first})).board.revision,2)
  a.send({type:'edit',edit:move(add.id,1,2)})
  assert.equal((await a.take('ack')).issue,'conflict')
  const data=await call('guest','live',read)
  assert.equal(data.board.revision,2)
  for(const secret of ['River','Brook','privateValue','handler.js','Private note',owner.snapshotId,actors.owner,id])
    assert(!JSON.stringify([snapshot,data]).includes(secret))
  for(const row of rows.values())assert(!JSON.stringify(row).includes('Brook'))
  const third=await grant({allowLive:true,recipient:actors.viewer,requestId:randomUUID()})
  const readView={op:'read',id:third.id,pin:viewer}
  assert.equal((await call('viewer','live',readView)).canEdit,false)
  await call('viewer','live',{...readView,op:'write',edit:stroke()},403)
  const c=await connect('viewer',third.id,viewer,'Read')
  assert.equal((await c.take('ready')).canEdit,false)
  c.send({type:'edit',edit:stroke()})
  assert.equal((await c.close)[0],4403)
  await call('owner','walkthrough',{op:'revoke',id,approved:true})
  assert.equal((await a.close)[0],4403)
  assert.equal((await b.close)[0],4403)
  assert(!rows.get('walkthrough#'+id.replace('.','/')).live)
  await call('guest','live',read,403)
  raceRevoke=true
  await call('owner','live',{op:'write',id:third.id,pin:owner,edit:stroke()},403)
  assert(!rows.get('walkthrough#'+third.id.replace('.','/')).live)
})
