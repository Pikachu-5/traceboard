// A discrete React Bits Chapter Rail. Each chapter is also a button so
// navigating the tour doesn't depend on pointer precision or a drag gesture.
import React,{useRef,useState} from 'react'
export default function ChapterRail({steps,current,onChange}){
  const ref=useRef(null),[peek,setPeek]=useState(null)
  function index(e){
    const r=ref.current.getBoundingClientRect()
    return Math.max(0,Math.min(steps.length-1,Math.floor(steps.length*(e.clientX-r.left)/r.width)))
  }
  return <div ref={ref} role="group" aria-label="Tour chapters" className="chapter-rail"
    onPointerLeave={()=>setPeek(null)} onPointerMove={e=>setPeek(index(e))}
    onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);setPeek(index(e))}}}
    onPointerUp={e=>{if(e.button===0){setPeek(null);onChange(index(e))}}} onPointerCancel={()=>setPeek(null)}>
    {steps.map((s,i)=><button type="button" key={i} aria-current={i===current?'step':undefined}
      data-filled={i<=current||undefined} data-preview={i===peek||undefined}
      aria-label={'Step '+(i+1)+', '+s.title} onClick={e=>{if(!e.detail)onChange(i)}}>
      <span/>
    </button>)}
    {peek!=null&&<span className="chapter-preview" aria-hidden="true" style={{left:(peek+.5)/steps.length*100+'%'}}>{steps[peek].title}</span>}
  </div>
}
