import React,{useState,useEffect,useMemo,useRef} from 'react'
import {Mic,MicOff,Square,VolumeX,RotateCcw,MessageSquarePlus} from 'lucide-react'
import {leaf,supports} from './workspace.js'
import {evidence,sensitive} from './investigation.js'
import {voiceSession,voiceQuestionQueue} from './voiceSession.js'
import worklet from './voiceCapture.js?url&no-inline'
import SignalOrb from './micro/SignalOrb.jsx'
import './voice.css'

const person=role=>role==='USER'?'You':'Sonic'
const maxPlans=3
function reviewed(packs,id,line) {
  return packs.some(p=>p.id===id && line>=Math.max(1,p.line-5) && line<Math.max(1,p.line-5)+18)
}

export default function Voice({voiceStart,onStart,repo,id,line,active,selection,note,onCaption,onVoiceTranscript,onVoiceInterrupt,cancelRequest}) {
  const current=useRef(null), callbacks=useRef(null), transcript=useRef(null)
  const [live,setLive]=useState(null),[muted,setMuted]=useState(false)
  const [status,setStatus]=useState(''),[history,remember]=useState([]),[checkpoint,save]=useState(null)
  const [remaining,setRemaining]=useState(180)
  const started=useRef(0)
  const focus=id||selection[0]||repo.suggestions?.[0]?.id||repo.nodes[0]?.id
  callbacks.current={onVoiceTranscript,onVoiceInterrupt,active,focus,line,checkpoint,resumeTrace}
  const packs=useMemo(()=>{
    if(!active||live||!focus)return []
    const all=evidence(repo,focus,line||1,'',selection)
    return all[0]?.id===focus ? all : []
  },[active,live,repo,focus,line,selection])
  const approved=packs
  const lastQuestion=history.findLast(item=>item.role==='USER')
  const moved=live && !reviewed(live.packs,focus,line||1)
  useEffect(()=>{
    const end=()=>current.current?.stop('Voice stopped.')
    const hidden=()=>{if(document.hidden)end()}
    window.addEventListener('pagehide',end)
    document.addEventListener('visibilitychange',hidden)
    return ()=>{
      window.removeEventListener('pagehide',end)
      document.removeEventListener('visibilitychange',hidden)
      end()
    }
  },[])
  useEffect(()=>{
    if(!active)current.current?.stop('Voice stopped.')
  },[active])
  useEffect(()=>{current.current?.interrupt(false)},[cancelRequest])
  useEffect(()=>{
    if(!live)return
    const tick=setInterval(()=>setRemaining(Math.max(0,180-Math.floor((Date.now()-live.started)/1000))),1000)
    return ()=>clearInterval(tick)
  },[live])
  useEffect(()=>{
    const log=transcript.current
    if(log)log.scrollTop=log.scrollHeight
  },[history])

  useEffect(()=>{
    if(!active||!voiceStart||started.current===voiceStart)return
    started.current=voiceStart
    start()
  },[voiceStart,active])

  function start() {
    if(!active||current.current)return
    if(!approved.length){setStatus('Select a file with a shareable excerpt.');return}
    const useModel=supports(repo,'text')
    const context=JSON.stringify(approved)
    onStart()
    const session=Symbol()
    const anchor={id:focus,line:line||1}
    const hello={type:'voice.start',consent:true,context,history:[],snapshotId:repo.snapshotId,revision:repo.revision}
    let requests=0, last
    const questions=voiceQuestionQueue(({caption,anchor:focused},audioReady)=>{
      const here=callbacks.current
      if(current.current!==voice||!here.active)return
      if((here.focus||anchor.id)!==focused.id||(here.line||1)!==focused.line)return
      const hasReview=reviewed(approved,focused.id,focused.line)
      const paid=useModel&&requests<maxPlans&&hasReview
      if(paid)requests++
      if(useModel&&!paid)setStatus('Following the source index only. No additional model request.')
      const ordered=paid?[...approved].sort((a,b)=>Number(b.id===focused.id)-Number(a.id===focused.id)):null
      here.onVoiceTranscript?.(caption,{model:paid,context:paid?JSON.stringify(ordered):undefined,anchor:focused,audioReady})
    })
    const voice=voiceSession({worklet,hello,onStatus:setStatus,onUsage:()=>{},
      onStop:reason=>{
        questions.cancel()
        if(current.current!==voice)return
        current.current=null
        setLive(null);setMuted(false);setStatus(reason)
        if(last)callbacks.current.onVoiceInterrupt?.()
      },
      onInterrupt:()=>{
        questions.cancel()
        if(last)save(last)
        callbacks.current.onVoiceInterrupt?.()
      },
      onCaption:(message,audioReady)=>{
        const here=callbacks.current
        if(current.current!==voice||!here.active)return
        const {role}=message
        const focused=here.focus&&Object.hasOwn(repo.files,here.focus)?{id:here.focus,line:here.line||1}:anchor
        const stop=/^(?:stop|pause|cancel|hold on|wait)[.!?]*$/i.test(message.caption)
        const resume=here.checkpoint&&/^(?:resume|continue)(?: the)?(?: (?:previous )?(?:trace|walkthrough|explanation))?[.!?]*$/i.test(message.caption)
        const previous=questions.pending
        const join=role==='USER'&&!stop&&!resume&&previous&&previous.turn+1===message.turn&&
          previous.anchor.id===focused.id&&previous.anchor.line===focused.line&&!/[.!?]$/.test(previous.caption)
        const caption=join?previous.caption+' '+message.caption:message.caption
        if(role==='USER')questions.cancel()
        if(sensitive(message.caption)||sensitive(caption)) {
          setStatus('A possible secret was omitted. No trace started.')
          return
        }
        const item={...message,caption,session,anchor:role==='USER'?focused:anchor}
        remember(items=>join&&items.at(-1)===previous?[...items.slice(0,-1),item]:[...items,item].slice(-16))
        if(role!=='USER')return
        if(caption.length>1000){setStatus('Long question. Edit its caption before tracing.');return}
        if(stop)return voice.interrupt()
        if(resume)return here.resumeTrace()
        last=item
        questions.stage(item,audioReady)
      }
    })
    current.current=voice
    setLive({packs:approved,started:Date.now()})
    setRemaining(180);setStatus('Connecting microphone…');
    voice.start()
  }
  function resumeTrace() {
    if(!checkpoint||!Object.hasOwn(repo.files,checkpoint.anchor.id))return
    current.current?.interrupt(false)
    onVoiceTranscript?.(checkpoint.caption,{model:false,anchor:checkpoint.anchor,restoreFocus:true})
    save(null)
  }
  const signal=muted?'idle':status.startsWith('Speaking')?'speaking':
    /^(Following|Connecting)/.test(status)?'thinking':'listening'
  return <section className="voice-panel" data-voice-live={!!live}>
    <div className="voice-body">
      {live?<div>
        <div className="voice-signal">
          <SignalOrb size={58} state={signal} color="#ac4a59" highlight="#ffcd88" paused={muted} followPointer={false} ariaLabel={muted?'Muted':'Voice '+signal}/>
          <strong>{muted?'Microphone muted':'Live voice'}</strong>
        </div>
        <div className="row">
          <button type="button" onClick={()=>{current.current?.mute(!muted);setMuted(!muted)}}>{muted?<MicOff/>:<Mic/>}{muted?'Unmute':'Mute'}</button>
          <button type="button" onClick={()=>current.current?.interrupt()}><VolumeX/>Interrupt</button>
          <button type="button" className="danger" onClick={()=>current.current?.stop()}><Square/>Stop voice</button>
        </div>
        <small>{muted?'Muted':leaf(live.packs[0].id)} · {remaining}s {moved?'Restart voice to use the new selection.':''}</small>
      </div>:<button type="button" onClick={start}><Mic/>Restart voice</button>}
      <p role="status">{status}</p>
      {checkpoint&&<button type="button" onClick={resumeTrace}><RotateCcw/>Resume trace at {leaf(checkpoint.anchor.id)}:{checkpoint.anchor.line}</button>}
      {!!history.length&&<>
        <div ref={transcript} role="log" aria-label="Voice captions" className="voice-log">
          {history.map((item,i)=><p key={i}><strong>{person(item.role)}</strong> {item.caption}</p>)}
        </div>
        <div className="row">
          {lastQuestion&&<button type="button" onClick={()=>onCaption(lastQuestion.caption.slice(0,1000))}>Use caption as question</button>}
          {note&&<button type="button" onClick={()=>{
            const item=history.at(-1)
            note({...item.anchor,caption:('[Voice · '+person(item.role)+'] '+item.caption).slice(0,1200)})
          }}><MessageSquarePlus/>Discuss last caption</button>}
          {!live&&<button type="button" onClick={()=>{remember([]);save(null)}}>Clear captions</button>}
        </div>
      </>}
    </div>
  </section>
}
