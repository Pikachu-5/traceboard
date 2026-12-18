import React,{useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,FolderOpen,Workflow,X} from 'lucide-react'
import './welcome-guide.css'

const steps=[
  {title:'Start with a repository',
    text:'Open a public repository, local folder, or ZIP. Traceboard maps the source as text; it doesn’t run the project.',
    control:'Open repo',detail:'Import something you want to understand.'},
  {title:'Find your first file',
    text:'Ask Traceboard where to begin. It shows a starting point in the indexed source and explains why it matters. Open a cited line to see for yourself.',
    control:'Show me where to start',detail:'No need to know the right file or question yet.'},
  {title:'Keep working together',
    text:'Draw around a different part of the map or interrupt with a follow-up. When you are done, ask Traceboard to write a handoff from what you explored.',
    control:'Ask a follow-up',detail:'Change direction without starting over.'}
]

function MapPreview({step}) {
  const active=i=>i===step?' is-current':''
  return <svg className="welcome-map" viewBox="0 0 360 210" aria-hidden="true" focusable="false">
    <rect className="map-paper" x="1" y="1" width="358" height="208" rx="16"/>
    <path className="map-divider" d="M1 39h358M111 39v170"/>
    <circle className="map-dot" cx="17" cy="20" r="3"/>
    <circle className="map-dot" cx="28" cy="20" r="3"/>
    <text className="map-caption" x="42" y="24">Example workspace</text>
    <g className={'guide-open'+active(0)}>
      <rect x="263" y="9" width="84" height="22" rx="5"/>
      <text x="305" y="24" textAnchor="middle">Open repo</text>
    </g>
    <text className="map-caption" x="13" y="62">Files</text>
    <text x="15" y="87" className="map-file">src/</text>
    <rect className="map-picked" x="11" y="95" width="90" height="20" rx="4"/>
    <text x="20" y="109" className="map-file map-selected">routes.ts</text>
    <text x="20" y="132" className="map-file">services.ts</text>
    <text x="20" y="154" className="map-file">store.ts</text>
    <g className={'guide-link'+active(1)}>
      <path className="map-wire" d="M200 100h26q9 0 9 9v10q0 8 8 8h18"/>
      <path className="map-arrow" d="m256 122 5 5-5 5"/>
      <rect x="124" y="87" width="77" height="27" rx="5"/>
      <rect x="261" y="114" width="83" height="27" rx="5"/>
      <text x="162.5" y="105" textAnchor="middle">routes.ts</text>
      <text x="302.5" y="132" textAnchor="middle">services.ts</text>
    </g>
    <g className={'guide-ask'+active(2)}>
      <rect x="132" y="169" width="212" height="25" rx="6"/>
      <path d="M253 169v25"/>
      <text x="193" y="185" textAnchor="middle">Your sketch</text>
      <text x="298" y="185" textAnchor="middle">Handoff</text>
    </g>
  </svg>
}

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
    const controls=[...event.currentTarget.querySelectorAll('button:not(:disabled)')]
    if(!controls.length)return
    const index=controls.indexOf(document.activeElement)
    const end=event.shiftKey?index<=0:index<0||index===controls.length-1
    if(end){
      event.preventDefault()
      controls[event.shiftKey?controls.length-1:0].focus()
    }
  }
  return <dialog ref={dialog} className="welcome-guide" aria-labelledby="welcome-guide-title"
    aria-describedby="welcome-guide-copy" onKeyDown={trapTab} onCancel={e=>{e.preventDefault();onDismiss()}}>
    <header className="guide-head">
      <span><Workflow aria-hidden="true"/> Traceboard quick tour</span>
      <button type="button" aria-label="Close guide" onClick={onDismiss}><X aria-hidden="true"/></button>
    </header>
    <div className="guide-body">
      <div className="guide-copy">
        <h2 id="welcome-guide-title" ref={heading} tabIndex={-1}>{step.title}</h2>
        <p id="welcome-guide-copy">{step.text}</p>
        <div className="guide-control">
          <strong>{step.control}</strong>
          <span>{step.detail}</span>
        </div>
      </div>
      <MapPreview step={current}/>
    </div>
    <footer className="guide-foot">
      <button className="guide-skip" type="button" onClick={onDismiss}>Skip tour</button>
      <span className="guide-position" aria-live="polite">Step {current+1} of {steps.length}</span>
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
