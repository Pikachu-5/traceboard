import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {liveClient} from '../src/liveClient.js'
import {applyEdit,boardView,emptyBoard} from '../server/liveInk.js'

const id=randomUUID()+'.'+randomUUID()
const repo={snapshotId:randomUUID(),revision:'123',digest:'f'.repeat(64),files:{'private.js':'private source'}}
const layer='a'.repeat(64),points=[[1,2],[3,4]]
const ready=board=>({type:'ready',expiresAt:Date.now()+60_000,role:'owner',canEdit:true,
  board:board||{revision:0,marks:[],head:null}})
function fixture(t,post) {
  let state,socket
  const packets=[]
  const client=liveClient(repo,post,next=>state=next,()=>{
    socket={readyState:1,bufferedAmount:0,send:text=>packets.push(JSON.parse(text)),close:()=>{}}
    return socket
  })
  t.after(()=>client.stop())
  return {client,packets,state:()=>state,open:()=>socket.onopen(),close:code=>socket.onclose({code}),
    receive:m=>socket.onmessage({data:JSON.stringify(m)})}
}

test('reconnect keeps an unsynced change in memory without automatic replay; ACL denial clears it',t=>{
  const f=fixture(t)
  f.client.join(id,'Member');f.open();f.receive(ready())
  assert(!JSON.stringify(f.packets).includes('private'))
  f.client.submit({kind:'add',layer,points},points)
  const edit=f.packets.at(-1).edit
  f.close(1006)
  assert.equal(f.state().board,null)
  assert.deepEqual(f.state().pending.edit,edit)
  f.client.resume();f.open();f.receive(ready())
  assert.equal(f.packets.filter(m=>m.type==='edit').length,1)
  f.client.retry()
  assert.deepEqual(f.packets.at(-1).edit,edit)
  f.close(4403)
  assert.equal(f.state().pending,null)
  assert.equal(f.state().phase,'denied')
})

test('stale move can only be duplicated as a new stroke, not overwrite the accepted position',t=>{
  const f=fixture(t),target=randomUUID()
  f.client.join(id,'Member');f.open()
  f.receive(ready({revision:1,marks:[{id:target,version:1}],head:null}))
  f.client.submit({kind:'move',target,layer,base:1,dx:4,dy:4},points)
  f.close(1006)
  f.client.resume();f.open();f.receive(ready({revision:2,marks:[{id:target,version:2}],head:null}))
  assert.equal(f.state().issue,'conflict')
  f.client.retry(true)
  const edit=f.packets.at(-1).edit
  assert.equal(edit.kind,'add')
  assert.notEqual(edit.id,target)
  assert.deepEqual(edit.points,points)
  f.close(1006)
  f.client.resume();f.open();f.receive(ready({revision:3,marks:[],head:{seq:edit.seq,id:edit.id}}))
  assert.equal(f.state().pending,null,'lost ACK recovered from the server head')
})

test('HTTPS sync sends neither nickname nor pointer and enforces a read-only participant',async t=>{
  const calls=[]
  const f=fixture(t,async(action,body)=>{
    calls.push({action,body})
    return {...ready(),canEdit:false}
  })
  f.client.join(id,'NeverSent',true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.state().phase,'sync')
  f.client.pointer(layer,[1,2])
  f.client.submit({kind:'add',layer,points},points)
  assert.equal(calls.length,1)
  assert.deepEqual(Object.keys(calls[0].body).sort(),['id','op','pin'])
  assert(!JSON.stringify(calls).includes('NeverSent'))
  assert.equal(f.packets.length,0)
  await f.client.resume()
  assert.equal(f.state().phase,'sync','reconnect must not turn on a cursor without consent')
  assert.equal(calls.length,2)
  assert.equal(f.packets.length,0)
})


