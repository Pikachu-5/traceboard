// A small-angle adaptation of React Bits Tilted Card, keeping text stationary.
import React from 'react'

export default function TiltedCard({as:Element='div',children,className='',amplitude=6,...props}){
  function tilt(e){
    if(e.pointerType!=='mouse'||matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const el=e.currentTarget,r=el.getBoundingClientRect()
    const degrees=n=>Math.max(-1,Math.min(1,n*2-1))*amplitude+'deg'
    el.style.setProperty('--pitch',degrees(1-(e.clientY-r.top)/r.height))
    el.style.setProperty('--yaw',degrees((e.clientX-r.left)/r.width))
  }
  function settle(e){
    e.currentTarget.style.removeProperty('--pitch')
    e.currentTarget.style.removeProperty('--yaw')
  }
  return <Element {...props} className={'tilted-card '+className} onPointerMove={tilt}
    onPointerLeave={settle} onPointerCancel={settle}>{children}</Element>
}
