import React,{useState,useEffect,useRef} from 'react'
import {Mic,MicOff,Square,VolumeX} from 'lucide-react'
import {reviewedModel} from './workspace.js'

const worklet=`class Recorder extends AudioWorkletProcessor {
  constructor(){super();this.chunk=new Int16Array(1024);this.i=0}
  process(inputs){
    for(const v of inputs[0]?.[0]||[]){
      this.chunk[this.i++]=Math.min(1,Math.max(-1,v))*32767
      if(this.i===1024){this.port.postMessage(this.chunk);this.i=0}
    }
    return true
  }
}
registerProcessor('recorder',Recorder)`

function clearAudio(session) {
  for(const source of session.queue) {
    try {source.stop()} catch { /* already stopped */ }
    source.disconnect()
  }
  session.queue.clear()
  session.next=0
}

export default function Voice({repo,excerpt,onCaption}) {
  const current=useRef(null)
  const [live,setLive]=useState(false),[muted,setMuted]=useState(false)
  const [status,setStatus]=useState(''),[caption,setCaption]=useState('')
  function stop(message='') {
    const s=current.current
    current.current=null
    s?.stream?.getTracks().forEach(t=>t.stop())
    s?.node?.disconnect()
    s?.socket?.close()
    if (s) clearAudio(s)
    s?.audio?.close().catch(()=>{})
    if(s?.url) URL.revokeObjectURL(s.url)
    setLive(false);setMuted(false);setStatus(message)
  }
  useEffect(()=>{
    const end=()=>{if(current.current)stop('Voice stopped.')}
    const hidden=()=>{if(document.hidden)end()}
    window.addEventListener('pagehide',end)
    document.addEventListener('visibilitychange',hidden)
    return ()=>{
      window.removeEventListener('pagehide',end)
      document.removeEventListener('visibilitychange',hidden)
      end()
    }
  },[])
  function interrupt() {
    const s=current.current
    if (!s) return
    clearAudio(s)
    s.ignoreAudio=true
    setStatus('Playback stopped. Ask a follow-up or stop the session.')
  }
  function toggleMic() {
    const s=current.current
    if (!s?.stream) return
    s.muted=!s.muted
    s.stream.getAudioTracks().forEach(t=>{t.enabled=!s.muted})
    setMuted(s.muted)
  }
  async function start() {
    if (!confirm('Send microphone audio and the displayed source excerpt to '+reviewedModel(repo,'voice')+'? Charges apply for up to three minutes, including while muted. Stop voice to end billing.')) return
    const s={next:0,queue:new Set()}
    current.current=s
    setLive(true);setStatus('Connecting…');setCaption('')
    try {
      s.audio=new AudioContext({sampleRate:16000})
      await s.audio.resume()
      if(current.current!==s)return
      s.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true}})
      if(current.current!==s){s.stream.getTracks().forEach(t=>t.stop());return}
      s.url=URL.createObjectURL(new Blob([worklet],{type:'text/javascript'}))
      await s.audio.audioWorklet.addModule(s.url)
      if(current.current!==s)return
      const socket=s.socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/voice')
      socket.binaryType='arraybuffer'
      socket.onopen=()=>{
        if(current.current!==s)return
        socket.send(excerpt)
        const node=s.node=new AudioWorkletNode(s.audio,'recorder')
        node.port.onmessage=e=>{
          if(socket.readyState!==1||current.current!==s)return
          if(socket.bufferedAmount>128000){stop('Audio connection too slow. Try again.');return}
          socket.send(s.muted?new Int16Array(e.data.length):e.data)
        }
        s.audio.createMediaStreamSource(s.stream).connect(node).connect(s.audio.destination)
        setStatus('Listening. Speak to interrupt.')
      }
      socket.onmessage=e=>{
        if(current.current!==s)return
        if(typeof e.data==='string'){
          let data
          try{data=JSON.parse(e.data)}catch{stop('Unexpected audio response.');return}
          if(data.interrupt||data.caption?.includes('"interrupted"')){
            clearAudio(s);s.ignoreAudio=false;setStatus('Listening.')
          }else if(typeof data.caption==='string'){
            s.ignoreAudio=false
            setCaption(data.caption.slice(0,1000))
          }
          return
        }
        if(s.ignoreAudio||!e.data.byteLength||e.data.byteLength%2)return
        const pcm=new Int16Array(e.data)
        const buffer=s.audio.createBuffer(1,pcm.length,24000)
        buffer.copyToChannel(Float32Array.from(pcm,x=>x/32768),0)
        const source=s.audio.createBufferSource()
        source.buffer=buffer;source.connect(s.audio.destination)
        s.queue.add(source);source.onended=()=>s.queue.delete(source)
        s.next=Math.max(s.audio.currentTime,s.next)
        source.start(s.next);s.next+=buffer.duration
      }
      socket.onclose=e=>{if(current.current===s)stop(e.reason||'Voice disconnected. Typed questions still work.')}
    }catch{if(current.current===s)stop('Microphone or audio unavailable. Check permissions or use text.')}
  }
  return <div>
    {!live?<button className="secondary" onClick={start}><Mic/>Start voice</button>:
      <div className="row">
        <button onClick={toggleMic}>{muted?<MicOff/>:<Mic/>}{muted?'Unmute':'Mute'}</button>
        <button onClick={interrupt}><VolumeX/>Interrupt</button>
        <button onClick={()=>stop('Voice stopped.')}><Square/>Stop voice</button>
      </div>}
    <p role="status">{muted?'Muted. Session still active.':status}</p>
    {caption&&<><p aria-live="polite">{caption}</p><button onClick={()=>onCaption(caption)}>Use caption as question</button></>}
  </div>
}
