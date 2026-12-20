// Adapted from React Bits Rewrite Diff for literal, whitespace-sensitive code.
// Decisions stay in this dialog until the user explicitly updates the draft.
import React,{useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Check,ChevronLeft,ChevronRight,Undo2,X} from 'lucide-react'
import {compare} from './rewrite.js'
import './rewrite.css'

function visible(text){
  return text.trim()?text:text.replaceAll(' ','␣').replaceAll('\t','⇥').replaceAll('\r','␍').replaceAll('\n','↵\n')
}

export default function RewriteDiff({id,original,suggestion,close,update}){
  const {parts,count}=useMemo(()=>compare(original,suggestion),[original,suggestion])
  const [history,setHistory]=useState([])
  const [active,move]=useState(0)
  const dialog=useRef(null),current=useRef(null),apply=useRef(null),accept=useRef(null)
  const decisions=new Map(history.map(edit=>[edit.id,edit.accept]))
  const pending=Array.from({length:count},(_,i)=>i).filter(i=>!decisions.has(i))
  const index=pending.indexOf(active),complete=!pending.length
  const step=dir=>move(pending[(index+dir+pending.length)%pending.length])
  function decide(accept){
    if(complete)return
    setHistory([...history,{id:active,accept}])
    move(pending[index+1]??pending[0])
  }
  function revert(){
    if(!history.length)return
    move(history.at(-1).id)
    setHistory(history.slice(0,-1))
  }
  function finish(){
    const result=parts.map(part=>decisions.get(part.id)?part.after:part.before).join('')
    update(result)
    close()
  }
  useLayoutEffect(()=>{
    const el=dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  useLayoutEffect(()=>{
    current.current?.scrollIntoView({block:'center'})
    if(complete)apply.current?.focus({preventScroll:true})
    else if(!history.length||document.activeElement===document.body)accept.current?.focus({preventScroll:true})
  },[active,history,complete])
  return <dialog className="rewrite-diff" ref={dialog} aria-labelledby="rewrite-title"
    onCancel={e=>{e.preventDefault();close()}}
    onKeyDown={e=>{
      if(pending.length>1&&['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();step(e.key==='ArrowLeft'?-1:1)
      }
    }}>
    <header>
      <h2 id="rewrite-title">Review edits</h2>
      <button onClick={close} aria-label="Cancel review"><X/></button>
    </header>
    <p>{id}</p>
    <div className="row">
      <strong role="status">{complete?'All edits reviewed':pending.length+' remaining'}</strong>
      <div className="fields">
        <button disabled={!history.length} onClick={revert}><Undo2/>Undo decision</button>
        <button disabled={pending.length<2} onClick={()=>step(-1)} aria-label="Previous edit"><ChevronLeft/></button>
        <button disabled={pending.length<2} onClick={()=>step(1)} aria-label="Next edit"><ChevronRight/></button>
      </div>
    </div>
    <pre aria-label="Edit preview" tabIndex={0}>{parts.map(({id,before,after},i)=>{
      if(id<0)return before
      if(decisions.has(id))return <span key={i} className="resolved">{decisions.get(id)?after:before}</span>
      return <button key={i} aria-pressed={active===id} ref={active===id?current:null}
        aria-label={'Select edit '+(id+1)} onClick={()=>move(id)}>
        {before&&<del>{visible(before)}</del>}{after&&<ins>{visible(after)}</ins>}
      </button>
    })}</pre>
    <p>Decisions only change the working copy once you confirm. Your repository stays untouched.</p>
    <footer className="row">
      <button onClick={close}>Cancel</button>
      {complete?<button ref={apply} className="primary" onClick={finish}>Update working copy</button>:
        <div className="fields">
          <button className="secondary" onClick={()=>decide(false)}><X/>Reject</button>
          <button ref={accept} className="primary" onClick={()=>decide(true)}><Check/>Accept</button>
        </div>}
    </footer>
  </dialog>
}
