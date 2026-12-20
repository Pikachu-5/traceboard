// React Bits Wake Slider with native range input for touch, keys and screen readers.
import React,{useLayoutEffect,useRef} from 'react'

const ticks=49
const smoothstep=s=>s*s*(3-2*s)
const clamp=n=>Math.max(0,Math.min(1,n))

export default function WakeSlider({label,value,min=0,max=100,step=1,format=v=>v+'%',onChange}){
  const bars=useRef(null),prev=useRef(null)
  const ratio=clamp((value-min)/(max-min))
  useLayoutEffect(()=>{
    const before=prev.current
    const now=performance.now()
    prev.current={ratio,now}
    if(!before||before.ratio===ratio||matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const velocity=(ratio-before.ratio)*100000/Math.max(16,now-before.now)
    const amp=smoothstep(clamp(Math.abs(velocity)/320))
    const reach=1.5+amp*8
    const children=bars.current.children
    for(let i=0;i<ticks;i++){
      const behind=(ratio*(ticks-1)-i)*Math.sign(velocity)
      if(behind<0||behind>reach)continue
      const lift=amp*Math.cos(behind/reach*Math.PI/2)**2
      const bar=children[i]
      bar.getAnimations().forEach(a=>a.cancel())
      bar.animate([{transform:'scaleY('+(1+lift*1.3)+')'},{transform:'scaleY(1)'}],
        {duration:390,easing:'cubic-bezier(.17,.89,.31,1)'})
    }
  },[ratio])
  return <label className="wake-slider">
    <span>{label}<output aria-hidden="true">{format(value)}</output></span>
    <span className="wake-track">
      <span ref={bars} aria-hidden="true">{Array.from({length:ticks},(_,i)=>
        <i key={i} data-lit={i<=ratio*(ticks-1)||undefined} data-thumb={i===Math.round(ratio*(ticks-1))||undefined}/>)}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        aria-label={label} aria-valuetext={format(value)} onChange={e=>onChange(e.target.valueAsNumber)}/>
    </span>
  </label>
}
