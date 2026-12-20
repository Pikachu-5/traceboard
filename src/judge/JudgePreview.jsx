import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight,ArrowUpRight,BookOpen,ChevronRight,Code2,FileCode2,GitFork,RotateCcw,Snowflake} from 'lucide-react'
import {BoardBrand} from '../BoardBrand.jsx'
import {MentorInk} from '../MentorInk.jsx'
import {files,traces} from './stationSample.js'
import '../style.css'
import './judge-preview.css'

function useNarrow(){
  const [narrow,set]=useState(()=>matchMedia('(max-width: 620px)').matches)
  useEffect(()=>{
    const query=matchMedia('(max-width: 620px)'),change=()=>set(query.matches)
    change();query.addEventListener('change',change)
    return ()=>query.removeEventListener('change',change)
  },[])
  return narrow
}

function Map({trace,selected,select,run}){
  const narrow=useNarrow(),g=useRef(null)
  const [box,setBox]=useState('')
  const fixed=narrow?[365,300]:[800,280]
  const nodes=files.map((file,i)=>({...file,...(narrow?{x:14,y:20+i*101,width:111,height:50}:{x:43+i*254,y:45,width:150,height:60})}))
  useLayoutEffect(()=>{
    // The shared ink layer places notes to avoid source boxes. Fit all of its
    // content on small screens, even if it lands outside the initial viewport.
    const b=g.current?.getBBox();if(!b)return
    const left=Math.min(0,b.x-9),top=Math.min(0,b.y-12)
    setBox([left,top,Math.max(fixed[0],b.x+b.width+12)-left,Math.max(fixed[1],b.y+b.height+14)-top].join(' '))
  },[narrow,trace,run])
  const overlay=trace?{concepts:[{id:trace.id,shape:trace.shape,text:trace.label}],writings:[{id:trace.id,text:trace.note}]}:{concepts:[],writings:[]}
  return <svg className="judge-map" viewBox={box||('0 0 '+fixed.join(' '))} role="group" aria-label="Station log source map. Select a file to read its source.">
    <defs><marker id="jp-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="m1 1 6 3-6 3" fill="none" stroke="currentColor"/></marker></defs>
    <g ref={g}>
      {nodes.slice(1).map((n,i)=>{
        const prev=nodes[i],d=narrow?`M ${prev.x+prev.width/2} ${prev.y+prev.height+2} V ${n.y-7}`:`M ${prev.x+prev.width+2} ${prev.y+prev.height/2} H ${n.x-7}`
        return <path className="jp-link" d={d} key={n.id} markerEnd="url(#jp-arrow)"/>
      })}
      {nodes.map((n,i)=><g key={n.id} className="jp-node" tabIndex="0" role="button" aria-label={'Inspect '+n.id}
        aria-pressed={selected===n.id} transform={`translate(${n.x},${n.y})`} onClick={()=>select(n.id)}
        onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(n.id)}}}>
        <rect width={n.width} height={n.height} rx="8"/>
        <text x="12" y="18" className="jp-node-kind">{'0'+(i+1)+' / '+n.label.toUpperCase()}</text>
        <text x="12" y={narrow?37:40} className="jp-node-file">{n.short}</text>
      </g>)}
      {trace&&<MentorInk key={run} nodes={nodes} overlay={overlay} bounds={{x:4,y:4,width:fixed[0]-8,height:fixed[1]-8}}/>}
    </g>
  </svg>
}

export function JudgePreview(){
  const [turn,setTurn]=useState(null),[run,setRun]=useState(0)
  const [selected,setSelected]=useState({id:'src/http.js',line:3})
  const [showHandoff,setHandoff]=useState(false),board=useRef(null)
  const trace=traces[turn],file=files.find(f=>f.id===selected.id)
  useEffect(()=>{document.title='Station log · Traceboard demo'},[])
  function select(id,line){setSelected({id,line:line||({ 'src/http.js':3,'src/readings.js':1,'db/schema.sql':1 }[id])});setHandoff(false)}
  function play(key){
    const t=traces[key];select(t.id,t.line);setTurn(key);setRun(v=>v+1)
    if(matchMedia('(max-width:620px)').matches&&board.current?.getBoundingClientRect().top<0)
      board.current.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
  }
  return <div className="judge-page">
    <header className="judge-top"><BoardBrand/><a href="/">Workspace sign in <ArrowUpRight aria-hidden="true"/></a></header>
    <main className="judge-main">
      <div className="judge-title"><div><span className="jp-kicker"><Snowflake aria-hidden="true"/> Public walkthrough</span>
        <h1>Follow a winter reading.</h1><p>You just joined Station Log. Find out where a sensor reading goes, then check the code yourself.</p></div></div>
      <div className="judge-grid">
        <section className="jp-board" aria-labelledby="jp-board-title" ref={board}>
          <header className="jp-board-bar"><h2 id="jp-board-title"><GitFork aria-hidden="true"/>station-log</h2><span>Sample repo · 3 files</span></header>
          <div className="jp-paper"><Map trace={trace} selected={selected.id} select={select} run={run}/></div>
          <div className="jp-ask">
            <div className="jp-replay-id"><span aria-hidden="true"/> Guided replay <span className="jp-mid">/</span> <span>No live AI</span></div>
            <p>{trace?'Explore another question or inspect a cited line.':'Pick a question to see the mentor draw on the map.'}</p>
            <div className="jp-questions">{Object.entries(traces).map(([key,t])=>
              <button key={key} type="button" onClick={()=>play(key)} className={turn===key||(!turn&&key==='write')?'jp-hot':''}>
                {turn===key?<RotateCcw aria-hidden="true"/>:<ArrowRight aria-hidden="true"/>}{t.question}</button>)}</div>
          </div>
        </section>
        <section className="jp-evidence" aria-labelledby="jp-evidence-title">
          <header><span className="jp-kicker"><Code2 aria-hidden="true"/> Source notebook</span>
            {trace&&<button type="button" className="jp-handoff" onClick={()=>setHandoff(!showHandoff)}>{showHandoff?'Back to source':'See sample handoff'}<ChevronRight aria-hidden="true"/></button>}</header>
          <h2 id="jp-evidence-title">{showHandoff?'For the next engineer':file.id}</h2>
          {showHandoff?<div className="jp-handoff-view"><BookOpen aria-hidden="true"/><p>{trace.answer}</p><p className="jp-subnote">Example handoff for this replay. No report was requested from Bedrock.</p></div>:
            <div className="jp-source" role="region" aria-label={'Source of '+file.id} tabIndex="0"><pre><code>{file.lines.map((line,i)=>
              <span className="jp-line" data-active={selected.line===i+1||undefined} key={i}><span aria-hidden="true">{i+1}</span>{line||' '}{'\n'}</span>)}</code></pre></div>}
          <div className="jp-context" aria-live="polite" aria-atomic="true">{trace?<><strong>{showHandoff?'Evidence':'Mentor’s route'}</strong>{!showHandoff&&<p>{trace.answer}</p>}
            <div className="jp-cites">{trace.citations.map(([path,line])=><button type="button" key={path+line} onClick={()=>select(path,line)} aria-label={'Read '+path+' line '+line}>
              <FileCode2 aria-hidden="true"/>{path.split('/').pop()}:{line}</button>)}</div></>:
            <p>Each card on the map opens its source here.</p>}</div>
        </section>
      </div>
      <footer className="jp-foot">A bundled example. No account, uploads or model charges.</footer>
    </main>
  </div>
}

createRoot(document.getElementById('root')).render(<JudgePreview/>)
