import React,{useId} from 'react'
import './alpine.css'

// This second, closer view is an SVG. The landscape stays fixed while the
// carriage and its hanger move together between the three chapter stops.
function Ridge(){
  return <>
    <rect width="600" height="405" fill="#914e76"/>
    <path fill="#c66875" d="M0 39 190 74 421 54 600 16V405H0Z"/>
    <path fill="#fa926c" d="M0 164 149 133 269 135 420 104 600 80V405H0Z"/>
    <path fill="#ffb476" d="m0 165 174-18 84 6 107-10 235-19v281H0Z"/>
    <circle cx="416" cy="169" r="59" fill="#ffe2a2"/>
    <path fill="#ffe1aa" d="m26 140 117-17 41 2-36 6h64l-95 6Zm351-37 84-19 33 3 48-5-8 6 25 2Zm-17 82 53-7 43 4-41 3Zm-158 23 65-8 21 3 36 2Z"/>
    <path fill="#b65e69" d="m0 283 36-90 63 5 13-26 113 61 47-21 44 14 30-20 42 9 51-26 19 3 32-15 110-20v248H0Z"/>
    <path fill="#7e465d" d="m0 158 30-4 37-32 42 43 23 7 57 62 80 22 44-17 26-9 56-31 11-15 16 6 35-30 39 21 42-61 62-21v306H0Z"/>
    <path fill="#ffcb94" d="m0 159 31-6 35-33 41 42 27 10 45 51-56-32 6-6-34-15-29-37-26 38-16-6Zm339 73 55-34 11-16 17 7 35-31 39 22-29-4-5-8-16 13-12 21-18-8-14 12 5-13-15 12Z"/>
    <path fill="#594064" d="m0 124 62 57 20 6 36 37 65 29 30 21 39 5 59-11 72-14 43-20 56-40 66-62 52-15v288H0Z"/>
    <path fill="#392849" d="m0 223 51 18 79 9 77 31 71 27 47-6 34-23 101-30 62-65 78-55v276H0Z"/>
    <path fill="#e58a88" d="m0 255 80 5 43 14 70 12 74 16 68 4 58-12 33-1 78-53 96-22v187H0Z"/>
    <path fill="#ffbe91" d="m0 252 68 9 65 17 85 14 61 20-52-10-23 1-89-19Zm285 64 53-4 42-14 29-3 50-13 141-65v19l-105 48-30 3-83 23Z"/>
    <path fill="#342741" d="M0 235q119 33 182 73l141 37 130-40 147-83v183H0Z"/>
    <path fill="#a6758c" d="m0 292 168 20 92 33 40 9 42-6 131-58 95-12 32-9v136H0Z"/>
    <path fill="#e8a7a0" d="m0 288 119 5 90 46-56-15-34-13L0 300Zm276 74 112-39 61-35-16 19-73 37Zm86-7 238-80v34L411 348Z"/>
  </>
}

function Forest({id}){
  return <>
    <defs>
      <g id={id}>
        <path d="M-2-11h4V3h-4ZM0-80-10-53-6-55-14-40-8-42-20-24-11-27-24-9-9-13 0-11 18-8 14-13 24-12 12-26 19-25 10-39 15-37 7-53 11-51Z" fill="#251931"/>
        <path d="m0-77-8 21 7-4 3-6Zm-5 25-7 10 7-2 4-5-6 2Zm-3 14-10 13 12-5 6-6-11 5Zm-3 15-11 12 12-6 4-5Z" fill="#ba8497"/>
      </g>
    </defs>
    {Array.from({length:25},(_,i)=>{
      const x=i*26-12,h=Math.abs(x-300)/300
      return <use key={i} href={'#'+id} transform={'translate('+x+' '+(374-h*63)+') scale('+(.37+h*(.76+(i*13%9)/6))+')'}/>
    })}
    <path fill="#251931" d="m0 292 157 35 134 41 102-13 151-55 56-5v110H0Z"/>
    <path fill="#7f617d" d="m0 292 162 42 59 27-94-17 32 10-49-4L0 320Zm371 77 136-47 93-15-112 32-77 32Z"/>
    <path fill="#efaa98" d="m0 289 164 45-65-8 21 9-69-22-51-5Zm383 77 138-58 79-10v9l-91 14Z"/>
    {[[-3,358,3.4],[66,379,1.9],[113,397,1.23],[545,398,2.5],[594,376,3.42]].map(([x,y,s])=>
      <use key={x} href={'#'+id} transform={'translate('+x+' '+y+') scale('+s+')'}/>)}
  </>
}

export default function Alpine({stop=1}){
  const tree=useId()
  return <div className="alpine" aria-hidden="true">
    <svg viewBox="0 0 600 405" preserveAspectRatio="xMidYMid slice" focusable="false">
      <Ridge/>
      <Forest id={tree}/>
      <path d="M0 177 600 51" stroke="#321f37" strokeWidth="3"/>
      <path d="M0 172 600 46" stroke="#321f37" strokeWidth="1.25"/>
      <g className="cable-car" style={{transform:'translate('+(208+stop*92)+'px,'+(133.32-stop*19.32)+'px)'}}>
        <g className="cabin">
          <path d="m-16 3 32-6M0 0l-10 24 10 11v10" fill="none" stroke="#301b33" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round"/>
          <path d="M-39 49v-7h79v7" fill="#301b33"/>
          <path d="M-45 54q1-7 10-7H33q10 0 11 7l6 34-7 24q-2 7-12 7h-64q-9 0-11-7l-7-24Z" fill="#fa4c26" stroke="#311c35" strokeWidth="3"/>
          <path d="M16 48h17q10 0 11 7l6 33-7 24q-2 6-12 6H15l6-28Z" fill="#b72b26"/>
          <path fill="#351f38" d="m-39 58-5 28h25V58Zm26 0v28h27l-2-28Zm35 0 3 28h18l-5-28Z"/>
          <path d="m-38 59-3 20 17-20Zm26 0v18L5 59Zm36 0 1 14 9-14Z" fill="#e8ae95"/>
          <path d="M-48 94h95M-38 111h48" stroke="#fff5dc" strokeWidth="4"/>
          <path d="M-30 121h58" stroke="#321e37" strokeWidth="5"/>
          <path d="M-38 44q4-8 14-6l16 1q6-5 15-1l15 1q14-3 18 6Z" fill="#fff2d8"/>
        </g>
      </g>
    </svg>
  </div>
}
