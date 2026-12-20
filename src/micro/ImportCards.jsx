import React from 'react'
import TiltedCard from './TiltedCard.jsx'

// React Bits Folder Float expressed as three pages in our small device picker.
// The button remains a standard file input trigger for assistive technology.
export function ImportCard({archive=false,onClick,children}){
  return <TiltedCard as="button" type="button" className="secondary import-card" onClick={onClick}>
    <svg className="folder-float" viewBox="0 0 56 44" fill="none" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 34V13a3 3 0 013-3h12l6 5h20a3 3 0 013 3v16Z" fill="#a76659"/>
      {[-1,1,0].map((direction,i)=><g className="folder-leaf" key={direction}
        style={{'--lift':i===2?'-9px':'-6px','--twist':direction*19+'deg','--spread':direction*8+'px'}}>
        <path d="M16 35V13h20l5 5v17Z" fill={['#ad94b6','#eab6b2','#ffebcf'][i]} stroke="#392236"/>
        <path d="M21 19h11m-11 4h15" stroke="#874d52" strokeWidth="1.8"/>
      </g>)}
      <path d="M5 36 3 22q0-2 3-2h15l5 4h24q3 0 2 3l-3 10a3 3 0 01-3 2H8a3 3 0 01-3-3Z" fill={archive?'#dcbbe8':'#ffb67e'} stroke="#38263b" strokeWidth="1.5"/>
      {archive?<path d="M32 25h4m0 3h4m-8 3h4m0 3h4" stroke="#55374c" strokeWidth="2.5"/>:
        <path d="M11 33h12" stroke="#9c5548" strokeWidth="2.3" strokeLinecap="round"/>}
    </svg>{children}
  </TiltedCard>
}

// The Spring Check fill and stroke follow the native checkbox, including
// parent actions which change every matching file on a page at once.
export function SpringCheck({checked,onChange,children}){
  return <label className="spring-check">
    <input type="checkbox" checked={checked} onChange={onChange}/>
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <rect x="1" y="1" width="16" height="16" rx="4"/>
      <path d="m4.5 9.5 3.2 3 5.8-7" pathLength="1" fill="none" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <span>{children}</span>
  </label>
}
