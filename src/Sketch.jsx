import React,{useState,useEffect,useRef} from 'react'
import {WandSparkles} from 'lucide-react'
import {corners,frame} from './board.js'
import {leaf,reviewedModel} from './workspace.js'

// Render a separate, inspectable image. Source excerpts, questions and hidden layers never enter it.
function render(canvas,graph,marks) {
  const ctx=canvas.getContext('2d')
  const bounds=frame(graph,marks),scale=Math.min(984/bounds.width,728/bounds.height)
  ctx.resetTransform();ctx.fillStyle='white';ctx.fillRect(0,0,1024,768)
  ctx.translate(20,20);ctx.scale(scale,scale);ctx.translate(-bounds.x,-bounds.y)
  ctx.strokeStyle='#606276';ctx.lineWidth=2
  for(const e of graph.links) for(const s of e.sections||[]) {
    ctx.beginPath()
    for(const p of [s.startPoint,...s.bendPoints||[],s.endPoint])ctx.lineTo(p.x+e.offset.x,p.y+e.offset.y)
    ctx.stroke()
  }
  ctx.font='18px sans-serif';ctx.lineWidth=2
  graph.nodes.forEach((n,i)=>{
    ctx.fillStyle='white';ctx.fillRect(n.x,n.y,n.width,n.height)
    ctx.strokeRect(n.x,n.y,n.width,n.height)
    ctx.fillStyle='#212131';ctx.fillText(i+' '+leaf(n.id),n.x+8,n.y+33,n.width-16)
  })
  ctx.strokeStyle=ctx.fillStyle='#d94413';ctx.lineWidth=4
  for(const mark of marks){
    const points=mark.type==='box'?corners(mark.points):mark.points
    ctx.beginPath();points.forEach(([x,y])=>ctx.lineTo(x,y))
    if(mark.type==='box')ctx.closePath()
    if(mark.type==='label')ctx.fillText(mark.text,...points[0])
    if(mark.type==='arrow'){
      const [ax,ay]=points[0],[x,y]=points.at(-1),angle=Math.atan2(y-ay,x-ax)
      for (const d of [-0.5,0.5]) {
        ctx.moveTo(x,y);ctx.lineTo(x-14*Math.cos(angle+d),y-14*Math.sin(angle+d))
      }
    }
    ctx.stroke()
  }
}

export default function Sketch({repo,marks,graph,post,open,close}) {
  const [result,set]=useState(null),[busy,wait]=useState(false)
  const canvas=useRef(null),request=useRef(null)
  useEffect(()=>{
    render(canvas.current,graph,marks)
    set(null);wait(false)
    return ()=>request.current?.abort()
  },[graph,marks])
  async function recognize(){
    const c=request.current=new AbortController()
    wait(true)
    try{
      const image=canvas.current.toDataURL().split(',')[1]
      const {caption,index}=await post('sketch',{image,count:graph.nodes.length,consent:true},c.signal)
      if(!c.signal.aborted)set({caption,id:graph.nodes[index]?.id})
    }catch(e){if(!c.signal.aborted)set({caption:e.message})}
    finally{if(!c.signal.aborted)wait(false)}
  }
  return <div className="sketch">
    <strong>Review your sketch</strong>
    <canvas width="1024" height="768" ref={canvas} aria-label="Diagram image for Bedrock"/>
    <p>Only this image goes to {reviewedModel(repo,'sketch')}. Check the labels and ink first. Charges apply.</p>
    {result&&<><p>{result.caption}</p>{result.id&&<button onClick={()=>{open(result.id);close()}}>Focus {result.id}</button>}</>}
    <div className="row">
      <button className="primary" onClick={recognize} disabled={busy}><WandSparkles/>{busy?'Interpreting…':'Send to Bedrock'}</button>
      <button onClick={close}>{busy?'Stop':'Dismiss'}</button>
    </div>
  </div>
}
