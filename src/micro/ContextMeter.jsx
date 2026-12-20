// React Bits Context Meter. The handoff limits source JSON by UTF-8 bytes.
// Use that measurement and the real reviewed excerpts, without estimating tokens.
import React,{useState} from 'react'
import {handoffByteLimit,handoffBytes} from '../nativeTurnData.js'
import {SpringCheck} from './ImportCards.jsx'

const palette=['#ffb986','#d7b6ec','#97dec7','#fa969e','#f9df91','#b7caff']
const format=n=>n.toLocaleString('en-US')
const segments=48

export default function ContextMeter({available,included,onChange}){
  const [hover,setHover]=useState(null),[focus,setFocus]=useState(null)
  const current=hover??focus
  const keys=new Set(included.map(p=>p.key))
  const used=included.length?handoffBytes(included):0
  let offset=0
  const items=available.map((pack,i)=>{
    const checked=keys.has(pack.key)
    const bytes=handoffBytes([pack])-2
    // Distribute array brackets and commas over the selected excerpts.
    if(checked)offset+=bytes+(offset?1:2)
    return {pack,checked,bytes,end:offset/handoffByteLimit,color:palette[i%palette.length]}
  })
  function toggle(pack,include){
    onChange(available.filter(p=>p.key===pack.key?include:keys.has(p.key)))
  }
  const selected=items.find(item=>item.pack.key===current)
  const legend=format(used)+' of '+format(handoffByteLimit)+' bytes'
  return <div className="context-meter">
    <div className="context-total">
      <div role="meter" aria-label="Source excerpt bytes" aria-valuemin={0}
        aria-valuemax={handoffByteLimit} aria-valuenow={used} aria-valuetext={legend}>
        <svg viewBox="0 0 80 80" aria-hidden="true">
          {Array.from({length:segments},(_,i)=>{
            const owner=items.find(item=>item.checked&&item.end>(i+.5)/segments)
            const lit=owner&&owner===selected
            return <line key={i} transform={'rotate('+(360*i/segments)+' 40 40)'}
              x1="40" x2="40" y1="3" y2={lit?16:12} strokeWidth="3.2"
              stroke={owner?.color||'var(--edge)'} opacity={selected&&!lit ? .46 : 1}/>
          })}
        </svg>
        <b aria-hidden="true">{Math.round(100*used/handoffByteLimit)}%</b>
      </div>
      <div><strong>{included.length} of {available.length} {available.length===1?'file':'files'} selected</strong>
        <small>{legend}</small></div>
    </div>
    {items.map(({pack,checked,bytes,color})=><details key={pack.key}
      onPointerEnter={()=>setHover(pack.key)} onPointerLeave={()=>setHover(null)}
      onFocus={()=>setFocus(pack.key)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocus(null)}}>
      <summary><span style={{'--source-color':checked?color:'var(--edge)'}}>{pack.id}:{pack.line}</span>
        <small>{checked?format(bytes)+' B':'Excluded'}</small></summary>
      <pre>{pack.text}</pre>
      <SpringCheck checked={checked} onChange={e=>toggle(pack,e.target.checked)}>Include this excerpt</SpringCheck>
    </details>)}
  </div>
}
