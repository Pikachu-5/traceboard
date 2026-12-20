// React Bits Squish Switch with a squared track and a velocity based stretch.
// While dragging the switch previews a value. Commit on release, cancel on Esc.
import React,{useRef} from 'react'

export default function SquishSwitch({checked,onChange,children}){
  const track=useRef(null),thumb=useRef(null),gesture=useRef(null),skip=useRef(false)
  function down(e){
    if(e.button||!e.isPrimary)return
    skip.current=false
    if(!track.current.contains(e.target))return
    const width=track.current.clientWidth-thumb.current.offsetWidth-6
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current={id:e.pointerId,start:e.clientX,origin:checked?width:0,width,
      last:e.clientX,time:e.timeStamp,slop:e.pointerType==='touch'?8:3,
      reduce:matchMedia('(prefers-reduced-motion: reduce)').matches}
  }
  function move(e){
    const g=gesture.current
    if(!g||e.pointerId!==g.id)return
    const dx=e.clientX-g.start
    if(!g.moved&&Math.abs(dx)<g.slop)return
    g.moved=true
    const x=Math.min(g.width,Math.max(0,g.origin+dx))
    const speed=Math.abs(e.clientX-g.last)*1000/Math.max(1,e.timeStamp-g.time)
    const stretch=g.reduce?1:1+Math.min(.24,speed/2400)
    g.on=x>g.width/2
    g.time=e.timeStamp
    g.last=e.clientX
    track.current.dataset.preview=String(g.on)
    thumb.current.style.transform='translateX('+x+'px) scale('+stretch+','+(1/stretch)+')'
  }
  function finish(e){
    const g=gesture.current
    if(!g||g.id!==e.pointerId)return
    gesture.current=null
    if(!g.moved)return
    skip.current=true
    delete track.current.dataset.preview
    thumb.current.style.removeProperty('transform')
    if(e.type==='pointerup'&&g.on!==checked)onChange(g.on)
  }
  return <button type="button" role="switch" className="squish-switch" aria-checked={checked}
    onPointerDown={down} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
    onLostPointerCapture={finish} onKeyDown={e=>{
      if(e.key==='Escape'&&gesture.current){
        e.stopPropagation()
        const id=gesture.current.id
        finish({pointerId:id})
        e.currentTarget.releasePointerCapture(id)
      }
    }}
    onClick={e=>{if(!skip.current||e.detail===0)onChange(!checked);skip.current=false}}>
    {children}<span ref={track} aria-hidden="true"><i ref={thumb}/></span>
  </button>
}
