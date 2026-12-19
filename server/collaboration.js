import {WebSocketServer} from 'ws'
import {actor,hosted,permit,trusted} from './cloud.js'
import {authorizeOperation,recordOperation} from './governance.js'
import {liveGrant,onWalkthroughRevoked} from './walkthrough.js'
import {boardView,validEdit,validId,validLayer,validPoint} from './liveInk.js'
import {ApiError,requireValue} from './errors.js'

const alias=/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,19}$/u
const keys=(o,fields)=>o && typeof o==='object' && Object.keys(o).length===fields.length && fields.every(k=>Object.hasOwn(o,k))
const deny=()=>new ApiError('Live access unavailable. Check the invite and source.',403,'GRANT_DENIED')
const stale=()=>new ApiError('Reopen the matching source snapshot.',409,'STALE_REVISION')
const status=e=>[401,403,409,410].includes(e?.status)?4403:e?.status===429?4429:4500
const maxClients=24
function allow(key,max) {
  if(!permit('live:'+key,max))throw new ApiError('Live board busy. Retry in a minute.',429,'RATE_LIMIT',true)
}
function pinRepo(cache,user,pin) {
  if(!keys(pin,['snapshotId','revision','digest','commit']) || !validId(pin.snapshotId))throw stale()
  const repo=cache.get(user,{snapshotId:pin.snapshotId,revision:pin.revision})
  if(repo.access==='installation' || repo.connector==='github-app')throw deny()
  if(!repo.digest || pin.digest!==repo.digest || pin.commit!==(repo.commit??null))throw stale()
  return repo
}
function confirmEdit(user,edit) {
  requireValue(validEdit(edit),'Invalid live mark.')
  allow('edit:'+user,40)
  allow('edits',160)
}