test('two disconnected editors move the same mark, then recheck and keep both positions without silent overwrite',t=>{
  const a=fixture(t),b=fixture(t),target=randomUUID()
  let board=applyEdit(emptyBoard(),'owner',{kind:'add',id:target,seq:1,layer,points}).board
  const owner=[[11,2],[13,4]],guest=[[1,22],[3,24]]
  function rejoin(f,role) {
    f.client.resume();f.open()
    f.receive({...ready(boardView(board,role)),role})
  }
  function commit(f,role) {
    const edit=f.packets.at(-1).edit
    board=applyEdit(board,role,edit).board
    f.receive({type:'board',board:boardView(board,role)})
    f.receive({type:'ack',id:edit.id,revision:board.revision})
    assert.equal(f.state().pending,null)
  }
  for(const [f,role,dx,dy,preview] of [[a,'owner',10,0,owner],[b,'guest',0,20,guest]]) {
    f.client.join(id,role);f.open()
    f.receive({...ready(boardView(board,role)),role})
    f.close(1006)
    f.client.submit({kind:'move',target,layer,base:1,dx,dy},preview)
    assert.deepEqual(f.state().pending?.preview,preview)
    assert.equal(f.state().busy,false)
    f.client.retry();f.client.retry(true)
    assert.equal(f.packets.length,1,'offline changes must never be sent')
  }
  rejoin(a,'owner')
  assert.equal(a.packets.length,2,'no auto-submit after reconnect')
  assert.equal(a.state().issue,null)
  a.client.retry();commit(a,'owner')
  rejoin(b,'guest')
  assert.equal(b.state().issue,'conflict')
  b.client.retry()
  assert.equal(b.packets.length,2,'stale move is not submitted')
  b.client.retry(true);commit(b,'guest')
  const digest=JSON.stringify(board.marks)
  assert.deepEqual(board.marks.map(m=>[m.author,m.points]),[['owner',owner],['guest',guest]])
  assert.equal(board.marks[0].id,target)
  for(const [f,role] of [[a,'owner'],[b,'guest']]) {
    f.close(1006);rejoin(f,role)
    assert.equal(JSON.stringify(f.state().board.marks),digest)
    assert.equal(f.state().pending,null)
  }
})

test('offline move is time-bounded, never enabled for viewers and cleared on revoked access',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const target=randomUUID()
  const move={kind:'move',target,layer,base:1,dx:4,dy:4}
  function disconnected(canEdit) {
    const f=fixture(t)
    f.client.join(id,'Member');f.open()
    f.receive({...ready({revision:1,marks:[{id:target,version:1,layer,points}],head:null}),canEdit})
    f.close(1006)
    return f
  }
  const viewer=disconnected(false)
  viewer.client.submit(move,points)
  assert.equal(viewer.state().pending,null)
  assert.equal(viewer.state().board,null)
  const a=disconnected(true),b=disconnected(true)
  a.client.submit(move,points)
  assert.equal(a.state().pending?.edit.kind,'move')
  t.mock.timers.tick(30_001)
  assert.equal(a.state().board,null)
  assert.equal(a.state().pending?.edit.kind,'move','unconfirmed local move kept until grant expiry')
  b.client.submit(move,points)
  assert.equal(b.state().pending,null)
  a.client.resume();a.open();a.close(4403)
  assert.equal(a.state().pending,null)
  assert.equal(a.state().board,null)
  assert.equal(a.state().phase,'denied')
})


test('Q07: disconnect after each add, move, undo and erase; retries preserve one board digest per write',t=>{
  const f=fixture(t)
  let board=emptyBoard()
  const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
  f.client.join(id,'Member');f.open();f.receive(ready(boardView(board,'owner')))
  for(const kind of ['add','move','undo','erase','undo']) {
    const mark=board.marks[0]
    const action=kind==='add'?{kind,layer,points}:kind==='undo'?board.heads.owner.undo:
      {kind,layer,target:mark.id,base:mark.version,...(kind==='move'?{dx:2,dy:-1}:{})}
    f.client.submit(action,action.points)
    const edit=f.packets.at(-1).edit
    const updated=applyEdit(board,'owner',edit)
    assert.equal(updated.board.revision,board.revision+1)
    board=updated.board
    const saved=boardView(board,'owner')
    const expected=digest(saved)
    // Alternate a completed acknowledgement with losing the connection
    // immediately after the server write but before either response.
    if(board.revision%2) {
      f.receive({type:'board',board:saved})
      f.receive({type:'ack',id:edit.id,revision:board.revision})
    }
    f.close(1006)
    const repeated=applyEdit(board,'owner',edit)
    assert.equal(repeated.replay,true)
    assert.equal(digest(boardView(repeated.board,'owner')),expected)
    f.client.resume();f.open()
    f.receive(ready(structuredClone(saved)))
    assert.equal(f.state().pending,null)
    assert.equal(digest(f.state().board),expected)
    assert.equal(f.packets.filter(m=>m.type==='edit').length,board.revision)
  }
  assert.deepEqual(board.marks.map(m=>m.points),[points])
})

test('switching to ink-only after a disconnect never restores cursor sharing implicitly',async t=>{
  let calls=0
  const f=fixture(t,async()=>{calls++;return ready()})
  f.client.join(id,'Member');f.open();f.receive(ready());f.close(1006)
  await f.client.resume(true)
  assert.equal(f.state().phase,'sync')
  await f.client.resume()
  assert.equal(f.state().phase,'sync')
  assert.equal(calls,2)
  assert.equal(f.packets.length,1)
})
