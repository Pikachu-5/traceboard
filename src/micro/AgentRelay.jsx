// Suggestions belong to the composer, not the map: one starting action and two
// editable questions. Keep the complete accessible names on small screens.
import React from 'react'
import {ArrowUpRight} from 'lucide-react'
import {Glyph} from '../art/Icons.jsx'

export default function AgentRelay({routes}){
  return <div className="agent-relay" role="group" aria-label="Suggested questions">
    <div className="relay-list">
      {routes.map(({icon,label,action,short,primary})=><button key={icon} type="button"
        aria-label={label} title={label} data-primary={primary||undefined} data-orientation-start={icon==='start'?'':undefined} onClick={action}>
        {primary&&<Glyph name={icon}/>}<span>{label}</span><span className="relay-short">{short}</span>
        {!primary&&<ArrowUpRight aria-hidden="true"/>}
      </button>)}
    </div>
  </div>
}
