import React,{useLayoutEffect,useRef} from 'react'
import {TraceMark} from './art/Icons.jsx'
import './signin.css'

const reducedMotion=()=>window.matchMedia('(prefers-reduced-motion: reduce)')
export const canBrandArrive=()=>!reducedMotion().matches&&typeof Element.prototype.animate==='function'

export function BoardBrand({signIn=false}){
  return <div className={signIn?'tb-auth-brand':'logo tb-board-brand'} aria-label="Traceboard">
    <TraceMark/><span>Traceboard</span>
  </div>
}

// Stage a single decorative mark at viewport center while the authenticated
// workspace loads. Then land it on the real header mark without a page reload.
export function BrandArrival({ready,onComplete}){
  const layer=useRef(null)
  useLayoutEffect(()=>{
    const root=layer.current?.parentElement
    const mark=layer.current?.querySelector('.trace-mark')
    if(!mark||!canBrandArrive()){onComplete();return}
    const motion=reducedMotion()
    let animation
    const finish=()=>onComplete()
    const preferenceChanged=()=>{if(motion.matches)finish()}
    motion.addEventListener('change',preferenceChanged)
    if(ready){
      const dock=root?.querySelector('.tb-board-brand .trace-mark')
      const start=mark.getBoundingClientRect(),end=dock?.getBoundingClientRect()
      if(!end?.width||!start.width){motion.removeEventListener('change',preferenceChanged);finish();return}
      const x=end.left+end.width/2-start.left-start.width/2
      const y=end.top+end.height/2-start.top-start.height/2
      animation=mark.animate([
        {transform:'translate(0px, 0px) scale(1)'},
        {transform:`translate(${x}px, ${y}px) scale(${end.width/start.width})`}
      ],{delay:110,duration:570,easing:'cubic-bezier(.45,0,.19,1)',fill:'both'})
      animation.onfinish=finish
      window.addEventListener('resize',finish,{once:true})
    }
    return ()=>{
      motion.removeEventListener('change',preferenceChanged)
      window.removeEventListener('resize',finish)
      if(animation){animation.onfinish=null;animation.cancel()}
    }
  },[ready,onComplete])
  return <div ref={layer} className="tb-brand-arrival" aria-hidden="true"><TraceMark/></div>
}
