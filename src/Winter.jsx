import React,{createContext,useContext,useEffect,useRef,useState} from 'react'
import {X} from 'lucide-react'
import landscape from './art/dusk.webp?inline'
import {Glyph} from './art/Icons.jsx'
import PixelSnow from './micro/PixelSnow.jsx'
import WakeSlider from './micro/WakeSlider.jsx'
import SquishSwitch from './micro/SquishSwitch.jsx'
import bitsNotice from './micro/LICENSE.md?raw'
import dmNotice from './art/DM-Sans-LICENSE.txt?raw'
import manropeNotice from './art/Manrope-LICENSE.txt?raw'
import './winter.css'

const preferences=createContext(null)
const key='traceboard.appearance.v1'
const defaults={snow:true,amount:46,height:32}
function read(){
  try {
    const data=JSON.parse(localStorage.getItem(key))
    if(typeof data?.snow==='boolean'&&Number.isInteger(data.amount)&&data.amount>=1&&data.amount<=100&&
      Number.isInteger(data.height)&&data.height>=18&&data.height<=54)return data
  }catch{}
  return defaults
}

export function Winter({children}){
  const [values,set]=useState(read)
  const {snow,amount,height}=values
  function change(patch){
    const next={...values,...patch}
    set(next)
    try{localStorage.setItem(key,JSON.stringify(next))}catch{}
  }
  useEffect(()=>{
    document.documentElement.style.setProperty('--chat-height',height+'dvh')
  },[height])
  return <preferences.Provider value={{...values,change}}>
    <div className="winter-scene" aria-hidden="true">
      <img alt="" src={landscape} draggable="false"/>
      {snow&&<PixelSnow density={amount}/>}
    </div>
    {children}
  </preferences.Provider>
}

export function WinterSettings({inline=false}={}){
  const {snow,amount,height,change}=useContext(preferences)
  const [open,setOpen]=useState(false)
  const root=useRef(null),trigger=useRef(null)
  useEffect(()=>{
    if(!open)return
    const away=e=>{if(!root.current?.contains(e.target))setOpen(false)}
    document.addEventListener('pointerdown',away)
    return ()=>document.removeEventListener('pointerdown',away)
  },[open])
  function close(){setOpen(false);trigger.current?.focus()}
  return <div className={inline?"winter-settings inline-settings":"winter-settings"} ref={root} onKeyDown={e=>{
    if(e.key==='Escape'&&open){e.stopPropagation();close()}
  }} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
    <button type="button" ref={trigger} aria-expanded={open} aria-label="Display settings"
      title="Snow and chat height" onClick={()=>setOpen(v=>!v)}><Glyph name="snow"/>{inline&&"Display settings"}</button>
    {open&&<section aria-label="Display settings" className="winter-options">
      <header><h2>Display</h2><button type="button" onClick={close} aria-label="Close display settings"><X/></button></header>
      <SquishSwitch checked={snow} onChange={snow=>change({snow})}>
        <Glyph name="snow"/>Snowfall
      </SquishSwitch>
      {snow&&<WakeSlider label="Snow intensity" min={1} value={amount} onChange={amount=>change({amount})}/>}
      <WakeSlider label="Chat height" min={18} max={54} step={2} value={height} onChange={height=>change({height})}/>
      <div className="row"><small>Saved on this device</small><button type="button" onClick={()=>change(defaults)}>Reset display</button></div>
      <details className="winter-credits">
        <summary>Design credits</summary>
        <p>Controls adapted from React Bits by David Haz. Type set in DM Sans and Manrope.</p>
        {[['React Bits',bitsNotice],['DM Sans',dmNotice],['Manrope',manropeNotice]].map(([title,notice])=>
          <details key={title}><summary>{title} license</summary><pre tabIndex={0}>{notice}</pre></details>)}
      </details>
    </section>}
  </div>
}
