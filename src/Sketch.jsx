import React,{useState,useEffect,useRef,useMemo} from 'react'
import {WandSparkles} from 'lucide-react'
import {drawSketch,sketchView} from './sketchView.js'
import {reviewedModel} from './workspace.js'

export default function Sketch({repo,marks,graph,post,open,close,onSketch}) {
  const [result,set]=useState(null),[busy,wait]=useState(false)
  const [all,setAll]=useState(false),[names,setNames]=useState(false)
  const [id,choose]=useState(''),[caption,edit]=useState(''),[issue,warn]=useState('')
  const canvas=useRef(null),request=useRef(null)
  const view=useMemo(()=>sketchView(graph,marks,all),[graph,marks,all])
  const {nodes,wanted,unsafe}=view
  useEffect(()=>{
    drawSketch(canvas.current,view,names)
    set(null);wait(false);warn('');edit('')
    choose(wanted.size===1 ? [...wanted][0] : '')
    return ()=>{request.current?.abort();request.current=null}
  },[view,names])
  const selected=nodes.some(n=>n.id===id) && Object.hasOwn(repo.files,id)
  async function recognize(){
    if(request.current||unsafe||!nodes.length)return
    const c=request.current=new AbortController()
    wait(true);warn('')
    try{
      const image=canvas.current.toDataURL().split(',')[1]
      const data=await post('sketch',{image,count:nodes.length,consent:true},c.signal)
      if(c.signal.aborted)return
      if(!Number.isInteger(data.index)||data.index< -1||data.index>=nodes.length||
        typeof data.caption!=='string'||!data.caption.trim()||data.caption.length>500)
        throw Error('No valid interpretation. Choose a target below or redraw the gesture.')
      set(data);edit(data.caption)
      // An ambiguous gesture never auto-picks a file, even if vision guessed one.
      choose(wanted.size>1?'':nodes[data.index]?.id||'')
    }catch(e){if(!c.signal.aborted)warn(e.message)}
    finally{if(request.current===c){wait(false);request.current=null}}
  }
  return <div className="sketch" role="region" aria-label="Review your sketch">
    <strong>Review your sketch</strong>
    <canvas width="1024" height="768" ref={canvas} aria-label="Diagram image for Bedrock"/>
    <div className="row">
      {marks.length>1&&<label className="row"><input type="checkbox" checked={all} disabled={busy} onChange={e=>setAll(e.target.checked)}/>All ink in layer</label>}
      <label className="row"><input type="checkbox" checked={names} disabled={busy} onChange={e=>setNames(e.target.checked)}/>Show file names</label>
    </div>
    <p>Only this {all?'layer':'gesture'} preview goes to {reviewedModel(repo,'sketch')}. Review any ink and labels. Charges apply.</p>
    {unsafe&&<p role="alert">Remove possible credentials from your labels before sharing.</p>}
    {issue&&<p role="alert">{issue}</p>}
    {result&&<>
      <p role="status">{result.caption}</p>
      {result.usage&&<small>{result.reused?'Reused response':result.usage.totalTokens!=null?result.usage.totalTokens+' tokens':'Usage unavailable'}
        {!result.reused&&Number.isFinite(result.usage.estimatedUsd)?' · est. $'+result.usage.estimatedUsd.toFixed(5):''}</small>}
    </>}
    {!busy&&<div className="ink-correction">
      {wanted.size>1?<small>Several files match the ink. Pick one of the highlighted boxes or correct the target.</small>:
        result?.index===-1&&<small>Unclear target. Choose a file or redraw the gesture.</small>}
      <label>Sketch target
        <select value={id} onChange={e=>choose(e.target.value)}>
          <option value="">Choose a file</option>
          {nodes.map((n,i)=><option key={n.id} value={n.id}>{i} · {n.id}{result?.index===i?' (suggested)':wanted.has(n.id)?' (marked)':''}</option>)}
        </select>
      </label>
      {onSketch&&<label>Edit interpretation
        <input maxLength={1000} placeholder="What does this part do?" value={caption} onChange={e=>edit(e.target.value)}/>
      </label>}
      <div className="row">
        <button disabled={!selected} onClick={()=>{open(id);close()}}>Focus file</button>
        {onSketch&&<button className="secondary" disabled={!selected} onClick={()=>{onSketch(id,caption.trim());close()}}>Trace selection</button>}
      </div>
    </div>}
    <div className="row">
      <button className="primary" onClick={recognize} disabled={busy||unsafe||!nodes.length}><WandSparkles/>{busy?'Interpreting…':'Send to Bedrock'}</button>
      <button onClick={()=>{request.current?.abort();close()}}>{busy?'Stop':'Dismiss'}</button>
    </div>
  </div>
}
