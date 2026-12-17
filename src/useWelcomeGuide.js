import {useCallback,useEffect,useRef,useState} from 'react'
import {claimHostedWelcome,claimLocalWelcome} from './welcome.js'

export function useWelcomeGuide(enabled,hosted) {
  const [open,setOpen]=useState(false)
  const attempt=useRef(false),intent=useRef(false),pending=useRef(null)
  const dismiss=useCallback(()=>setOpen(false),[])
  const skipAutomatic=useCallback(()=>{
    intent.current=true
    pending.current?.abort()
  },[])
  const replay=useCallback(()=>{
    skipAutomatic()
    setOpen(true)
  },[skipAutomatic])
  const reset=useCallback(()=>{
    skipAutomatic()
    attempt.current=false
    intent.current=false
    setOpen(false)
  },[skipAutomatic])
  useEffect(()=>{
    if(!enabled||attempt.current||intent.current)return
    attempt.current=true
    const controller=pending.current=new AbortController()
    const claim=hosted?claimHostedWelcome:claimLocalWelcome
    // Do not interrupt someone who started exploring while a claim was pending.
    const interrupt=()=>skipAutomatic()
    window.addEventListener('pointerdown',interrupt,{capture:true,once:true})
    window.addEventListener('keydown',interrupt,{capture:true,once:true})
    const cleanup=()=>{
      window.removeEventListener('pointerdown',interrupt,true)
      window.removeEventListener('keydown',interrupt,true)
    }
    void claim({signal:controller.signal}).then(show=>{
      if(show&&!controller.signal.aborted&&!intent.current)setOpen(true)
    }).finally(()=>{
      if(pending.current===controller)pending.current=null
      cleanup()
    })
    return ()=>{
      controller.abort()
      cleanup()
    }
  },[enabled,hosted,skipAutomatic])
  return {open,dismiss,replay,reset,skipAutomatic}
}
