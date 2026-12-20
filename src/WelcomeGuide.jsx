import React,{useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,FolderOpen,X} from 'lucide-react'
import ChapterRail from './micro/ChapterRail.jsx'
import TiltedCard from './micro/TiltedCard.jsx'
import Alpine from './art/Alpine.jsx'
import BlurText from './micro/BlurText.jsx'
import './welcome-guide.css'

const steps=[
  {title:'Start with a repository',
    text:'Map a folder, ZIP, or public repository. Traceboard reads the code without running it.'},
  {title:'Find your first file',
    text:'Use the first Chat shortcut to trace a path. Open a citation to read the exact line of code.'},
  {title:'Keep working together',
    text:'Draw an arrow to ask about a connection. Use Handoff to review sources and prepare notes for the next engineer.'}
]

export default function WelcomeGuide({onDismiss,onOpenRepository}) {
  const [current,setCurrent]=useState(0)
  const dialog=useRef(null),heading=useRef(null),returnFocus=useRef(null),skipFocus=useRef(false)
  const step=steps[current],last=current===steps.length-1
  useLayoutEffect(()=>{
    const modal=dialog.current
    returnFocus.current=document.activeElement
    modal.showModal()
    return ()=>{
      modal.close()
      if(skipFocus.current)return
      const target=returnFocus.current
      if(target?.isConnected&&target!==document.body)target.focus()
      else document.querySelector('[data-welcome-help]')?.focus()
    }
  },[])
  useLayoutEffect(()=>{heading.current?.focus({preventScroll:true})},[current])
  function start(){
    skipFocus.current=true
    onOpenRepository()
  }
  function trapTab(event){
    if(event.key!=='Tab')return
    const controls=[...event.currentTarget.querySelectorAll('button:not(:disabled)')].filter(b=>b.getClientRects().length)
    if(!controls.length)return
    const index=controls.indexOf(document.activeElement)
    const end=event.shiftKey?index<=0:index<0||index===controls.length-1
    if(end){
      event.preventDefault()
      controls[event.shiftKey?controls.length-1:0].focus()
    }
  }
  return <dialog ref={dialog} className="welcome-guide" aria-labelledby="welcome-guide-title"
    aria-describedby="welcome-guide-copy" onKeyDown={trapTab} onClick={e=>{
      if(e.target!==dialog.current)return
      const r=e.currentTarget.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onDismiss()
    }} onCancel={e=>{e.preventDefault();onDismiss()}}>
    <TiltedCard as="button" type="button" className="tour-card" aria-label={last?'Return to first step':'Advance tour'} onClick={()=>setCurrent(v=>(v+1)%steps.length)}><Alpine stop={current}/></TiltedCard>
    <header className="guide-head">
      <button type="button" aria-label="Close guide" onClick={onDismiss}><X aria-hidden="true"/></button>
    </header>
    <div className="guide-body">
      <div className="guide-position" aria-live="polite">
        <ChapterRail steps={steps} current={current} onChange={setCurrent}/>
        <span>Quick tour · Step {current+1} of {steps.length}</span>
      </div>
      <h2 id="welcome-guide-title" ref={heading} tabIndex={-1}><BlurText text={step.title}/></h2>
      <p id="welcome-guide-copy" key={current}>{step.text}</p>
    </div>
    <footer className="guide-foot">
      <button className="guide-skip" type="button" onClick={onDismiss}>Skip tour</button>
      <div className="guide-buttons">
        {current>0&&<button className="secondary" type="button" onClick={()=>setCurrent(value=>value-1)}>
          <ArrowLeft aria-hidden="true"/><span>Back</span>
        </button>}
        {last?<button className="primary" type="button" onClick={start}>
          <FolderOpen aria-hidden="true"/> Open a repo
        </button>:<button className="primary" type="button" onClick={()=>setCurrent(value=>value+1)}>
          Next <ArrowRight aria-hidden="true"/>
        </button>}
      </div>
    </footer>
  </dialog>
}
