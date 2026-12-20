// React Bits Fold Send. The actual request drives the fold and takeoff.
import React,{useEffect,useRef} from 'react'
const folds = [
  [
    'M4 12 Q2 11 4 10.4 L26 3.8 Q29 3 28 6 L21 28 Q20.4 30 19.3 28 L14 18 Q13.8 17.5 13.2 17.2 Z',
    'M4 11 Q2 10 4 10 L28 9 Q30 9 28 11 L9 23 Q7 24 8 22 L12 16 Q12.5 15 11 14.5 Z',
    'M4 9 Q2 7 5 7.4 L29 11 Q31 11.4 29 13 L9 27 Q7 28 8 26 L11 16 Q11.2 15.4 10.5 15 Z'
  ],
  ['M14 18 L27.5 4.5', 'M12 15 L28 10', 'M11 15.5 L29 12'],
  ['M14 18 L14 18 L14 18', 'M12 15 L9 22 L15 18', 'M11 15.5 L16 22 L17 14.5']
];
export default function FoldSend({status}){
  const svg=useRef(null),previous=useRef(null)
  useEffect(()=>{
    const was=previous.current
    previous.current=status
    if(!was||status===was||matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const el=svg.current
    if(status==='done'&&was==='pending'){
      const flight=el.animate([{transform:'translate(0,0)'},{transform:'translate(-2px,2px)',offset:.12},
        {transform:'translate(32px,-26px)',opacity:0,offset:.54},{transform:'translate(-24px,22px)',opacity:0,offset:.55},
        {transform:'translate(0,0)',opacity:1}],{duration:600,easing:'cubic-bezier(.34,0,.28,1)'})
      return ()=>flight.cancel()
    }
  },[status])
  return <svg ref={svg} viewBox="0 0 32 32" aria-hidden="true" className="fold-send" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
    {folds.map((d,i)=><path key={i} d={d[status==='pending'?2:0]}/>)}
  </svg>
}
