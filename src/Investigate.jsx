import React,{useState,useRef,useEffect} from 'react'
import {evidence,validateAnswer} from './investigation.js'

export default function Investigate({repo,id,line,post,open}){
  const [question,write]=useState(''),[packs,review]=useState([]),[steps,set]=useState([])
  const [issue,error]=useState(''),[busy,wait]=useState(false),request=useRef()
  useEffect(()=>()=>request.current?.abort(),[])
  async function ask(){
    const controller=new AbortController()
    request.current=controller
    wait(true);error('')
    try{
      const result=await post('ask',{question,context:JSON.stringify(packs)},controller.signal)
      if(!controller.signal.aborted)set(validateAnswer(result.answer,packs))
    }catch(e){error(controller.signal.aborted?'Stopped.':e.message)}
    finally{wait(false)}
  }
  return <>
    <form onSubmit={e=>{
      e.preventDefault();set([])
      const found=evidence(repo,id,line,question)
      review(found);error(found.length?'':'No shareable excerpts found.')
    }}>
      <input required maxLength={1000} disabled={busy} value={question} onChange={e=>{write(e.target.value);review([]);set([])}} placeholder="Ask about this code"/>
      <button disabled={busy}>Review</button>
    </form>
    {!!packs.length&&<><p>The listed excerpts and your question go to US Bedrock. Usage charges apply.</p>
      {packs.map(p=><details key={p.key}><summary>{p.key} · {p.id} · L{p.line}</summary><pre>{p.text}</pre>
      <button disabled={busy} onClick={()=>{review(packs.filter(x=>x!==p));set([])}}>Exclude</button></details>)}
      {busy?<button onClick={()=>request.current.abort()}>Cancel</button>:<button className="primary" onClick={ask}>Send {packs.length} excerpts</button>}
    </>}
    <p role="alert">{issue}</p>
    {steps.map((s,i)=><article key={i}><button onClick={()=>open(s.id,s.line)}>{s.label} · {s.id} · L{s.line}</button>{s.caption}</article>)}
  </>
}
