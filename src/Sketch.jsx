import React,{useState} from 'react'
import {Sparkles} from 'lucide-react'

export default function Sketch({ink,nodes,post,open}){
  const [result,set]=useState(null),[busy,wait]=useState(false)
  async function recognize(){
    if(!confirm('Send your visible diagram labels and ink to Nova 2 Lite for interpretation in the US? This is a paid request.'))return
    const canvas=document.createElement('canvas')
    canvas.width=1024;canvas.height=768
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,1024,768)
    const strokes=ink.map(s=>s.split(' ').map(pair=>pair.split(',').map(Number)))
    const bounds=strokes.flat().concat(nodes.flatMap(({position:p})=>[[p.x,p.y],[p.x+210,p.y+80]]))
    const xs=bounds.map(p=>p[0]),ys=bounds.map(p=>p[1])
    const minX=Math.min(...xs),minY=Math.min(...ys)
    const scale=Math.min(984/(Math.max(...xs)-minX),728/(Math.max(...ys)-minY))
    ctx.translate(20,20);ctx.scale(scale,scale);ctx.translate(-minX,-minY)
    ctx.font='18px sans-serif';ctx.fillStyle='#212131';ctx.lineWidth=2
    nodes.forEach(({id,position:{x,y}},i)=>{
      ctx.strokeRect(x,y,nodes[i].width,nodes[i].height)
      ctx.fillText(i+' '+id.split('/').pop(),x+8,y+33,nodes[i].width-16)
    })
    ctx.strokeStyle='#ef6740';ctx.lineWidth=4
    for(const stroke of strokes){
      ctx.beginPath();stroke.forEach(([x,y])=>ctx.lineTo(x,y));ctx.stroke()
    }
    wait(true)
    try{
      const {caption,index}=await post('sketch',{image:canvas.toDataURL().split(',')[1]})
      set({caption,id:nodes[index]?.id})
    }catch(e){set({caption:e.message})}finally{wait(false)}
  }
  return <div className="sketch"><button onClick={recognize} disabled={busy}><Sparkles/>{busy?'Reading…':'Interpret ink'}</button>
    {result&&<><p>{result.caption}</p>{result.id&&<button onClick={()=>open(result.id)}>Focus {result.id}</button>}<button onClick={()=>set(null)}>Dismiss</button></>}
  </div>
}
