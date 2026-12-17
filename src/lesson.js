import {actionTargets} from './canvasActions.js'

// Keep model actions intact. Attach each citation once to a matching cue in
// reading order. A combined highlight can explain more than one file.
export function lessonCues(actions,steps=[]) {
  const cues=actions.map(()=>'')
  let cursor=0
  for(const step of steps){
    const index=actions.findIndex((a,i)=>i>=cursor&&actionTargets(a).includes(step.id)&&a.type!=='dim')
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
