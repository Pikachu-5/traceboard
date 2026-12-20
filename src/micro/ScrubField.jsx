// React Bits Scrub Field, with a native number field for direct entry.
// Preview line numbers during a drag and only navigate once on release.
import React,{useRef} from 'react'
import {ChevronsLeftRight} from 'lucide-react'

export default function ScrubField({value,setValue,max,jump}){
  const gesture=useRef(null)
  function down(e){
    if(!e.isPrimary||e.button!==0)return
    gesture.current={id:e.pointerId,x:e.clientX,original:value,slack:e.pointerType==='touch'?8:3}
  }
  function move(e){
    const g=gesture.current
    if(!g||e.pointerId!==g.id)return
    const dx=e.clientX-g.x
    if(!g.moved&&Math.abs(dx)<g.slack)return
    if(!g.moved)e.currentTarget.setPointerCapture(e.pointerId)
    g.moved=true
    const step=e.shiftKey?10:e.altKey?.1:1
    const raw=Number(g.original)+Math.round(dx/2*step)
    g.value=Math.max(1,Math.min(max,raw))
    const over=raw-g.value
    e.currentTarget.style.setProperty('--scrub-pull',(over*7/(7+Math.abs(over)))+'px')
    setValue(String(g.value))
  }
  function finish(e){
    const g=gesture.current
    if(!g||g.id!==e.pointerId)return
    gesture.current=null
    e.currentTarget.style.removeProperty('--scrub-pull')
    if(!g.moved)return
    if(e.type!=='pointerup')setValue(g.original)
    else if(g.value!==Number(g.original))jump(g.value)
  }
  return <div className="scrub-field" onPointerDown={down} onPointerMove={move} onPointerUp={finish}
    onPointerCancel={finish} onLostPointerCapture={finish}>
    <ChevronsLeftRight aria-hidden="true"/>
    <input type="number" min={1} max={max} aria-label="Line number" required value={value}
      title="Type a line or drag to jump. Hold Shift for larger steps." onChange={e=>setValue(e.target.value)}/>
  </div>
}
