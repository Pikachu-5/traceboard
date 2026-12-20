// Start a validated walkthrough when the first audio of its matching turn
// is scheduled. If narration stalls, let text parity win after a short wait.
export function firstAudioCue(timeout=1200) {
  let resolve
  const ready=new Promise(done=>{resolve=done})
  const timer=setTimeout(()=>resolve(true),timeout)
  return {
    finish(continueTurn) { clearTimeout(timer); resolve(continueTurn) },
    wait(signal) {
      if(!signal)return ready
      if(signal.aborted)return Promise.resolve(false)
      const abort=()=>{ clearTimeout(timer); resolve(false) }
      signal.addEventListener('abort',abort,{once:true})
      return ready.finally(()=>signal.removeEventListener('abort',abort))
    }
  }
}

// Sonic can finalize a trailing word as a second USER block before sending
// any reply audio. Hold only the canvas request, never the audio or captions.
// The first packet releases it immediately. A silent turn has a short bound.
export function voiceQuestionQueue(submit,delay=600) {
  let pending
  function cancel() {
    clearTimeout(pending?.timer)
    pending=undefined
  }
  function stage(item,audioReady) {
    cancel()
    const turn=pending={item}
    function finish(ready) {
      if(pending!==turn)return
      cancel()
      if(ready)submit(item,audioReady)
    }
    turn.timer=setTimeout(()=>finish(true),delay)
    audioReady().then(finish)
  }
  return {stage,cancel,get pending(){return pending?.item}}
}

// One explicit start owns one mic, one provider stream and one playback queue.
// Stopping while permissions are pending must stop even a late-granted track.
export function voiceSession({worklet,hello,onStop,onStatus,onCaption,onInterrupt,onUsage}) {
  const queue=new Set()
  let audio,stream,input,recorder,socket,timer,connectionTimer,cue
  let closed=false,muted=false,next=0,turn=-1,ignored=-2,loudFrames=0

  function clearAudio() {
    cue?.finish(false);cue=null
    for(const source of queue) {
      source.onended=null
      try { source.stop() } catch { /* already ended */ }
      source.disconnect()
    }
    queue.clear();next=0;loudFrames=0
  }
  function interrupt(notify=true) {
    if(closed || ignored===turn)return
    ignored=turn
    clearAudio()
    onStatus('Interrupted. Ask a follow-up or resume the trace.')
    if(notify)onInterrupt()
  }
  function stop(reason='Voice stopped.') {
    if(closed)return
    closed=true
    clearTimeout(timer);clearTimeout(connectionTimer)
    stream?.getTracks().forEach(track=>track.stop())
    if(recorder) {
      recorder.port.onmessage=null
      recorder.port.close()
      recorder.disconnect()
    }
    input?.disconnect()
    clearAudio()
    audio?.close().catch(()=>{})
    if(socket){
      socket.onmessage=socket.onerror=socket.onopen=null
      if(socket.readyState===1) {
        // Give the bridge time to close audio, prompt, then session cleanly.
        const drain=setTimeout(()=>socket.close(),2500)
        socket.onclose=()=>clearTimeout(drain)
        socket.send('STOP')
      } else if(socket.readyState===0) socket.close()
    }
    onStop(reason)
  }
  function mute(value) {
    muted=!!value
    loudFrames=0
    stream?.getAudioTracks().forEach(track=>{track.enabled=!muted})
  }
  function record({data:pcm}) {
    if(closed || socket.readyState!==1)return
    if(socket.bufferedAmount>64_000)return stop('Audio connection too slow. Use text or retry.')
    if(muted)pcm.fill(0)
    // Two loud 32-ms frames interrupt immediately, independent of network RTT.
    // The server also sends a definitive interruption for quieter speech.
    if(queue.size && !muted) {
      let power=0
      for(const v of pcm)power+=v*v
      loudFrames=power/pcm.length>1150**2 ? loudFrames+1 : 0
      if(loudFrames>=2)interrupt()
    }
    socket.send(pcm)
  }
  function play(data) {
    if(ignored===turn || !data.byteLength || data.byteLength%2)return
    if(next-audio.currentTime>30 || queue.size>=1000)return stop('Playback fell behind. Try a shorter question.')
    const pcm=new Int16Array(data)
    const buffer=audio.createBuffer(1,pcm.length,24000)
    buffer.copyToChannel(Float32Array.from(pcm,x=>x/32768),0)
    const source=audio.createBufferSource()
    source.buffer=buffer;source.connect(audio.destination)
    if(!queue.size)onStatus('Speaking. Talk to interrupt.')
    queue.add(source)
    source.onended=()=>{
      queue.delete(source);source.disconnect()
      if(!queue.size&&!closed)onStatus('Listening.')
    }
    next=Math.max(audio.currentTime,next)
    source.start(next)
    cue?.finish(true);cue=null
    next+=buffer.duration
  }
  function receive({data}) {
    if(closed)return
    try {
      if(typeof data!=='string')return play(data)
      const message=JSON.parse(data)
      if(message.usage)return onUsage(message.usage)
      if(!Number.isSafeInteger(message.turn)||message.turn<turn)return
      if(message.interrupt)return interrupt()
      if(typeof message.caption!=='string'||!message.caption.trim())return
      if(message.role==='USER' && message.turn>turn) {
        clearAudio()
        turn=message.turn
        onStatus('Following your question.')
        cue=firstAudioCue()
        onCaption(message,cue.wait)
      } else if(message.role==='ASSISTANT' && message.turn===turn && ignored!==turn) {
        onCaption(message)
      }
    } catch {stop('Unexpected audio response. Use text or retry.')}
  }

  async function start() {
    if(closed||audio)return
    try {
      if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
        return stop('Use HTTPS or localhost in a browser with microphone and AudioWorklet support.')
      audio=new AudioContext({latencyHint:'interactive'})
      await audio.resume()
      if(closed)return
      stream=await navigator.mediaDevices.getUserMedia({audio:{
        channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true
      }})
      if(closed){stream.getTracks().forEach(track=>track.stop());return}
      mute(muted)
      stream.getAudioTracks().forEach(track=>{track.onended=()=>stop('Microphone disconnected. Use text or retry.')})
      await audio.audioWorklet.addModule(worklet)
      if(closed)return
      recorder=new AudioWorkletNode(audio,'traceboard-voice')
      recorder.onprocessorerror=()=>stop('Audio processing stopped. Use text or retry.')
      input=audio.createMediaStreamSource(stream)
      socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/voice')
      socket.binaryType='arraybuffer'
      connectionTimer=setTimeout(()=>stop('Voice connection timed out. Use text or retry.'),12_000)
      socket.onopen=()=>{
        if(closed)return
        clearTimeout(connectionTimer)
        socket.send(JSON.stringify(hello))
        recorder.port.onmessage=record
        input.connect(recorder).connect(audio.destination)
        onStatus('Listening. Speak to interrupt.')
        timer=setTimeout(()=>stop('Three-minute voice limit reached.'),180_000)
      }
      socket.onmessage=receive
      socket.onclose=e=>stop(e.reason||'Voice disconnected. Typed questions still work.')
      socket.onerror=()=>stop('Voice connection failed. Check your session or use text.')
    } catch(error) {
      if(!closed)stop(error.name==='NotAllowedError'?'Microphone permission denied. Use text or allow microphone access and retry.':'Microphone or audio unavailable. Check the input device or use text.')
    }
  }
  return {start,stop,mute,interrupt}
}
