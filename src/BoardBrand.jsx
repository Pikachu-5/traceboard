import React,{useLayoutEffect,useRef} from 'react'
import {Workflow} from 'lucide-react'
import './signin.css'

const reduce=()=>window.matchMedia('(prefers-reduced-motion: reduce)')
let flight=null

// Only a successful explicit sign-in arms the transition. Never store identity,
// credentials or animation state in browser storage.
export function beginBrandArrival(element){
  flight=null
  const mark=element?.querySelector('svg')
  if(!mark||reduce().matches)return
  const {left,top,height}=mark.getBoundingClientRect()
  if(height>0)flight={left,top,height,until:performance.now()+620}
}

export function BoardBrand({signIn=false,brandRef}){
  const root=useRef(null)
  useLayoutEffect(()=>{
    if(signIn||!flight)return
    const el=root.current,mark=el?.querySelector('svg'),start=flight
    const remaining=start.until-performance.now(),pref=reduce()
    if(!mark||remaining<32||pref.matches||!el.animate){flight=null;return}
    const dest=mark.getBoundingClientRect()
    if(!dest.height){flight=null;return}
    const dx=start.left-dest.left,dy=start.top-dest.top,scale=start.height/dest.height
    el.dataset.arriving='true'
    const anim=el.animate([
      {transform:`translate(${dx}px,${dy}px) scale(${scale})`},
      {transform:'translate(0px,0px) scale(1)'}
    ],{duration:remaining,easing:'cubic-bezier(.22,.85,.27,1)',fill:'none'})
    const finish=()=>{delete el.dataset.arriving;if(flight===start)flight=null}
    const stop=()=>{if(pref.matches){anim.cancel();finish()}}
    anim.onfinish=finish;pref.addEventListener('change',stop)
    return ()=>{
      // A fast workspace load replaces its loading header during the flight.
      // Resume from the mark's current on-screen position rather than jumping.
      if(flight===start&&anim.playState==='running'){
        const r=mark.getBoundingClientRect()
        flight=r.height?{left:r.left,top:r.top,height:r.height,until:start.until}:null
      }
      anim.onfinish=null;anim.cancel();delete el.dataset.arriving;pref.removeEventListener('change',stop)
    }
  },[signIn])
  return <div className={signIn?'tb-auth-brand':'logo tb-board-brand'} aria-label="Traceboard"
    ref={brandRef||root}><Workflow aria-hidden="true"/><span>Traceboard</span></div>
}
