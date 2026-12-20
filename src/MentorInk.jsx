import React,{useId,useMemo} from 'react'
import {layoutMentorInk} from './mentorInkLayout.js'
import './mentor-ink.css'

// Single-line pen alphabet, designed for this canvas. Each glyph is drawn
// along its centerline; this isn't a typewriter reveal or an animated font download.
const pen={
  a:'M4.5 4Q2 2 .8 5.2Q-.4 9 2 8Q3 7.7 4.5 4L4.2 8',
  b:'M1.1 .6L.6 8Q1.5 4.2 3.1 3.7Q5.7 3 4.7 6Q3.7 9 1 8',
  c:'M4.7 4.3Q3 2.7 1.3 4.6Q-.7 7.5 1.4 8.1Q3 8.7 4.6 7.2',
  d:'M4.4 4.2Q2.1 3 1 5Q-.3 8.8 2.1 8Q3 7.7 4.3 5L5 .3L4.1 8.1',
  e:'M.6 6.2Q5 6 4.4 4.4Q3.2 2.3 1.2 4.8Q-.8 8.1 1.7 8.3Q3.4 8.6 4.8 7.2',
  f:'M4.7 .8Q2 .2 2 3L1.3 10M.1 4.4L4 4.1',
  g:'M4.5 4.1Q2.8 2.9 1.2 5Q-.4 8.5 1.9 8Q3.6 7 4.5 4L3.6 9.3Q3 12 .4 10.4',
  h:'M1.4 .5L.7 8.2Q3.6 2.2 4.6 4Q5.1 4.8 4.2 8',
  i:'M2.7 3.8L2.1 8M2.9 1.2l.1 .1',j:'M3.9 3.8L3.1 9.3Q2.6 11.9 .4 10.4M4 1.1l.1 .1',
  k:'M1.5 .5L.8 8.2M4.9 3.7L1.4 6.1L4.6 8.3',l:'M2.7 .5L2 7.4Q2 8.3 3.3 8',
  m:'M.6 4L.2 8Q2.1 2.5 2.7 4.3L2.5 7.9Q4 3.3 5.3 3.9L5.1 8',
  n:'M.9 3.9L.4 8Q2.3 3.1 4 3.8Q5 4 4.3 8',
  o:'M4.3 4Q2.1 2.8 1.1 4.9Q-.3 7.9 1.9 8.3Q4.4 8.6 4.7 5.6Q4.7 4.1 3.4 3.9',
  p:'M1.1 4L.3 10.9M.9 6.2Q3 2.5 4.6 4.1Q6 6.4 3.6 7.8Q2.4 8.4 1 7.7',
  q:'M4.6 3.8Q2.8 3.1 1.3 4.8Q-.8 8.5 1.7 8.2Q3.4 7.6 4.4 4.4L3.9 10.7',
  r:'M1 4L.4 8Q1.9 2.8 4.7 4.1',s:'M4.7 4.1Q2.1 2.8 1.2 4.3Q.3 5.5 3.3 6.2Q5.3 7.3 3.2 8.1Q1.8 8.7 .4 7.7',
  t:'M2.8 1.7L2.2 6.9Q2.1 8.8 4 7.9M.4 4.2L4.6 4',u:'M1.1 4Q-.4 9 1.9 8Q3.6 7.3 4.7 3.8L4.2 8',
  v:'M.8 4L2.2 8L5 3.9',w:'M.3 4L1 8L3 4.9L3.8 8L5.7 3.8',
  x:'M1 4L4.6 8M4.7 3.9L.5 8.2',y:'M.8 4L2.5 7.9M4.9 3.8L2.8 8.2Q1.9 10.8 .4 10.8',
  z:'M.9 4L4.8 3.9L.7 8L4.8 7.9',
  A:'M.2 8L3 .7L5.3 8M1.1 5.3L4.6 5.2',B:'M.7 8L1.1 1Q5 .2 5 2.5Q4.9 4.2 1 4.7Q5.6 3.7 5.1 6Q4.9 8.5 .9 8',
  C:'M5 1.8Q1.3-.4 .7 4.2Q-.3 9.6 5 7.6',D:'M.7 8L1.1 1Q5 .4 5.2 3.8Q5.7 8.1 .8 8',
  E:'M5.1 1L1.1 1.3L.8 8L5 7.8M1 4.7L4 4.5',F:'M.8 8L1.2 1.2L5.1 1M1 4.6L4.1 4.4',
  G:'M5.1 1.7Q.4-.2 .6 5Q.4 9.5 4.9 7.5L5 4.8L3.2 4.9',H:'M1 1L.7 8M5.1 .9L4.8 8M.9 4.6L5 4.3',
  I:'M1.3 1.2L4.3 1M2.9 1.1L2.5 7.9M.9 8.1L4.2 7.9',J:'M4.4 .9L4.2 6.2Q4 9.5 .6 7',
  K:'M1 .9L.8 8M5 1L1 4.7L5 8',L:'M1.2 .9L.8 8L5 7.8',
  M:'M.3 8L.8 1L2.8 5.1L5.3 .9L5.2 8',N:'M.7 8L1 1L4.8 8L5.2 .8',
  O:'M3.6 1Q.6 .4 .6 4.9Q.2 8.3 2.7 8.1Q5.6 8 5.2 3.7Q5.1 1.2 3.4 1',
  P:'M.8 8L1.1 1.1Q5.7 .1 5 3.2Q4.8 5.3 1 5',Q:'M3.6 1Q.6 .4 .6 4.9Q.2 8.3 2.7 8.1Q5.6 8 5.2 3.7Q5.1 1.2 3.4 1M3.3 6.8L5.7 9',
  R:'M.8 8L1.1 1.1Q5.7 .1 5 3.2Q4.8 5.3 1 5L5.3 8',S:'M5 1.5Q1.3-.2 .9 2.5Q.6 4 3 4.5Q6 5.4 4.6 7.2Q3.1 9.1 .5 7.5',
  T:'M.3 1.4L5.6 1M3 1.1L2.5 8',U:'M.9 1L.7 5.9Q.4 8.3 2.8 8.1Q4.9 8.1 5 5.8L5.3 1',
  V:'M.6 1L2.5 8L5.4 .9',W:'M.2 1L.9 8L3 4L4.3 8L5.8 .9',X:'M.8 1L5 8M5.3 .9L.4 8',
  Y:'M.6 1L2.8 4.9L5.3 1M2.8 4.9L2.5 8',Z:'M.8 1.3L5.2 1L.6 8L5.1 7.8',
  '0':'M3.6 1Q.6 .6 .6 4.7Q.5 8.5 2.8 8Q5.4 8 5.2 4Q5.4 1 3.6 1',
  '1':'M.9 2.8L3 1L2.6 8M.8 8L4.5 7.9','2':'M.7 2.7Q2-1 4.7 1.8Q6 3.8 .7 8L5.1 7.9',
  '3':'M1 1.6Q6-.4 4.5 3Q4 4.5 2 4.6Q6.3 3.9 4.9 6.7Q3.7 9 .6 7.7',
  '4':'M4.4 8L4.8 1L.4 5.8L5.7 5.5','5':'M5.2 1.1L1.1 1.3L.8 4.4Q5.6 2.8 4.9 6Q4.1 9 1 7.8',
  '6':'M4.8 1Q1 1 .7 5.7Q.5 8.1 2.9 8Q5.4 8 4.8 5.5Q4.6 3.8 1 5.1',
  '7':'M.6 1.3L5.2 1L2 8','8':'M3.2 4.5Q-.7 2.6 1.6 1.2Q5.9-.3 4.8 2.8Q4.5 3.7 2.7 4.5Q-.3 6 .9 7.5Q2.6 9.1 4.5 7.6Q6.3 5.9 3.2 4.5',
  '9':'M4.7 4Q4.7 .3 1.9 1.2Q-.2 2.4 1.1 4.4Q3 6.2 4.9 3.4Q4.6 7.3 1.8 8',
  '.':'M2.5 8l.1 .1',',':'M2.8 7.7l-.9 1.8',':':'M2.8 4l.1 .1M2.5 7.8l.1 .1',
  '-':'M.6 5.2L4.9 5','/':'M.4 8.4L5.4 .8',"'":'M2.8 1L2.4 3','?':'M.7 2.7Q2-1 4.8 1.9Q5.6 3.1 3.3 4.6Q2.5 5.2 2.5 6M2.5 8l.1 .1',
  '!':'M3.1 .9L2.6 5.8M2.5 8l.1 .1','(':'M4.5 .6Q.2 4.3 3.6 9',')':'M1.3 .6Q5.6 4.2 1.8 9'
}
const icons={
  database:['M-24 -12C-24 -22 24 -22 24 -12C24 -2 -24 -2 -24 -12Z','M-24 -12L-24 12C-24 22 24 22 24 12L24 -12','M-24 .5C-22 10 22 10 24 0'],
  service:['M-23 -15Q-25 -15 -25 -11L-25 12Q-25 16 -21 16L21 16Q25 16 25 12L25 -12Q25 -16 21 -15Z','M-24 -6L24 -6','M-17 -10l2 0M-11 -10l2 0M-7 1L-12 5L-7 9M4 1L9 5L4 9'],
  queue:['M-25 -13L22 -14Q25 -14 25 -9L24 12L-24 13Z','M-13 -10L-13 10M-2 -10L-2 10M9 -10L9 10','M-32 0L-22 0M-26 -4L-22 0L-26 4'],
  client:['M-21 -15L20 -16Q23 -16 23 -13L22 10L-23 11L-22 -12Z','M-4 11L-5 17M4 11L5 17M-11 18L12 17','M-15 2L-5 -5L5 -1L15 -8']
}
function InkLine({value,x,y,delay=0,width}){
  const mask='ink-'+useId()
  const chars=Array.from(value)
  const scale=Math.min(1.52,width/(chars.length*6.15||1))
  // Non-Latin text should remain readable in the user's script.
  if(chars.some(c=>c!==' '&&!pen[c]))return <g>
    <defs><mask id={mask} maskUnits="userSpaceOnUse" x={x-width/2-2} y={y-14} width={width+4} height="38">
      <path className="mentor-sweep" d={'M'+(x-width/2-2)+' '+(y+4)+'h'+(width+4)} stroke="white" strokeWidth="38" pathLength="1" style={{'--pen-wait':delay+'ms'}}/>
    </mask></defs>
    <text className="mentor-unicode" mask={'url(#'+mask+')'} x={x} y={y+10} textAnchor="middle" fontSize={Math.min(14,width/Math.max(1,chars.length))} fill="#174d45">{value}</text>
  </g>
  return <g transform={'translate('+(x-(chars.length*6.15-1)*scale/2)+' '+y+') scale('+scale+')'} aria-hidden="true">
    {chars.map((c,i)=>c===' '?null:<path key={i} className="mentor-stroke mentor-letter" fill="none" stroke="#155347" strokeWidth="1.08" d={pen[c]} transform={'translate('+i*6.15+' '+(i%5===2?-.15:0)+')'} pathLength="1" style={{'--pen-wait':(delay+i*16)+'ms'}}/>)}
  </g>
}
export function MentorInk({nodes,overlay,bounds}){
  const marks=useMemo(()=>layoutMentorInk(nodes,overlay,bounds),[nodes,overlay,bounds])
  return <g className="mentor-ink" pointerEvents="none">
    {marks.map(({shape,text,id,lines,x,y,width,height,tether})=>{
      const name=shape?'Concept sketch: '+text+' ('+shape+'), anchored to '+id:'Canvas note: '+text+'; anchored to '+id
      return <g key={JSON.stringify([id,shape,text])} role="img" aria-label={name} className={shape?'mentor-concept':'mentor-writing'} data-shape={shape||undefined}>
        <title>{name}</title>
        {tether&&<path d={tether} className="mentor-thread" fill="none"/>}
        <g transform={'translate('+x+' '+y+')'}>
          <path className="mentor-paper" d={'M4 2 Q'+width/2+' -1 '+(width-3)+' 2 L'+(width-1)+' '+(height-4)+' Q'+(width/2)+' '+(height+1)+' 2 '+(height-3)+'Z'} fill="#faf7ed" opacity=".96"/>
          {shape&&<><text className="mentor-key" x={width/2} y="12" textAnchor="middle" fill="#53675e" fontSize="8.8" letterSpacing="1.35" fontFamily="system-ui,sans-serif" fontWeight="650">CONCEPT SKETCH</text>
            <g transform={'translate('+width/2+' 40)'} aria-hidden="true">{icons[shape]?.map((d,j)=><path key={d} className="mentor-stroke mentor-glyph" fill="none" stroke="#155347" strokeWidth="2.15" pathLength="1" d={d} style={{'--pen-wait':(j*95)+'ms'}}/>)}</g></>}
          {lines.map((value,j)=><InkLine key={j} value={value} x={width/2} y={(shape?63:5)+j*16} width={width-12} delay={(shape?250:40)+j*160}/>)}
        </g>
      </g>
    })}
  </g>
}