// Presence is local to one service process. The expiring, versioned grant is
// authoritative for edits, so the board also works through HTTPS without WS.
// The room sees only an alias, role, coordinates and shared stroke geometry.
export function connectCollaboration(server,port,cache) {
  if(!hosted)throw deny()
  const ws=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false})
  const peers=new Set()
  let opening=0,closed=false
  function broadcast(id,board) {
    for(const p of peers) {
      if(p.id!==id || (p.latest && p.latest.revision>=board.revision))continue
      p.latest=board
      if(p.ready)p.send({type:'board',board:boardView(board,p.role)})
    }
  }
  async function sync(user,body,signal,policy) {
    const {op,id,pin,edit}=body
    const write=op==='write'
    requireValue((write || op==='read') && keys(body,write?['op','id','pin','edit']:['op','id','pin']),
      'Choose read or write for this shared layer.')
    allow('sync:'+user,50)
    if(write && policy?.role==='viewer')throw deny()
    if(write)confirmEdit(user,edit)
    const repo=pinRepo(cache,user,pin)
    // The HTTP route also applies the standard per-operation policy and audit.
    const {board,role,expiresAt,issue}=await liveGrant(user,id,repo,signal,{edit})
    if(signal?.aborted || expiresAt<=Date.now())throw deny()
    broadcast(id,board)
    return {role,expiresAt,canEdit:policy?.role!=='viewer',board:boardView(board,role),issue}
  }
  function attach(socket,user,req) {
    const abort=new AbortController()
    const {signal}=abort
    const p={user,send,leave,ready:false,latest:null}
    const joinTimer=setTimeout(()=>leave(4400),10_000)
    const duration=setTimeout(()=>leave(4410),30*60*1000)
    let checking=false,writing=false,waiting=false,joining=false
    let expires,beat,budget=0,start=0,last=0,authorizedUntil=0
    const available=()=>p.ready && Date.now()<Math.min(p.expiresAt,authorizedUntil)
    const neighbours=()=>[...peers].filter(q=>q!==p && q.id===p.id && q.ready)
    function send(packet) {
      if(!available())return leave(4403)
      if(socket.readyState!==1 || socket.bufferedAmount>160*1024)return leave(4500)
      socket.send(JSON.stringify(packet))
    }
    function leave(code=1000) {
      if(signal.aborted)return
      const wasReady=p.ready
      p.ready=false
      peers.delete(p)
      abort.abort()
      clearTimeout(expires);clearTimeout(joinTimer);clearTimeout(duration);clearInterval(beat)
      if(socket.readyState===1)socket.close(code)
      if(socket.readyState!==3)setTimeout(()=>socket.terminate(),1000).unref()
      if(wasReady)for(const q of neighbours())q.send({type:'peer',peer:null})
    }
    peers.add(p)
    socket.on('error',()=>leave(4400))
    socket.on('close',()=>leave())
    socket.on('pong',()=>{waiting=false})
    async function authorize(op) {
      if((await actor(req))!==user || !trusted(req,port) || signal.aborted)throw deny()
      const policy=await authorizeOperation(user,'/api/live',{op},signal)
      return {repo:pinRepo(cache,user,p.pin),policy}
    }
    async function heartbeat() {
      if(waiting || checking || !available())return leave(4410)
      waiting=checking=true
      socket.ping()
      try {
        const {repo}=await authorize('heartbeat')
        await liveGrant(user,p.id,repo,signal,{check:true})
        if(signal.aborted)return
        authorizedUntil=Date.now()+30_000
        send({type:'checked'})
      } catch(e){leave(status(e))}
      finally {checking=false}
    }
    async function join(message) {
      if(joining || !keys(message,['type','id','name','pin']) ||
        typeof message.name!=='string' || !alias.test(message.name))return leave(4400)
      joining=true
      p.id=message.id;p.pin=message.pin;p.name=message.name
      const {repo,policy}=await authorize('join')
      const {board,role,expiresAt}=await liveGrant(user,p.id,repo,signal)
      if(signal.aborted)return
      await recordOperation(user,'/api/live',{op:'join'},{status:'joined'},signal)
      if(signal.aborted || expiresAt<=Date.now())return leave(4403)
      clearTimeout(joinTimer)
      p.lines=Object.keys(repo.files).sort().map(id=>repo.files[id].split('\n').length)
      p.role=role;p.expiresAt=expiresAt
      authorizedUntil=Date.now()+30_000
      expires=setTimeout(()=>leave(4403),expiresAt-Date.now())
      beat=setInterval(heartbeat,20_000)
      for(const q of neighbours())if(q.role===role)q.leave(4409)
      if(!p.latest || p.latest.revision<board.revision)p.latest=board
      p.ready=true
      send({type:'ready',role,expiresAt,canEdit:policy?.role!=='viewer',board:boardView(p.latest,role)})
      for(const q of neighbours()) {
        q.send({type:'peer',peer:{role,name:p.name}})
        send({type:'peer',peer:{role:q.role,name:q.name}})
      }
    }
    async function write(edit) {
      if(writing)return leave(4400)
      writing=true
      try {
        confirmEdit(user,edit)
        const {repo,policy}=await authorize('write')
        if(policy?.role==='viewer')throw deny()
        const {board,issue}=await liveGrant(user,p.id,repo,signal,{edit})
        if(signal.aborted || !available())return leave(4403)
        await recordOperation(user,'/api/live',{op:'write'},{status:issue?'rejected':'accepted'},signal)
        if(signal.aborted || !available())return leave(4403)
        broadcast(p.id,board)
        // Always ACK the exact operation, even if it was already applied and
        // the board broadcast had nothing new to send.
        send({type:'ack',id:edit.id,issue,revision:board.revision})
      } finally {writing=false}
    }
    socket.on('message',async(data,binary)=>{
      if(signal.aborted)return
      const now=Date.now()
      if(now-start>=1000){start=now;budget=0}
      if(binary || ++budget>32)return leave(4400)
      try {
        const m=JSON.parse(data.toString())
        if(!p.ready)return m?.type==='join'?await join(m):leave(4400)
        if(!available())return leave(4403)
        if(m?.type==='edit' && keys(m,['type','edit']) && validEdit(m.edit))return await write(m.edit)
        // An explicit location invitation resolves independently on both pinned snapshots.
        if(m?.type==='location'){
          if(!keys(m,['type','file','line']) || !Number.isSafeInteger(m.file) || m.file<0 ||
            m.file>=p.lines.length || !Number.isSafeInteger(m.line) ||
            m.line<1 || m.line>p.lines[m.file])return leave(4400)
          for(const q of neighbours())q.send(m)
          return
        }
        // Ephemeral camera offers contain only a layout fingerprint and map coordinates.
        if(m?.type==='present') {
          if(!keys(m,['type','camera','layer']) || !validLayer(m.layer))return leave(4400)
          const c=m.camera
          if(c!==null && (!Array.isArray(c) || c.length!==3 ||
            !c.every(Number.isFinite) || Math.abs(c[0])>200000 || Math.abs(c[1])>200000 ||
            c[2]<.001 || c[2]>16))return leave(4400)
          for(const q of neighbours())q.send(m)
          return
        }
        if(m?.type!=='pointer' || !keys(m,['type','point','layer']) || !validLayer(m.layer) ||
          (m.point!==null && !validPoint(m.point)))return leave(4400)
        if(m.point!==null && now-last<50)return
        last=now
        for(const q of neighbours())q.send({type:'pointer',point:m.point,layer:m.layer})
      } catch(e) {leave(e instanceof SyntaxError?4400:status(e))}
    })
  }
  async function upgrade(req,socket,head) {
    // The voice handler owns only /voice, and may be disabled entirely.
    if(req.url==='/voice' && server.listenerCount('upgrade')>1)return
    socket.on('error',()=>socket.destroy())
    if(closed || req.url!=='/collaboration' || !req.headers.origin || !trusted(req,port) ||
      opening+ws.clients.size>=maxClients || !permit('live:connect',100))return socket.destroy()
    opening++
    const timeout=setTimeout(()=>socket.destroy(),8000)
    try {
      const user=await actor(req)
      if(closed || !user || socket.destroyed || !permit('live:join:'+user,12) ||
        [...peers].filter(q=>q.user===user).length>=3)return socket.destroy()
      ws.handleUpgrade(req,socket,head,client=>attach(client,user,req))
    } catch {socket.destroy()}
    finally {opening--;clearTimeout(timeout)}
  }
  const unsubscribe=onWalkthroughRevoked(id=>{
    for(const p of peers)if(p.id===id)p.leave(4403)
  })
  function disconnect(user) {
    for(const p of peers)if(p.user===user || (typeof p.id==='string' && p.id.startsWith(user+'.')))p.leave(4403)
  }
  function close() {
    if(closed)return
    closed=true
    unsubscribe()
    server.off('upgrade',upgrade)
    for(const p of peers)p.leave(1001)
    ws.close()
  }
  server.on('upgrade',upgrade)
  server.once('close',close)
  return {disconnect,close,sync}
}
