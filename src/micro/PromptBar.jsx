// React Bits Prompt Bar and Mention Deck, adapted for indexed files only.
// Picking a row edits the unsent draft. It never starts an AI or voice turn.
import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {AtSign,CornerDownLeft,Ellipsis} from 'lucide-react'
import {Glyph} from '../art/Icons.jsx'
import {fileToken,tokenAt} from './mentions.js'

export default function PromptBar({repo,field,commands,draft,setDraft,placeholder,submit,cancel,controls,children,suggestions,settings,toolsToggle,modeHint}){
  const [token,setToken]=useState(null),[index,setIndex]=useState(0)
  const [toolsOpen,setToolsOpen]=useState(false)
  const deck=useRef(null),panel=useId(),shelf=useRef(null),shelfId=useId(),caret=useRef(null)
  useEffect(()=>{
    if(!toolsOpen)return
    const dismiss=e=>{if(!shelf.current?.contains(e.target))setToolsOpen(false)}
    document.addEventListener('pointerdown',dismiss)
    document.addEventListener('focusin',dismiss)
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('focusin',dismiss)}
  },[toolsOpen])
  const showingFiles=token?.kind==='at'
  const choices=token?(showingFiles?
    repo.nodes.filter(n=>n.id.toLowerCase().includes(token.query)).slice(0,7).map(n=>({title:n.id,icon:'source',text:fileToken(n.id)})):
    commands.filter(c=>c.title.startsWith(token.query))):[]
  const active=Math.min(index,Math.max(0,choices.length-1))
  const open=choices.length>0
  useLayoutEffect(()=>{
    const input=field.current
    input.style.height='auto'
    if(draft)input.style.height=input.scrollHeight+2+'px'
    if(!draft)setToken(null)
    if(caret.current!==null){
      if(input===document.activeElement)input.setSelectionRange(caret.current,caret.current)
      caret.current=null
    }
  },[draft,field])
  useLayoutEffect(()=>{
    if(!open)return
    const selected=deck.current?.querySelector('[aria-selected=true]')
    selected?.scrollIntoView({block:'nearest'})
  },[open,active])
  function change(text,position,search=true){
    setIndex(0)
    setToken(search?tokenAt(text,position):null)
    setDraft(text)
  }
  function replace(start,end,text,search=false){
    const next=draft.slice(0,start)+text+draft.slice(end)
    if(next.length>1200)return
    const position=start+text.length
    // Restore focus in the picker event, not on a future frame that could
    // steal focus after the user has already opened another chat option.
    field.current?.focus({preventScroll:true})
    if(next===draft)field.current?.setSelectionRange(position,position)
    else caret.current=position
    change(next,position,search)
  }
  function pick(item){
    if(!item||!token)return
    replace(token.start,token.end,item.text+' ')
  }
  function mention(){
    const {selectionStart:start,selectionEnd:end}=field.current
    if(open&&showingFiles){setToken(null);field.current.focus();return}
    replace(start,end,start&&!/\s/.test(draft[start-1])?' @':'@',true)
  }
  function keydown(e){
    if(e.nativeEvent.isComposing)return
    if(open&&!e.shiftKey){
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();setIndex((active+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length);return
      }
      if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();pick(choices[active]);return}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setToken(null);return}
      if(['Home','End','ArrowLeft','ArrowRight'].includes(e.key))setToken(null)
    }
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submit()}
    if(e.key==='Escape'){e.preventDefault();cancel()}
  }
  return <form className="ntv-compose" noValidate onSubmit={e=>{e.preventDefault();setToken(null);submit()}}>
    {controls}
    <div className="prompt-body">
      {open&&<div className="mention-deck" ref={deck} role="listbox" id={panel}
        aria-label={showingFiles?'Mention a file':'Suggested prompts'} onPointerDown={e=>e.preventDefault()}>
        {choices.map((item,i)=><div role="option" key={item.title} id={panel+'-'+i} aria-selected={active===i}
          onPointerMove={()=>setIndex(i)} onClick={()=>pick(item)}>
          <Glyph name={item.icon}/><span>{showingFiles?item.title:'/'+item.title}</span>
          {item.hint&&<small>{item.hint}</small>}{active===i&&<CornerDownLeft aria-hidden="true"/>}
        </div>)}
      </div>}
      <textarea className="resize-none" ref={field} aria-label="Message Traceboard" aria-describedby={modeHint} rows={1} maxLength={1200} placeholder={placeholder}
        aria-autocomplete="list" aria-controls={open?panel:undefined} aria-activedescendant={open?panel+'-'+active:undefined}
        onBlur={()=>setToken(null)} onClick={()=>setToken(null)} value={draft}
        onChange={e=>change(e.target.value,e.target.selectionStart)} onKeyDown={keydown}/>
    </div>
    <div ref={shelf} className="prompt-tools" onKeyDown={e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&toolsOpen){e.preventDefault();e.stopPropagation();setToolsOpen(false);toolsToggle.current?.focus()}
    }}>
      <button type="button" className="prompt-tools-toggle" ref={toolsToggle} aria-label="Chat options" title="Chat options" aria-expanded={toolsOpen} aria-controls={shelfId}
        onClick={()=>{setToken(null);setToolsOpen(was=>!was)}}><Ellipsis aria-hidden="true"/><span>Options</span></button>
      <div className="prompt-tool-sheet" role="group" aria-label="Chat options" id={shelfId} hidden={!toolsOpen}>
        <button type="button" onClick={()=>{setToolsOpen(false);mention()}}><AtSign aria-hidden="true"/>Mention a file</button>
        {suggestions.map(s=><button key={s.icon} type="button" onClick={()=>{setToolsOpen(false);s.action()}}><Glyph name={s.icon}/>{s.label}</button>)}
        {settings&&<div className="prompt-settings">{settings(()=>setToolsOpen(false))}</div>}
      </div>
    </div>
    {children}
  </form>
}
