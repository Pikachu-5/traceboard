import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ChevronDown} from 'lucide-react'
import {frame,place} from './board.js'
import {layoutView} from './repoViews.js'
import {drawSketch} from './sketchView.js'

// A recipient sees the drawing without applying it to an editable canvas.
// Rebuild from their own authorized source; no URLs, images or scripts load
// from the shared manifest. Only the currently selected layer is laid out.
export default function BoardPreview({repo,book}) {
  const {canvas,proposal}=book.context
  const [selected,choose]=useState(0),[expanded,toggle]=useState(false),[status,setStatus]=useState('')
  const image=useRef(null)
  const layers=useMemo(()=>{
    const rows=new Map()
    function add(layer,view='architecture') {
      const key=JSON.stringify([layer,view])
      if(!rows.has(key))rows.set(key,{layer,view,marks:[],pins:[]})
      return rows.get(key)
    }
    add(canvas.layer,canvas.camera?.view)
    for(const mark of canvas.marks)add(mark.layer,mark.view).marks.push(mark)
    for(const pin of canvas.pins)add(pin.layer,pin.view).pins.push(pin)
    return [...rows.values()]
  },[canvas])
  const entry=layers[selected] || layers[0]
  useEffect(()=>{
    if(!expanded)return
    let live=true
    const [pivot,scope]=JSON.parse(entry.layer)
    setStatus('Rebuilding the preview from your copy…')
    layoutView(repo,pivot,scope,{view:entry.view,proposal,focusId:book.session?.cursor?.id,
      steps:book.context.investigation?.steps||[],targets:[]}).then(raw=>{
      if(!live || !image.current)return
      const graph=place(raw,entry.pins)
      const box=frame(graph,entry.marks)
      drawSketch(image.current,{...graph,ink:entry.marks,wanted:new Set(),
        bounds:{left:box.x,top:box.y,width:box.width,height:box.height}})
      setStatus('')
    }).catch(()=>{if(live)setStatus('Preview unavailable. Review the file references and design notes below.')})
    return ()=>{live=false}
  },[expanded,repo,book,entry])
  return <details onToggle={event=>toggle(event.currentTarget.open)}>
    <summary><ChevronDown/>Preview drawing without editing</summary>
    {layers.length>1 && <label className="nt-field">Drawing layer
      <select value={selected} onChange={e=>choose(Number(e.target.value))}>
        {layers.map((row,i)=><option value={i} key={i}>{row.view} · {JSON.parse(row.layer).find(Boolean)||'overview'}</option>)}
      </select>
    </label>}
    {status && <p role="status">{status}</p>}
    <canvas aria-label="Read-only drawing preview" width="1024" height="768" ref={image} hidden={!!status}
      style={{width:'100%',height:'auto'}}/>
    <small>Reconstructed from indexed files · {entry.view} · {entry.marks.length} marks · {entry.pins.length} pins</small>
  </details>
}
