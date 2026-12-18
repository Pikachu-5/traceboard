import React,{useState,useEffect,useMemo,useRef} from 'react'
import {Mic,MicOff,Square,VolumeX,RotateCcw,MessageSquarePlus} from 'lucide-react'
import {bytes,leaf,reviewedModel,supports} from './workspace.js'
import {evidence,sensitive} from './investigation.js'
import {voiceSession} from './voiceSession.js'
import worklet from './voiceCapture.js?url&no-inline'
import './voice.css'

const person=role=>role==='USER'?'You':'Sonic'
const maxPlans=3
function reviewed(packs,id,line) {
  return packs.some(p=>p.id===id && line>=Math.max(1,p.line-5) && line<Math.max(1,p.line-5)+18)
}

export default function Voice({trusted,onStart,onLive,repo,id,line,active,selection,note,onCaption,onVoiceTranscript,onVoiceInterrupt,cancelRequest}) {
  const current=useRef(null), callbacks=useRef(null), transcript=useRef(null)
  const [expanded,expand]=useState(false),[live,setLive]=useState(null),[muted,setMuted]=useState(false)
  const [status,setStatus]=useState(''),[history,remember]=useState([]),[checkpoint,save]=useState(null)
  const [preference,setModel]=useState(null),[resume,setResume]=useState(false),[usage,setUsage]=useState(null)
  const [selected,choose]=useState(null), [remaining,setRemaining]=useState(180)
  const model=preference??true
  useEffect(()=>onLive(!!live),[live,onLive])
  const focus=id||selection[0]||repo.suggestions?.[0]?.id||repo.nodes[0]?.id
  callbacks.current={onVoiceTranscript,onVoiceInterrupt,active,focus,line,checkpoint,resumeTrace}
  const packs=useMemo(()=>{
    if(!expanded||!active||live||!focus)return []
    const all=evidence(repo,focus,line||1,'',selection)
    return all[0]?.id===focus ? all : []
  },[expanded,active,live,repo,focus,line,selection])
  const approved=packs.filter((p,i)=>i===0||(selected?.packs===packs?selected.ids.includes(p.id):trusted))
  const lastQuestion=history.findLast(item=>item.role==='USER')
  const prior=history.slice(-2)
  const canResume=prior.length===2 && prior[0].role==='USER' && prior[1].role==='ASSISTANT' &&
    prior[0].session===prior[1].session && prior[0].turn===prior[1].turn &&
    prior.every(item=>item.caption.length<=2000) && bytes(JSON.stringify(prior.map(({role,caption})=>({role,caption}))))<=6000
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
    if(!active || !expanded)current.current?.stop('Voice stopped.')
  },[active,expanded])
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

  function start() {
    if(!active||!approved.length||current.current)return
    const useModel=model&&supports(repo,'text')
    const context=JSON.stringify(approved)
    const carried=resume&&canResume?prior.map(({role,caption})=>({role,caption})):[]
    const disclose=useModel?' Also share up to '+maxPlans+' spoken questions and these excerpts with '+reviewedModel(repo,'text')+' for paid canvas plans.':' Canvas traces use the index only.'
    if(!confirm('Send microphone audio, '+approved.length+' reviewed excerpt(s)'+(carried.length?' and the last caption pair':'')+' to '+reviewedModel(repo,'voice')+'? Charges apply for up to three minutes including mute.'+disclose))return
    onStart()
    const session=Symbol()
    const anchor={id:focus,line:line||1}
    const hello={type:'voice.start',consent:true,context,history:carried,snapshotId:repo.snapshotId,revision:repo.revision}
    let requests=0, last
    const voice=voiceSession({worklet,hello,onStatus:setStatus,onUsage:setUsage,
      onStop:reason=>{
        if(current.current!==voice)return
        current.current=null
        setLive(null);setMuted(false);setStatus(reason)
        if(last)callbacks.current.onVoiceInterrupt?.()
      },
      onInterrupt:()=>{
        if(last)save(last)
        callbacks.current.onVoiceInterrupt?.()
      },
      onCaption:(message,audioReady)=>{
        const here=callbacks.current
        if(current.current!==voice||!here.active)return
        const {role,caption}=message
        if(sensitive(caption)) {
          setStatus('A possible secret was omitted. No trace started.')
          return
        }
        const focused=here.focus&&Object.hasOwn(repo.files,here.focus)?{id:here.focus,line:here.line||1}:anchor
        const item={...message,session,anchor:role==='USER'?focused:anchor}
        remember(items=>[...items,item].slice(-16))
        if(role!=='USER')return
        if(caption.length>1000){setStatus('Long question. Edit its caption before tracing.');return}
        if(/^(?:stop|pause|cancel|hold on|wait)[.!?]*$/i.test(caption))return voice.interrupt()
        if(here.checkpoint && /^(?:resume|continue)(?: the)?(?: (?:previous )?(?:trace|walkthrough|explanation))?[.!?]*$/i.test(caption))return here.resumeTrace()
        last=item
        const hasReview=reviewed(approved,focused.id,focused.line)
        const paid=useModel&&requests<maxPlans&&hasReview
        if(paid)requests++
        if(useModel&&!paid)setStatus('Following the source index only. No additional model request.')
        const ordered=paid?[...approved].sort((a,b)=>Number(b.id===focused.id)-Number(a.id===focused.id)):null
        here.onVoiceTranscript?.(caption,{model:paid,context:paid?JSON.stringify(ordered):undefined,anchor:focused,audioReady})
      }
    })
    current.current=voice
    setLive({packs:approved,started:Date.now()})
    setRemaining(180);setStatus('Connecting microphone…');setUsage(null);setResume(false)
    voice.start()
  }
  function resumeTrace() {
    if(!checkpoint||!Object.hasOwn(repo.files,checkpoint.anchor.id))return
    current.current?.interrupt(false)
    onVoiceTranscript?.(checkpoint.caption,{model:false,anchor:checkpoint.anchor,restoreFocus:true})
    save(null)
  }
  return <details className="voice-panel" data-voice-live={!!live} onToggle={e=>expand(e.currentTarget.open)}>
    <summary>{live?(muted?'Muted':'Voice live')+' · '+remaining+'s':id?'Talk through this excerpt':'Talk through the map'}</summary>
    {expanded&&<div className="voice-body">
      {live?<div>
        <div className="row">
          <button type="button" onClick={()=>{current.current?.mute(!muted);setMuted(!muted)}}>{muted?<MicOff/>:<Mic/>}{muted?'Unmute':'Mute'}</button>
          <button type="button" onClick={()=>current.current?.interrupt()}><VolumeX/>Interrupt</button>
          <button type="button" className="danger" onClick={()=>current.current?.stop()}><Square/>Stop voice</button>
        </div>
        <small>{muted?'Mic muted. Voice time still counts. ':''}For “this”, Sonic starts with {leaf(live.packs[0].id)}. Name another file if you change focus. Sonic has {live.packs.map(p=>leaf(p.id)+':'+p.line).join(', ')}. {moved?'Stop and review to share the new focus.':'No other files are shared.'}</small>
      </div>:packs.length?<div className="voice-review">
        <p>Microphone and checked excerpts go to {reviewedModel(repo,'voice')}. No recording is saved. Charges apply, including mute. Three minutes per session, three starts per hour on this server.</p>
        {packs.map((p,i)=><div key={p.id}>
          <label><input type="checkbox" disabled={!i} checked={approved.includes(p)} onChange={e=>choose({packs,ids:(e.target.checked?[...approved,p]:approved.filter(x=>x!==p)).map(x=>x.id)})}/>{p.id}:{p.line}</label>
          {approved.includes(p)&&<pre>{p.text}</pre>}
        </div>)}
        {canResume&&<label><input type="checkbox" checked={resume} onChange={e=>setResume(e.target.checked)}/>Resume with the last two captions shown below</label>}
        {supports(repo,'text')&&<label><input type="checkbox" checked={model} onChange={e=>setModel(e.target.checked)}/>Also send up to {maxPlans} spoken questions and these excerpts to {reviewedModel(repo,'text')} for paid plans</label>}
        <button type="button" className="secondary" onClick={start}><Mic/>Start voice</button>
        {!model&&<small>Spoken questions guide the map from its source index. Only voice uses Bedrock.</small>}
      </div>:<p>Choose a file with a shareable excerpt. Typed investigation still works.</p>}
      <p role="status">{status}</p>
      {usage&&<small>Sonic tokens: {usage.input} in · {usage.output} out</small>}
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
          {!live&&<button type="button" onClick={()=>{remember([]);save(null);setResume(false)}}>Clear captions</button>}
        </div>
      </>}
    </div>}
  </details>
}
