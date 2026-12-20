// The budget is measured from exactly the UTF-8 JSON that would be sent.
import React from 'react'
import {handoffByteLimit,handoffBytes} from '../nativeTurnData.js'
import {SpringCheck} from './ImportCards.jsx'

const format=n=>n.toLocaleString('en-US')

export default function ContextMeter({available,included,onChange}){
  const keys=new Set(included.map(p=>p.key))
  const used=included.length?handoffBytes(included):0
  const legend=format(used)+' of '+format(handoffByteLimit)+' bytes'
  function toggle(pack,include){
    onChange(available.filter(p=>p.key===pack.key?include:keys.has(p.key)))
  }
  return <div className="context-meter">
    <div className="handoff-budget">
      <div className="handoff-budget-label"><strong>{included.length} of {available.length} selected</strong><small>{legend}</small></div>
      <div role="meter" aria-label="Source excerpt bytes" aria-valuemin={0}
        aria-valuemax={handoffByteLimit} aria-valuenow={used} aria-valuetext={legend}>
        <span style={{width:Math.min(100,100*used/handoffByteLimit)+'%'}}/>
      </div>
    </div>
    {available.map(pack=><details key={pack.key}>
      <summary><span>{pack.id}:{pack.line}</span><small>{keys.has(pack.key)?'Included':'Excluded'}</small></summary>
      <pre tabIndex={0} aria-label="Excerpt">{pack.text}</pre>
      <SpringCheck checked={keys.has(pack.key)} onChange={e=>toggle(pack,e.target.checked)}>Include this excerpt</SpringCheck>
    </details>)}
  </div>
}
