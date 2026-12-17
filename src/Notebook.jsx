import React,{useState,useEffect} from 'react'
import {handoff,trace,compare,download} from './evidence.js'
import {X,BookOpen} from 'lucide-react'

export default function Notebook({repo,focus,line,open,delta}){
  const key='traceboard:'+JSON.stringify([repo.name,repo.revision])
  const [visible,show]=useState(false),[caption,write]=useState(''),[issue,error]=useState('')
  const [steps,setSteps]=useState(()=>{try{if(repo.hosted)return [];return handoff(repo,JSON.parse(localStorage.getItem(key)))}catch{return []}})
  const [runs,setRuns]=useState([]),[diff,setDiff]=useState([]),[cursor,play]=useState(-1)
  const manifest=steps=>({type:'handoff',version:1,name:repo.name,revision:repo.revision,steps})
  function save(next){
    try{
      if(repo.hosted){if(next.length)handoff(repo,manifest(next))}
      else if(next.length) localStorage.setItem(key,JSON.stringify(manifest(handoff(repo,manifest(next)))))
      else localStorage.removeItem(key)
      setSteps(next);write('');error('');play(-1)
    }catch(e){error(e.message)}
  }
  useEffect(()=>{
    if(cursor<0)return
    const step=steps[cursor]
    if(!step){play(-1);return}
    open(step.id,step.line)
    const timer=setTimeout(()=>play(cursor+1),4500)
    return ()=>clearTimeout(timer)
  },[cursor,steps])
  async function read(file){
    if(!file)return
    try{
      if(file.size>1000000) throw Error('Maximum file size is 1 MB.')
      const data=JSON.parse(await file.text())
      if(data.type==='handoff'){
        const next=handoff(repo,data)
        if(!steps.length||confirm('Replace your saved chapters for this revision?')) save(next)
      }else{
        const run=trace(repo,data)
        const next=runs.length===1?[runs[0],run]:[run]
        setDiff(next.length===2?compare(...next):[])
        setRuns(next)
      }
      error('')
    }catch(e){error(e.message)}
  }
  const jump=e=>{play(-1);open(e.id,e.line)}
  return <>
    <button className="notebook" onClick={()=>show(!visible)} title="Handoff and traces"><BookOpen/>Handoff</button>
    {visible&&<section className="notes">
      <header><strong>Handoff · {repo.revision.slice(0,8)}</strong><button title="Close handoff" onClick={()=>{show(false);play(-1)}}><X/></button></header>
      {delta.length>0&&<details><summary>{delta.length} files changed · full re-index</summary>{delta.map(d=><p key={d.id}>{d.kind} · {d.id}</p>)}<p>Earlier chapters stay with their original revision.</p></details>}
      <p>{focus?focus+' · L'+line:'Select source to add a chapter.'} {repo.hosted?'Session only. Export before closing.':'Saved in this browser.'} Exports include paths and notes only.</p>
      <textarea aria-label="Chapter note" placeholder="What matters here? Record a decision or next step." maxLength={1500} value={caption} onChange={e=>write(e.target.value)}/>
      <div className="row"><button className="primary" disabled={!focus||!caption.trim()} onClick={()=>save([...steps,{id:focus,line,caption}])}>Add chapter</button>
      <button disabled={!steps.length} onClick={()=>play(cursor<0?0:-1)}>{cursor<0?'Play':'Stop'}</button>
      <button disabled={!steps.length} onClick={()=>download('handoff.json',JSON.stringify(manifest(steps),null,2))}>Export</button></div>
      {steps.map((s,i)=><div key={i} className={'row '+(i===cursor?'chosen':'')}><button onClick={()=>jump(s)}>{i+1}. {s.id} · L{s.line}<br/>{s.caption}</button><button title="Remove chapter" onClick={()=>save(steps.filter((_,j)=>j!==i))}><X/></button></div>)}
      <label className="folder">Import handoff or trace<input type="file" hidden accept=".json" onChange={e=>{read(e.target.files[0]);e.target.value=''}}/></label>
      <span role="alert">{issue}</span>
      {runs.length>0&&<><b>External evidence · unverified</b><p>Events follow input order. Sequence numbers are local to each worker.</p></>}
      {runs.map(run=><details key={run.runId}><summary>{run.origin} · {run.runId} {run.gap?'· sequence gaps':''}</summary>{run.events.map(e=><button key={e.eventId} disabled={!e.mapped} onClick={()=>jump(e)}>{e.worker} #{e.sequence} · {e.kind} · {e.summary}{!e.mapped?' · unmapped':''}</button>)}</details>)}
      {runs.length===2&&<><b>{diff.length} different or unmatched events</b>{diff.map(([a,b],i)=><p key={i}>{(a||b).symbol} · {a?.summary??'Missing'} → {b?.summary??'Missing'}</p>)}</>}
    </section>}
  </>
}
