// Based on React Bits Agent Relay. The branches here are real board actions,
// so they are buttons, with focus and pointer preview instead of radio inputs.
import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight} from 'lucide-react'
import {Glyph} from '../art/Icons.jsx'

const segments=[.36,.22,.11,.04]
export default function AgentRelay({routes}){
  const [active,select]=useState(0)
  const trail=useRef(null)
  const wire=i=>{
    const x=600*(i+.5)/routes.length
    return 'M300 22 C300 7 '+x+' 15 '+x+' 0'
  }
  useEffect(()=>{
    if(!trail.current||matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const strokes=Array.from(trail.current.children,(path,i)=>{
      const len=segments[i]
      return path.animate([
        {strokeDashoffset:String(.08+len),opacity:0},
        {strokeDashoffset:String(len-.31),opacity:1,offset:.26},
        {strokeDashoffset:String(len-.94),opacity:1,offset:.72},
        {strokeDashoffset:String(len-1.42),opacity:0}
      ],{duration:620,easing:'cubic-bezier(.36,0,.26,1)'})
    })
    return ()=>strokes.forEach(a=>a.cancel())
  },[active])
  return <div className="agent-relay" role="group" aria-label="Suggested questions">
    <svg className="relay-wires" viewBox="0 0 600 22" preserveAspectRatio="none" aria-hidden="true" fill="none">
      {routes.map((route,i)=><path key={route.icon} d={wire(i)} stroke={i===active?'var(--accent)':'#ad8d9c'} strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>)}
      <g ref={trail}>
        {segments.map((len,i)=><path key={len} d={wire(active)} pathLength="1" stroke="var(--accent)" strokeLinecap="round"
          strokeWidth={3-i*.45} strokeDasharray={len+' 2'} opacity="0" vectorEffect="non-scaling-stroke"/>)}
      </g>
    </svg>
    <div className="relay-list">
      {routes.map(({icon,label,action,short},i)=><button key={icon} type="button" aria-label={label} title={label} data-active={i===active||undefined}
        onFocus={()=>select(i)} onPointerEnter={()=>select(i)} onClick={action}>
        <Glyph name={icon}/><span>{label}</span><span className="relay-short">{short}</span><ArrowUpRight aria-hidden="true"/>
      </button>)}
    </div>
  </div>
}
