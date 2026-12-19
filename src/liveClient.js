// One in-memory client per mounted snapshot. No URL credentials, local cache,
// automatic reconnect, or replay of a draft without explicit confirmation.
export const initialLive=()=>({phase:'idle',board:null,role:null,peer:null,pointer:null,offer:null,location:null,
  pending:null,issue:null,busy:false,note:'',expiresAt:0,canEdit:false})

function openSocket() {
  if(location.protocol!=='https:')throw Error('HTTPS required')
  return new WebSocket('wss://'+location.host+'/collaboration')
}

export function liveClient(repo,post,notify,connect=openSocket) {
  const pin={snapshotId:repo.snapshotId,revision:repo.revision,digest:repo.digest,commit:repo.commit??null}
  let state=initialLive(),socket,controller,generation=0,id,name,privateOnly=false
  let expiry,watchdog,refresh,cursor,timeout,last=0,verifiedUntil=0
  function update(delta) {
    state={...state,...delta}
    notify(state,Object.keys(delta).length===1 && Object.hasOwn(delta,'pointer'))
  }
  function end() {
    generation++
    clearTimeout(expiry);clearTimeout(watchdog);clearTimeout(cursor);clearTimeout(timeout);clearTimeout(refresh)
    controller?.abort();controller=null
    socket?.close();socket=null
  }
  function stop(reset=true) {
    end()
    id=name=null
    if(reset)update(initialLive())
  }
  function denied(note='Access ended. Check the live grant and re-open the matching snapshot.') {
    stop(false)
    update({...initialLive(),note,phase:'denied'})
  }
  function offline(note='Connection lost. Rejoin to check the latest shared layer.') {
    end()
    const {pending,expiresAt,board,canEdit,role}=state
    if(expiresAt && expiresAt<=Date.now())return denied()
    // A disconnected editor may draft one move against already-visible ink.
    // Bound it to the last access check. Never re-open an expired layer, keep
    // cursors offline or send a draft before rejoining and confirming.
    const remaining=Math.min(verifiedUntil,expiresAt)-Date.now()
    const draftable=canEdit && !pending && board?.marks.length && remaining>0
    update({...initialLive(),phase:'offline',note,pending,expiresAt,
      ...(draftable?{board,canEdit,role}:{})})
    if(draftable)watchdog=setTimeout(()=>update({board:null,canEdit:false,role:null}),remaining)
    if(expiresAt)expiry=setTimeout(()=>denied(),Math.max(0,expiresAt-Date.now()))
  }
  function alive() {
    verifiedUntil=Date.now()+30_000
    clearTimeout(watchdog)
    watchdog=setTimeout(()=>offline(),32_000)
  }
  function receive(board,delta={}) {
    if(!board || board.revision<(state.board?.revision??0))return
    let {pending,issue}=state
    if(pending) {
      const {edit}=pending
      if(board.head?.id===edit.id && board.head.seq===edit.seq) {
        pending=null;issue=null
      } else if(edit.seq!==(board.head?.seq||0)+1 || (edit.target &&
        !board.marks.some(m=>m.id===edit.target && m.version===edit.base)))issue='conflict'
    }
    update({board,pending,issue,...delta})
  }
  function ready({board,role,expiresAt,canEdit,issue},phase) {
    if(expiresAt<=Date.now())return denied()
    clearTimeout(timeout);clearTimeout(expiry)
    expiry=setTimeout(()=>denied(),expiresAt-Date.now())
    alive()
    receive(board,{phase,role,expiresAt,canEdit:canEdit===true,busy:false,note:'',...(issue?{issue}:{})})
  }
  async function sync(edit) {
    const turn=generation
    clearTimeout(refresh)
    update({busy:true})
    try {
      const body={id,pin,...(edit?{op:'write',edit}:{op:'read'})}
      const result=await post('live',body,controller.signal)
      if(turn!==generation)return
      ready(result,'sync')
      if(turn===generation)refresh=setTimeout(()=>sync(),20_000)
    } catch(e) {
      if(turn!==generation)return
      if([401,403,409,410].includes(e.status))return denied()
      offline(e.status===429?'Board busy. Retry in a minute.':'Sync unavailable. Your personal map still works.')
    }
  }
  function packet(m) {
    if(m.type==='ready')return ready(m,'live')
    if(m.type==='checked')return alive()
    if(m.type==='peer')return update({peer:m.peer,pointer:null,offer:null,location:null})
    if(m.type==='location')return update({location:m})
    if(m.type==='present')return update({offer:m.camera?m:null})
    if(m.type==='pointer') {
      clearTimeout(cursor)
      update({pointer:m.point?m:null})
      if(m.point)cursor=setTimeout(()=>update({pointer:null}),2200)
    }
    if(m.type==='board')receive(m.board)
    if(m.type==='ack' && state.busy) {
      if(state.pending && state.pending.edit.id!==m.id)return
      clearTimeout(timeout)
      update({busy:false,issue:m.issue||state.issue})
    }
  }
  function send(m) {
    try {
      if(socket?.readyState!==1 || socket.bufferedAmount>16_384)return offline()
      socket.send(JSON.stringify(m))
    } catch {offline()}
  }
  function resume(manual=false) {
    if(!id)return
    end()
    const turn=generation
    update({phase:'connecting',board:null,busy:true,issue:null,peer:null,pointer:null,note:''})
    timeout=setTimeout(()=>offline('Join timed out. Try periodic sync instead.'),12_000)
    if(manual || privateOnly) {
      // Once ink-only sync is selected, a reconnect must not send a nickname.
      privateOnly=true
      controller=new AbortController()
      return sync()
    }
    try {socket=connect()}catch {return offline('Live cursors unavailable. Try periodic sync instead.')}
    socket.onopen=()=>{if(turn===generation)send({type:'join',id,name,pin})}
    socket.onmessage=e=>{
      if(turn!==generation)return
      try {packet(JSON.parse(e.data))}catch {offline('Unable to read this shared layer.')}
    }
    socket.onclose=e=>{
      if(turn!==generation)return
      if(e.code===4403)return denied()
      if(e.code===4400)return denied('Join rejected. Check the display name and walkthrough code.')
      if(e.code===4409)return denied('The live board moved to another tab.')
      if(e.code===4429)return offline('Board busy. Retry in a minute.')
      offline(state.phase==='connecting'?'Live connection unavailable. Use periodic sync without cursors.':undefined)
    }
  }
  function join(code,alias,manual=false) {
    stop()
    privateOnly=manual
    id=code.trim();name=manual?'':alias.trim()
    resume(manual)
  }
  function publish(pending) {
    if(!state.canEdit || !state.board || state.busy)return
    if(state.phase==='offline') {
      const {edit}=pending
      if(edit.kind!=='move' || !pending.preview || Date.now()>=Math.min(verifiedUntil,state.expiresAt) ||
        !state.board.marks.some(m=>m.id===edit.target && m.layer===edit.layer && m.version===edit.base))return
      return update({pending,issue:null})
    }
    update({pending,busy:true,issue:null})
    if(state.phase==='sync')return sync(pending.edit)
    timeout=setTimeout(()=>offline('Edit not confirmed. Reconnect before retrying.'),18_000)
    send({type:'edit',edit:pending.edit})
  }
  function submit(action,preview) {
    if(!state.board || state.pending)return
    const edit={...action,id:crypto.randomUUID(),seq:(state.board.head?.seq||0)+1}
    publish({edit,preview})
  }
  function retry(copy=false) {
    const pending=state.pending
    if(!pending || state.busy || !state.board || !state.canEdit || state.phase==='offline')return
    if(!copy)return state.issue?undefined:publish(pending)
    if(!pending.preview)return
    update({pending:null,issue:null})
    submit({kind:'add',points:pending.preview,layer:pending.edit.layer},pending.preview)
  }
  function pointer(layer,point) {
    if(state.phase!=='live' || !state.peer || !layer)return
    const now=Date.now()
    if(point && now-last<75)return
    last=now
    send({type:'pointer',layer,point})
  }
  function present(layer,camera) {
    if(state.phase==='live' && state.peer && layer)send({type:'present',layer,camera})
  }
  function inviteTo(file,line){
    if(state.phase==='live'&&state.peer)send({type:'location',file,line})
  }
  return {inviteTo,dismiss:()=>update({location:null}),present,join,resume,stop,submit,retry,pointer,refresh:()=>{if(state.phase==='sync'&&!state.busy)sync()},
    discard:()=>{if(!state.busy)update({pending:null,issue:null})}}
}
