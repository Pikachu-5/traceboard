import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {UsersRound,Pencil,Move,Eraser,Undo2,RefreshCw} from 'lucide-react'
import {initialLive,liveClient} from './liveClient.js'
import './liveBoard.css'
import WalkthroughAccess from './WalkthroughAccess.jsx'
import {identity} from './evidence.js'

const colors={owner:'#99dfca',guest:'#ff9978'}
const roles={owner:'Owner',guest:'Guest'}
const issues={conflict:'Someone changed this stroke. The server version is still on the map.',
  full:'The shared board is full. Erase a stroke you own or use a new grant.',
  bounds:'That move would leave the map.',forbidden:'Only the author can erase shared ink.'}

// A camera-independent layout fingerprint prevents marks landing on different
// files after a view, focus or pin change. Never send the paths to the room.
function useLayer(enabled,graph,mode) {
  const [result,set]=useState({})
  const key=useMemo(()=>enabled && graph ? JSON.stringify([mode,
    graph.nodes.map(n=>[n.id,n.x,n.y,n.width,n.height])]) : null,[enabled,graph,mode])
  useEffect(()=>{
    if(!key || !crypto.subtle)return
    let mounted=true
    crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)).then(bytes=>{
      if(mounted)set({key,id:[...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('')})
    }).catch(()=>{if(mounted)set({})})
    return ()=>{mounted=false}
  },[key])
  return result.key===key?result.id:null
}

// High-frequency previews update one SVG group, not the graph and inspector.
function frames() {
  const subs=new Set()
  let value={pointer:null,preview:null}
  return {get:()=>value,subscribe:fn=>{subs.add(fn);return ()=>subs.delete(fn)},
    set(part){value={...value,...part};for(const fn of subs)fn()}}
}
const moved=(points,dx,dy)=>points.map(([x,y])=>[x+dx,y+dy])
const toPoint=values=>values.map(Math.round)
function sample(d,p) {
  if(d.target) {
    d.dx=p[0]-d.start[0];d.dy=p[1]-d.start[1]
    return moved(d.target.points,d.dx,d.dy)
  }
  if(d.points.at(-1).every((v,i)=>p[i]===v))return d.points
  if(d.points.length>=96)d.points=d.points.filter((_,i)=>i%2===0)
  d.points.push(p)
  return d.points
}

