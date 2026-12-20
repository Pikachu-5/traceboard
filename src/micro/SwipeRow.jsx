// React Bits Swipe Row. Sliding reveals reversible actions, with no destructive
// full-swipe shortcut. The same options open by keyboard and mouse.
import React,{useEffect,useRef,useState} from 'react'
import {ChevronLeft,Check,Copy} from 'lucide-react'
import {Glyph} from '../art/Icons.jsx'

const HYST=10,FLICK=110,VMAX=1500
const rubber=(o,dim,c)=>(o*dim*c)/(dim+c*Math.abs(o))
export default function SwipeRow({id,ask,children}){
  const [open,setOpen]=useState(false),[copied,copy]=useState('')
  const row=useRef(null),panel=useRef(null),drag=useRef(null),skip=useRef(false),trigger=useRef(null)
  useEffect(()=>{
    if(!open)return
    const outside=e=>{if(!row.current?.contains(e.target))setOpen(false)}
    document.addEventListener('pointerdown',outside)
    return ()=>document.removeEventListener('pointerdown',outside)
  },[open])
  useEffect(()=>{
    if(!copied)return
    const t=setTimeout(()=>copy(''),2000)
    return ()=>clearTimeout(t)
  },[copied])
  function start(e){
    if(!e.isPrimary||e.button!==0)return
    skip.current=false
    drag.current={x:e.clientX,y:e.clientY,t:e.timeStamp,pointer:e.pointerId,width:panel.current.offsetWidth}
  }
  function move(e){
    const d=drag.current
    if(!d||d.pointer!==e.pointerId)return
    const dx=e.clientX-d.x
    if(!skip.current){
      if(Math.abs(e.clientY-d.y)>HYST){drag.current=null;return}
      if(Math.abs(dx)<HYST)return
      e.currentTarget.setPointerCapture(e.pointerId)
      skip.current=true
      row.current.dataset.dragging='true'
    }
    const amount=(open?d.width:0)-dx
    const x=amount>d.width?d.width+rubber(amount-d.width,d.width,.26):Math.max(0,amount)
    row.current.style.setProperty('--offset',-x+'px')
  }
  function end(e){
    const d=drag.current
    if(!d||d.pointer!==e.pointerId)return
    drag.current=null
    row.current.style.removeProperty('--offset')
    delete row.current.dataset.dragging
    if(!skip.current||e.type!=='pointerup')return
    const distance=d.x-e.clientX
    const v=Math.max(-VMAX,Math.min(VMAX,distance*1000/Math.max(e.timeStamp-d.t,1)))
    setOpen(Math.abs(v)>FLICK?v>0:(open?d.width:0)+distance>d.width/2)
  }
  async function copyPath(){
    try{await navigator.clipboard.writeText(id);copy('Copied')}catch{copy('Copy failed')}
  }
  return <div ref={row} className="swipe-row" data-open={open||undefined}
    onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}
    onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault()
        setOpen(e.key==='ArrowLeft')
        if(e.key==='ArrowRight')trigger.current.focus()
      }
      if(open&&e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current.focus()}
    }}>
    <div className="swipe-front" onPointerDown={start} onPointerMove={move} onPointerUp={end}
      onLostPointerCapture={end} onPointerCancel={end}
      onClickCapture={e=>{if(skip.current&&e.detail){e.stopPropagation();skip.current=false}}}>
      {children}
      <button type="button" className="swipe-trigger" ref={trigger} aria-label={'File actions for '+id}
        title="File actions" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><ChevronLeft/></button>
    </div>
    <div ref={panel} className="swipe-actions" inert={!open}>
      <button type="button" title="Ask about this file" tabIndex={open?0:-1} onClick={()=>ask(id)}><Glyph name="chat"/>Ask</button>
      <button type="button" tabIndex={open?0:-1} onClick={copyPath}>
        {copied==='Copied'?<Check/>:<Copy/>}<span aria-live="polite">{copied||'Copy path'}</span>
      </button>
    </div>
  </div>
}
