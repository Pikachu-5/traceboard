import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {TraceMark} from './art/Icons.jsx'
import './signin.css'

const reducedMotion=()=>window.matchMedia('(prefers-reduced-motion: reduce)')
export const canBrandArrive=()=>!reducedMotion().matches&&typeof Element.prototype.animate==='function'

export function BoardBrand({signIn=false}){
  return <div className={signIn?'tb-auth-brand':'logo tb-board-brand'} aria-label="Traceboard">
    <TraceMark/><span>Traceboard</span>
  </div>
}

// Keep the actual workspace mounted for layout, but not visible or interactive
// before landing. The rotation completes even when the cached repo loads fast.
export function BrandArrival({waitingForSlide,ready,onComplete,onCancel}){
  const layer=useRef(null)
  const [turned,setTurned]=useState(false),[slow,setSlow]=useState(false),[landed,setLanded]=useState(false)
  useEffect(()=>{
    if(ready)return
    const timer=setTimeout(()=>setSlow(true),2300)
    return ()=>clearTimeout(timer)
  },[ready])
  useLayoutEffect(()=>{
    const media=reducedMotion()
    if(!canBrandArrive()){onComplete();return}
    const changed=()=>{if(media.matches)onComplete()}
    media.addEventListener('change',changed)
    return ()=>media.removeEventListener('change',changed)
  },[onComplete])
  useLayoutEffect(()=>{
    if(waitingForSlide||!canBrandArrive())return
    const svg=layer.current?.querySelector('svg')
    if(!svg){setTurned(true);return}
    const anim=svg.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],
      {duration:480,easing:'cubic-bezier(.42,.02,.28,1)'})
    anim.onfinish=()=>setTurned(true)
    return ()=>{anim.onfinish=null;anim.cancel()}
  },[waitingForSlide])
  useLayoutEffect(()=>{
    if(!ready||!turned||!canBrandArrive())return
    const root=layer.current?.parentElement,mark=layer.current?.querySelector('.trace-mark')
    const dock=root?.querySelector('.tb-board-brand .trace-mark')
    const start=mark?.getBoundingClientRect(),end=dock?.getBoundingClientRect()
    if(!end?.width||!start?.width){onComplete();return}
    const x=end.left+end.width/2-start.left-start.width/2
    const y=end.top+end.height/2-start.top-start.height/2
    const anim=mark.animate([
      {transform:'translate(0px, 0px) scale(1)'},
      {transform:`translate(${x}px, ${y}px) scale(${end.width/start.width})`}
    ],{duration:560,easing:'cubic-bezier(.45,0,.19,1)',fill:'both'})
    anim.onfinish=()=>setLanded(true)
    window.addEventListener('resize',onComplete,{once:true})
    return ()=>{anim.onfinish=null;anim.cancel();window.removeEventListener('resize',onComplete)}
  },[ready,turned,onComplete])
  useEffect(()=>{
    if(!landed)return
    const timer=setTimeout(onComplete,180)
    return ()=>clearTimeout(timer)
  },[landed,onComplete])
  const phase=waitingForSlide?'slide':!turned?'rotate':!ready?'wait':landed?'reveal':'dock'
  return <div ref={layer} className="tb-brand-arrival" data-phase={phase}>
    <TraceMark/>
    <div className="tb-arrival-status">
      <span role="status" className={slow&&!ready?'':'sr-only'}>Opening your workspace…</span>
      {slow&&!ready&&<button type="button" onClick={onCancel}>Cancel</button>}
    </div>
  </div>
}