export function useLiveBoard({repo,post,graph,mode,point,onUse,view,set,overview,cursor,open}) {
  const enabled=!!(repo.hosted && !repo.capabilities?.judgeGuest && repo.snapshotId && repo.digest && repo.access!=='installation' && repo.connector!=='github-app')
  const [state,setState]=useState(initialLive),[tool,setTool]=useState('')
  const [notice,tell]=useState(''),gesture=useRef(null)
  const stream=useMemo(frames,[repo.snapshotId])
  const client=useMemo(()=>liveClient(repo,post,(s,frame)=>{
    stream.set({pointer:s.pointer})
    if(!frame)setState(s)
  }),[repo.snapshotId,post,stream])
  const layer=useLayer(enabled && !!state.board,graph,mode)
  const marks=useMemo(()=>state.board?.marks.filter(m=>m.layer===layer)||[],[state.board,layer])
  const [sharing,share]=useState(false),[following,follow]=useState(false)
  const files=useMemo(()=>state.board?Object.keys(repo.files).sort():[],[repo.files,!!state.board])
  const invited=files[state.location?.file]
  function jump(){
    follow(false);reset();onUse()
    open(invited,state.location.line)
    client.dismiss()
  }
  function invite(){
    client.inviteTo(files.indexOf(cursor.id),cursor.line||1)
    tell('Sent a source location to '+state.peer.name+'.')
  }
  const offer=state.offer
  const matching=!!layer && layer===offer?.layer
  const pose=useRef()
  pose.current=[view.x,view.y,view.k]
  useEffect(()=>{
    if(!state.peer){share(false);follow(false)}
  },[state.peer])
  useEffect(()=>{
    if(!sharing || !layer || !state.peer)return
    let last=''
    const publish=()=>{
      const key=pose.current.join(',')
      if(key!==last){client.present(layer,pose.current);last=key}
    }
    publish()
    const timer=setInterval(publish,100)
    return ()=>{clearInterval(timer);client.present(layer,null)}
  },[sharing,layer,client,state.peer])
  useEffect(()=>{
    if(!matching){follow(false);return}
    if(!following)return
    const [x,y,k]=offer.camera
    set({x,y,k})
  },[matching,following,offer])
  function cancel() {
    gesture.current=null
    stream.set({preview:null})
  }
  function reset() {cancel();setTool('');tell('')}
  useEffect(()=>{
    setState(initialLive())
    return ()=>client.stop(false)
  },[client])
  useEffect(()=>reset(),[layer,state.phase])
  useEffect(()=>{
    if(!state.pending)return
    function warn(e){e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[state.pending])
  function choose(next) {
    follow(false);reset();onUse()
    if(tool!==next)setTool(next)
  }
  function start(e) {
    if(!tool || e.button!==0)return false
    if(gesture.current || !layer || !state.canEdit || state.pending || state.busy)return true
    e.preventDefault()
    tell('')
    const target=tool==='add'?null:marks.find(m=>m.id===e.target.dataset.liveId)
    if(tool!=='add' && !target){tell('Touch a shared stroke.');return true}
    if(tool==='erase' && target.author!==state.role){tell('Only the author can erase shared ink.');return true}
    const p=toPoint(point(e))
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current={pointer:e.pointerId,layer,target,start:p,points:[p],kind:tool}
    return true
  }
  function move(e) {
    if(!gesture.current && (state.phase!=='live' || !state.peer))return false
    const p=toPoint(point(e))
    client.pointer(layer,p)
    const d=gesture.current
    if(!d || d.pointer!==e.pointerId)return false
    if(d.kind!=='erase')stream.set({preview:{layer:d.layer,points:sample(d,p)}})
    return true
  }
  function up(e) {
    const d=gesture.current
    if(!d || d.pointer!==e.pointerId)return false
    cancel()
    if(e.type==='pointercancel' || d.layer!==layer)return true
    const {target,kind}=d
    if(kind==='erase')client.submit({kind,layer,target:target.id,base:target.version})
    else {
      const points=sample(d,toPoint(point(e)))
      if(kind==='move' && (d.dx||d.dy))
        client.submit({kind,layer,target:target.id,base:target.version,dx:d.dx,dy:d.dy},points)
      if(kind==='add' && points.length>=2)client.submit({kind,layer,points},points)
    }
    return true
  }
  function undo() {
    const action=state.board?.head?.undo
    if(!action || action.layer!==layer)return
    const mark=marks.find(m=>m.id===action.target)
    const preview=action.kind==='move' && mark?moved(mark.points,action.dx,action.dy):action.points
    client.submit(action,preview)
  }
  return {cursor,invited,jump,invite,repo,post,overview,matching,following,sharing,detach:()=>follow(false),
    present:()=>{follow(false);share(!sharing)},
    track:()=>{if(!following){reset();onUse();share(false)}follow(!following)},
    enabled,state,tool,client,layer,marks,stream,notice,choose,reset,undo,start,move,up,
    cancel,leave:()=>client.pointer(layer,null),snapshotId:repo.snapshotId}
}

export function LiveJoin({live}) {
  const dialog=useRef(null),code=useRef(null)
  const [inkOnly,setInkOnly]=useState(false),[note,report]=useState('')
  const {enabled,state,snapshotId,client}=live
  const available=enabled && ['idle','denied'].includes(state.phase)
  useEffect(()=>{
    if(!available)return
    function invite(e) {
      if(e.detail?.snapshotId!==snapshotId || !dialog.current)return
      code.current.value=e.detail.code
      code.current.focus()
      dialog.current.showModal()
    }
    window.addEventListener('traceboard-live',invite)
    return ()=>window.removeEventListener('traceboard-live',invite)
  },[available,snapshotId])
  if(!available)return null
  return <>
    <button aria-label="Live board" title="Invite or join a teammate" onClick={()=>dialog.current.showModal()}><UsersRound/>Live board</button>
    <dialog className="live-join" ref={dialog} aria-labelledby="live-title">
      <h2 id="live-title">Live board</h2>
      <p>Open the same repository revision in both accounts. Exchange member IDs privately, then join with the same code.</p>
      <WalkthroughAccess repo={live.repo} post={live.post} boardOnly report={report}
        preview={{type:'handoff',version:2,...identity(live.repo),brief:{title:'Live board'},steps:[]}}/>
      <p role="status">{note}</p>
      <form onSubmit={e=>{
        e.preventDefault()
        const data=new FormData(e.currentTarget)
        dialog.current.close()
        client.join(data.get('invite'),data.get('alias'),data.has('sync'))
      }}>
        <strong>Join a live board</strong>
        <label>Walkthrough code<input ref={code} required name="invite" maxLength={73} minLength={73} autoComplete="off" spellCheck={false}/></label>
        {!inkOnly && <label>Display name<input name="alias" required maxLength={20} autoComplete="off"
          pattern="[\p{L}\p{N}][\p{L}\p{N} _\-]{0,19}" title="Start with a letter or number. Up to 20 letters, spaces, numbers, hyphens or underscores."/></label>}
        <p>Live cursors share your name and pointer while connected. Present also shares pan and zoom until stopped. Shared strokes last until revocation or expiry. Your source, personal drawings and selections stay private unless you send a source location.</p>
        <label className="live-option"><input type="checkbox" name="sync" checked={inkOnly} onChange={e=>setInkOnly(e.target.checked)}/>Sync ink only, without my name or cursor</label>
        <div><button type="button" onClick={()=>dialog.current.close()}>Cancel</button>
          <button className="primary" type="submit">Join board</button></div>
      </form>
    </dialog>
  </>
}

export function LiveStatus({live}) {
  const {state:s,enabled,client,layer,marks,tool,choose,notice,undo}=live
  if(!enabled || s.phase==='idle')return null
  const offline=s.phase==='offline'
  const disabled=!layer || !s.canEdit || s.busy || !!s.pending
  const leave=()=>{
    if(!s.pending || confirm('Discard the unconfirmed change on this device and leave? An accepted edit may already be on the board.'))client.stop()
  }
  return <div className="live-strip" aria-label="Shared board" role="group">
    {s.phase==='connecting' && <span role="status">Checking live access…</span>}
    {s.note && <span role="status">{s.note}</span>}
    {offline && <>
      <button onClick={()=>client.resume()}>Reconnect</button>
      <button onClick={()=>client.resume(true)}>Sync ink only</button>
    </>}
    {s.board && <>
      <span className="live-name" style={{color:colors[s.role]}} title={'Access ends '+new Date(s.expiresAt).toLocaleString()}>
        {roles[s.role]} · you</span>
      {s.phase==='live' ? <span className="live-name" role="status" style={{color:colors[s.peer?.role]}}>
        {s.peer ? s.peer.name+' · '+roles[s.peer.role] : 'Waiting for teammate'}
      </span> : offline ? <small>Last synced ink. Draft one move before reconnecting.</small> :
        <button disabled={s.busy} onClick={client.refresh} title="Refresh ink now. Automatic sync every 20 seconds."><RefreshCw/>Ink sync</button>}
      {s.peer && <>
        {live.cursor.id&&<button onClick={live.invite} title={live.cursor.id+':'+(live.cursor.line||1)}>Send location</button>}
        {live.invited&&<span className="live-invite" role="status">
          <button onClick={live.jump} title={live.invited}>Open {live.invited.split('/').at(-1)}:{s.location.line}</button>
          <button onClick={client.dismiss}>Dismiss</button>
        </span>}
        <button disabled={!layer&&!live.sharing} aria-pressed={live.sharing} onClick={live.present}>{live.sharing?'Stop presenting':'Present'}</button>
        {s.offer && (live.matching?
          <button aria-pressed={live.following} onClick={live.track}>{live.following?'Stop following':'Follow '+s.peer.name}</button>:
          <small>Different layout. Both return to overview with matching pins.</small>)}
      </>}
      <button onClick={()=>{live.detach();live.overview()}}>Shared overview</button>
      <small title="Only identical map layouts share a layer. Match the view, focus and pins.">
        r{s.board.revision} · {marks.length} here{s.board.marks.length>marks.length?' · '+(s.board.marks.length-marks.length)+' on other layouts':''}
      </small>
      {offline ? <button disabled={disabled || !marks.length} onClick={()=>choose('move')} aria-pressed={tool==='move'}>
        <Move/>Draft move</button> : s.canEdit ? <>
        {[['add','Shared pen',Pencil],['move','Move ink',Move],['erase','Erase mine',Eraser]].map(([key,label,Icon])=>
          <button key={key} disabled={disabled} onClick={()=>choose(key)} aria-pressed={tool===key}><Icon/>{label}</button>)}
        <button title="Reverse your last change on this layout" disabled={disabled || s.board.head?.undo?.layer!==layer} onClick={undo}><Undo2/>Undo mine</button>
      </> : <small>View only</small>}
    </>}
    <button className="live-leave" onClick={leave}>{s.phase==='denied'?'Dismiss':s.phase==='connecting'?'Cancel':'Leave'}</button>
    {notice && <span role="status">{notice}</span>}
    {s.pending && <div className="live-recovery" role="status">
      {offline?'1 unsynced change on this device. Reconnect to review it.':s.busy?'Checking your change…':
        issues[s.issue]||'1 unsynced change. Review the dotted preview.'}
      {offline && <button onClick={client.discard}>Discard draft</button>}
      {!offline && !s.busy && s.board && <>
        {s.canEdit && !s.issue && <button onClick={()=>client.retry()}>Retry change</button>}
        {s.canEdit && s.issue==='conflict' && s.pending.preview &&
          <button onClick={()=>client.retry(true)}>Add mine separately</button>}
        <button onClick={client.discard}>{s.issue==='conflict'?'Keep server version':'Discard draft'}</button>
      </>}
    </div>}
  </div>
}

export function LiveOverlay({live,scale}) {
  const {stream,layer,state:s,tool,marks}=live
  const {pointer,preview}=useSyncExternalStore(stream.subscribe,stream.get,stream.get)
  if(!s.board || !layer)return null
  const remote=s.peer && pointer?.layer===layer && pointer.point
  const ink=preview?.layer===layer?preview.points:s.pending?.edit.layer===layer?s.pending.preview:null
  const name=s.peer && s.peer.name+' · '+roles[s.peer.role]
  const width=name?Math.max(90,name.length*8+16):90
  const hit=tool==='move'||tool==='erase'
  return <g className="live-overlay" pointerEvents="none" aria-hidden="true" fill="none" strokeLinejoin="round" strokeLinecap="round">
    {marks.map(m=><g key={m.id}>
      <polyline points={m.points.join(' ')} stroke={colors[m.author]} strokeWidth={3} vectorEffect="non-scaling-stroke"/>
      {hit && <polyline data-live-id={m.id} points={m.points.join(' ')} stroke="transparent" strokeWidth={18}
        vectorEffect="non-scaling-stroke" pointerEvents="stroke" cursor={tool==='move'?'move':'pointer'}/>}
    </g>)}
    {ink && <polyline points={ink.join(' ')} stroke={colors[s.role]} strokeDasharray="4 5" strokeWidth={3} vectorEffect="non-scaling-stroke"/>}
    {remote && <g transform={'translate('+remote.join(' ')+') scale('+(1/scale)+')'} fill={colors[s.peer.role]}>
      <path d="M0 0 L5 20 L10 13 L18 11 Z" stroke="#fff" strokeWidth="1.5"/>
      <rect x="10" y="16" width={width} height="23" rx="6"/>
      <text x="18" y="32" textAnchor="start" fontSize="12" fontWeight="600" fill="#23182b">{name}</text>
    </g>}
  </g>
}
