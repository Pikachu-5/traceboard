import {actionTargets} from './canvasActions.js'

// Keep model actions intact. Attach each citation once to a matching cue in
// reading order. A combined highlight can explain more than one file.
export function lessonCues(actions,steps=[]) {
  const cues=actions.map(()=>'')
  let cursor=0
  for(const step of steps){
    const matches=(a,i)=>i>=cursor&&actionTargets(a).includes(step.id)&&a.type!=='dim'
    let index=actions.findIndex((a,i)=>matches(a,i)&&a.id===step.id)
    if(index<0)index=actions.findIndex(matches)
    cursor=index<0?actions.length-1:index
    cues[cursor]=[cues[cursor],step.label==='hypothesis'?'Possibly: '+step.caption:step.caption].filter(Boolean).join(' ')
  }
  return cues
}

// Never pass source-derived text to an unreviewed network speech provider.
export function narrate(text,done,unavailable) {
  const engine=window.speechSynthesis
  let disposed=false,timeout,started=false
  function finish(failed=false){
    if(disposed)return
    disposed=true
    clearTimeout(timeout)
    engine?.removeEventListener('voiceschanged',speak)
    if(failed){
      if(started)engine.cancel()
      unavailable()
    }
    done()
  }
  function speak(){
    if(disposed||started)return
    const voices=engine.getVoices().filter(v=>v.localService)
    const voice=voices.find(v=>/^en[-_]/i.test(v.lang))||voices[0]
    if(!voice)return
    started=true
    clearTimeout(timeout)
    const utterance=new SpeechSynthesisUtterance(text)
    utterance.voice=voice
    utterance.lang=voice.lang
    utterance.onend=()=>finish()
    utterance.onerror=()=>finish(true)
    timeout=setTimeout(()=>finish(true),8000+text.length*120)
    try{engine.speak(utterance)}catch{finish(true)}
  }
  timeout=setTimeout(()=>finish(true),1500)
  engine?.addEventListener('voiceschanged',speak)
  if(engine)speak()
  return ()=>{
    if(disposed)return
    disposed=true
    clearTimeout(timeout)
    engine?.removeEventListener('voiceschanged',speak)
    if(started)engine.cancel()
  }
}

// Create only from a user gesture. The cache belongs to this open board.
export function cloudSpeaker(repo,post){
  const audio=new AudioContext()
  const cache=new Map()
  function select(voice){
    audio.resume().catch(()=>{})
    return (text,done,unavailable)=>{
      const controller=new AbortController()
      const {signal}=controller
      let source
      async function play(){
        const key=JSON.stringify([voice,text])
        let encoded=cache.get(key)
        if(!encoded){
          const {snapshotId,revision,digest,commit}=repo
          const response=await post('narrate',{snapshotId,revision,digest,commit:commit??null,voice,text,consent:true},signal)
          signal.throwIfAborted()
          encoded=response.audio
          if(cache.size>=12)cache.delete(cache.keys().next().value)
          cache.set(key,encoded)
        }
        const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
        const buffer=await audio.decodeAudioData(data.buffer)
        signal.throwIfAborted()
        if(audio.state!=='running')throw Error('Enable audio and try Narrate again.')
        source=audio.createBufferSource()
        source.buffer=buffer
        source.connect(audio.destination)
        source.onended=()=>{if(!signal.aborted)done()}
        source.start()
      }
      play().catch(error=>{
        if(signal.aborted)return
        unavailable(error.code?error.message:'Audio unavailable. Try Narrate again or choose Device voice.')
        done()
      })
      return ()=>{controller.abort();source?.stop()}
    }
  }
  return {select,close:()=>{cache.clear();audio.close().catch(()=>{})}}
}
