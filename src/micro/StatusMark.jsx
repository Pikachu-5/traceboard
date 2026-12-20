// React Bits Status Mark, tied to the lifecycle of the corresponding request.
import React from 'react'

const names={pending:'In progress',done:'Completed',error:'Failed',stopped:'Cancelled'}
const marks={done:'M7.5 12.25 10.5 15.25 16.75 8.75',error:'M8.5 8.5 15.5 15.5M15.5 8.5 8.5 15.5',stopped:'M8 12h8'}

export default function StatusMark({status}){
  return <svg viewBox="0 0 24 24" role="img" aria-label={names[status]} data-state={status}
    className="status-mark" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}>
    <circle cx={12} cy={12} r={9.5} pathLength={1}/>
    {marks[status]&&<path key={status} d={marks[status]} pathLength={1}/>}
  </svg>
}
