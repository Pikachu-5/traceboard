// React Bits Prompt Bar and Mention Deck, adapted for indexed files only.
// Picking a row edits the unsent draft. It never starts an AI or voice turn.
import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {AtSign,CornerDownLeft} from 'lucide-react'
import {Glyph} from '../art/Icons.jsx'
import {fileToken,tokenAt} from './mentions.js'

export default function PromptBar({repo,field,commands,draft,setDraft,placeholder,submit,cancel,controls,children}){
  const [token,setToken]=useState(null),[index,setIndex]=useState(0)
  const deck=useRef(null),panel=useId()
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
    change(next,position,search)
    requestAnimationFrame(()=>{
      field.current?.focus()
      field.current?.setSelectionRange(position,position)
    })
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
  return <form className="ntv-compose" onSubmit={e=>{e.preventDefault();setToken(null);submit()}}>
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
      <textarea ref={field} aria-label="Message Traceboard" rows={1} maxLength={1200} placeholder={placeholder}
        aria-autocomplete="list" aria-controls={open?panel:undefined} aria-activedescendant={open?panel+'-'+active:undefined}
        onBlur={()=>setToken(null)} onClick={()=>setToken(null)} value={draft}
        onChange={e=>change(e.target.value,e.target.selectionStart)} onKeyDown={keydown}/>
    </div>
    <button type="button" className="mention-button" aria-label="Mention a file" title="Mention a file (@) or type / for prompts"
      onMouseDown={e=>e.preventDefault()} onClick={mention}><AtSign/></button>
    {children}
  </form>
}
