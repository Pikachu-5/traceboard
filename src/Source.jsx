import React,{useEffect,useState,useRef} from 'react'
import Investigate from './Investigate.jsx'
import Voice from './Voice.jsx'
import Patch from './Patch.jsx'
import {X,Sparkles} from 'lucide-react'
export default function Source({repo,id,line,open,post}){

  const [editing,edit]=useState(false)
  const code=repo.files[id].split('\n'), ref=useRef(null)
  const file=repo.nodes.find(n=>n.id===id)
  useEffect(()=>{ref.current?.scrollIntoView({block:'center'})},[id,line])
  const start=Math.max(0,line-21)
    const context=id+'\n'+code.slice(start,start+80).map((s,i)=>(i+start+1)+' '+s).join('\n').slice(0,15000)

  return <aside className="source">
    <header><strong>{id}</strong><button onClick={()=>edit(!editing)}>{editing?'View':'Edit copy'}</button><button title="Close source" onClick={()=>open(null)}><X/></button></header>
    {editing?<Patch repo={repo} id={id} close={()=>edit(false)}/>:<>
    <select value="" onChange={e=>open(id,Number(e.target.value))}><option value="" disabled>Jump to symbol ({file.symbols.length})</option>{file.symbols.map((s,i)=><option key={i} value={s.line}>{s.name} · L{s.line}</option>)}</select>
    <pre>{code.map((s,i)=><div key={i} ref={i+1===line?ref:null} className={i+1===line?'current':''} onClick={()=>open(id,i+1)}><span>{i+1}</span>{s}</div>)}</pre>
    <section><b><Sparkles/> Amazon Ergo</b>
    {repo.enabled?<><Voice key={line} excerpt={context}/><Investigate key={line} {...{repo,id,line,open,post}}/></>:<p>Bedrock is off. Source stays local.</p>}</section></>}
  </aside>
}
