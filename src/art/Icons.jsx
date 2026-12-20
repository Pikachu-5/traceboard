import React from 'react'
import mark from './mark.svg?raw'

export function TraceMark(){
  return <span className="trace-mark" aria-hidden="true" dangerouslySetInnerHTML={{__html:mark}}/>
}

// All view glyphs share the same 20-unit drawing grid and squared junctions.
const strokes={
  snow:'M10 1v18M2.2 5.5l15.6 9M2.2 14.5l15.6-9M7.6 2.5 10 5l2.4-2.5M7.6 17.5 10 15l2.4 2.5M2.3 8.3l3.4-.8-.9-3.3m10.4 11.6-.9-3.3 3.4-.8M2.3 11.7l3.4.8-.9 3.3M15.2 4.2l-.9 3.3 3.4.8',
  architecture:'M2 6 10 2l8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4',
  flow:'M2 3h5v5H2zM13 12h5v5h-5zM7 5.5h5q3 0 3 3v.5M2 15h7m-3-3 3 3-3 3',
  dependencies:'M7 2h6v5H7zM2 13h5v5H2zM13 13h5v5h-5zM10 7v3M4.5 13v-3h11v3',
  sequence:'M3 2v16M17 2v16M3 6h10l-2.5-2.5M13 6l-2.5 2.5M17 14H7l2.5-2.5M7 14l2.5 2.5',
  impact:'m10 6 4 4-4 4-4-4zM5 5l-3 3v4l3 3M15 5l3 3v4l-3 3M10 3V1m0 16v2',
  compare:'M7 3H2v14h5M13 3h5v14h-5M10 1v18M4 10h3m6 0h3m-1.5-1.5v3',
  repository:'M4 16V4q0-2 2-2h10v13H6c-3 0-3 3 0 3h10v-3M7 6h6M7 9h4',
  handoff:'M10 17H4V3h12v6M7.5 7h5M7.5 10.5h2M11 14h7m-3-3 3 3-3 3',
  chat:'M2 5q0-2 2-2h12q2 0 2 2v8q0 2-2 2H8l-5 3v-3q-1-.5-1-2zM6 7h8m-8 4h5',
  memory:'M2 4h6l2 2 2-2h6v12h-6l-2 2-2-2H2zM10 6v12M5 8h2m-2 4h2m6-4h2m-2 4h2',
  start:'M4 18V3l4-1 5 2 4-1v9l-4 1-5-2-4 1',
  source:'M7 2H3v16h14V7l-5-5H7m5 0v5h5M8 10l-2 2 2 2m4-4 2 2-2 2',
  locate:'M10 1v4m0 10v4M1 10h4m10 0h4M10 3a7 7 0 1 0 .01 0M10 8l2 2-2 2-2-2z',
  edit:'m3 13 10-10 4 4L7 17l-5 1zM11 5l4 4m-4 8h7',
  folder:'M2 15V4h6l2 2h7v3M2 16l2-7h14l-2 7z'
}

export function Glyph({name,...props}){
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}><path d={strokes[name]}/></svg>
}
