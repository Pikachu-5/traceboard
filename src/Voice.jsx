import React,{useState,useEffect,useRef} from 'react'
import {Mic,Square} from 'lucide-react'

export default function Voice({excerpt}){
  const current=useRef(null)
  const [live,setLive]=useState(false),[caption,setCaption]=useState('')
  function stop(message=''){
    const s=current.current
    current.current=null
    s?.stream?.getTracks().forEach(t=>t.stop())
    s?.node?.disconnect()
    s?.socket?.close()
    s?.audio?.close()
    if(s?.url)URL.revokeObjectURL(s.url)
    setLive(false);setCaption(message)
  }
  useEffect(()=>()=>stop(),[])
  async function start(){
    if(!confirm('Send microphone audio and the selected excerpt to Nova 2.5 Sonic in Virginia? Billed session, up to 3 minutes. No microphone recordings are saved by Traceboard.'))return
    const s={next:0,queue:new Set()}
    current.current=s
    setLive(true);setCaption('Connecting…')
    try{
      s.audio=new AudioContext({sampleRate:16000})
      s.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true}})
      if(current.current!==s){s.stream.getTracks().forEach(t=>t.stop());return}
      const worklet=`class Recorder extends AudioWorkletProcessor{
        constructor(){super();this.chunk=new Int16Array(1024);this.i=0}
        process(inputs){
          for(const v of inputs[0][0]||[]){
            this.chunk[this.i++]=Math.min(1,Math.max(-1,v))*32767
            if(this.i===1024){this.port.postMessage(this.chunk);this.i=0}
          }
          return true
        }
      }
      registerProcessor('recorder',Recorder)`
      s.url=URL.createObjectURL(new Blob([worklet],{type:'text/javascript'}))
      await s.audio.audioWorklet.addModule(s.url)
      if(current.current!==s)return
      const socket=s.socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/voice')
      socket.binaryType='arraybuffer'
      socket.onopen=()=>{
        if(current.current!==s)return
        socket.send(excerpt)
        const node=s.node=new AudioWorkletNode(s.audio,'recorder')
        node.port.onmessage=e=>{if(socket.readyState===1&&current.current===s)socket.send(e.data)}
        s.audio.createMediaStreamSource(s.stream).connect(node).connect(s.audio.destination)
        setCaption('Listening…')
      }
      socket.onmessage=e=>{
        if(current.current!==s)return
        if(typeof e.data==='string'){
          const data=JSON.parse(e.data)
          if(data.interrupt||data.caption?.includes('"interrupted"')){
            for(const source of s.queue)source.stop()
            s.queue.clear();s.next=0;setCaption('Listening…')
          }else setCaption(data.caption)
          return
        }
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
    }catch{if(current.current===s)stop('Microphone or audio unavailable.')}
  }
  return <><button onClick={()=>live?stop():start()}>{live?<Square/>:<Mic/>}{live?'Stop voice':'Talk to Sonic'}</button>{caption&&<p>{caption}</p>}</>
}
