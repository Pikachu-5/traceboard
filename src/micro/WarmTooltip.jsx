// React Bits Warm Tooltip timings. One label travels between related tools
// and opens immediately on keyboard focus. Touch never requires hovering.
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'

const delay=400,warmWindow=300
export default function WarmTooltip(){
  const [target,setTarget]=useState(null)
  const label=useRef(null)
  useEffect(()=>{
    let timer,active,warmUntil=0
    function hide(){
      clearTimeout(timer)
      if(active)warmUntil=performance.now()+warmWindow
      active=null
      setTarget(null)
    }
    function enter(e){
      const el=e.target.closest?.('[data-tip]')
      if(!el||el===active||e.pointerType==='touch'||e.buttons||el.disabled)return
      clearTimeout(timer)
      const show=()=>{
        if(!el.isConnected||document.querySelector('dialog[open]'))return
        active=el
        setTarget(el)
      }
      if(e.type==='focusin'?el.matches(':focus-visible'):performance.now()<warmUntil)show()
      else if(e.type!=='focusin')timer=setTimeout(show,delay)
    }
    function leave(e){
      const el=e.target.closest?.('[data-tip]')
      if(el&&!el.contains(e.relatedTarget))hide()
    }
    const escape=e=>{if(e.key==='Escape')hide()}
    const events={pointerover:enter,pointerout:leave,focusin:enter,focusout:leave,pointerdown:hide,keydown:escape}
    for(const [type,fn] of Object.entries(events))document.addEventListener(type,fn,true)
    window.addEventListener('resize',hide)
    document.addEventListener('scroll',hide,true)
    return ()=>{
      clearTimeout(timer)
      for(const [type,fn] of Object.entries(events))document.removeEventListener(type,fn,true)
      window.removeEventListener('resize',hide)
      document.removeEventListener('scroll',hide,true)
    }
  },[])
  useLayoutEffect(()=>{
    if(!target||!label.current)return
    const tip=label.current
    const {left,top,right,bottom,width,height}=target.getBoundingClientRect()
    const vertical=target.closest('.studio-tool-shelf')&&innerWidth>785
    const x=vertical?right+10:left+(width-tip.offsetWidth)/2
    const y=vertical?top+(height-tip.offsetHeight)/2:top<100?bottom+8:top-tip.offsetHeight-9
    tip.style.left=Math.max(8,Math.min(x,innerWidth-tip.offsetWidth-8))+'px'
    tip.style.top=Math.max(8,Math.min(y,innerHeight-tip.offsetHeight-8))+'px'
  },[target])
  if(!target)return null
  return createPortal(<div className="warm-tooltip" role="tooltip" ref={label}>
    {target.dataset.tip||target.getAttribute('aria-label')}
  </div>,document.body)
}
