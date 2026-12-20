// One next step on the board. Other questions live in Prompt Bar's tools,
// including after a reply; they're never substituted for the user's draft.
import React from 'react'
import {Glyph} from '../art/Icons.jsx'

export default function AgentRelay({route}){
  if(!route)return null
  const {icon,label,short,action}=route
  return <div className="agent-relay" role="group" aria-label="Suggested questions">
    <div className="relay-list">
      <button type="button" aria-label={label} title={label} data-primary data-orientation-start={icon==='start'?'':undefined} onClick={action}>
        <Glyph name={icon}/><span>{label}</span><span className="relay-short">{short}</span>
      </button>
    </div>
  </div>
}
