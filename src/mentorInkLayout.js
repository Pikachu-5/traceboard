import {actionTargets,isInkText} from './canvasActions.js'

const wrap=(s,max=24)=>{
  const lines=[]
  for(const word of s.trim().split(/\s+/u)){
    // Also wrap a single long identifier without splitting surrogate pairs.
    const pieces=Array.from(word)
    while(pieces.length>max)lines.push(pieces.splice(0,max).join(''))
    const last=lines.at(-1),piece=pieces.join('')
    if(!piece)continue
    if(last&&Array.from(last+' '+piece).length<=max)lines[lines.length-1]=last+' '+piece
    else lines.push(piece)
  }
  return lines
}
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const area=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y))
const padded=(box,n=8)=>({x:box.x-n,y:box.y-n,width:box.width+2*n,height:box.height+2*n})

// File boxes remain exactly where the layout engine placed them. Mentor
// sketches look for free paper nearby; they're not indexed graph vertices.
export function layoutMentorInk(nodes,overlay,bounds){
  if(!overlay?.concepts?.length&&!overlay?.writings?.length)return []
  const result=[],occupied=nodes.map(n=>padded(n))
  const byId=new Map()
  for(const n of nodes){
    if(!n.count)byId.set(n.id,n)
    else for(const member of n.members||[])byId.set(member,n)
  }
  const groups=new Map()
  for(const mark of [...(overlay?.concepts||[]),...(overlay?.writings||[])]){
    if(!byId.has(mark.id))continue
    const lines=wrap(mark.text,mark.shape?21:25)
    const item={...mark,lines,width:mark.shape?160:188,height:mark.shape?74+lines.length*15:18+lines.length*16}
    if(!groups.has(mark.id))groups.set(mark.id,[])
    groups.get(mark.id).push(item)
  }
  for(const [id,items] of groups){
    const n=byId.get(id),cx=n.x+n.width/2,cy=n.y+n.height/2
    // Two concepts sit side by side when space permits; the note belongs under them.
    let y=0
    const rows=[]
    for(const item of items){
      if(item.shape&&rows.at(-1)?.length===1&&rows.at(-1)[0].shape)rows.at(-1).push(item)
      else rows.push([item])
    }
    const width=Math.max(...rows.map(row=>row.reduce((s,i)=>s+i.width,0)+(row.length-1)*8))
    for(const row of rows){
      let x=(width-row.reduce((s,i)=>s+i.width,0)-(row.length-1)*8)/2
      for(const item of row){item.dx=x;item.dy=y;x+=item.width+8}
      y+=Math.max(...row.map(item=>item.height))+7
    }
    const height=y-7
    const candidates=[]
    for(const gap of [20,68,124,204]){
      for(const [x,yy] of [[n.x+n.width+gap,cy-height/2],[cx-width/2,n.y+n.height+gap],
          [n.x-width-gap,cy-height/2],[cx-width/2,n.y-height-gap],
          [n.x+n.width+gap,n.y+n.height+gap],[n.x-width-gap,n.y+n.height+gap],
          [n.x+n.width+gap,n.y-height-gap],[n.x-width-gap,n.y-height-gap]]){
        const box={x,y:yy,width,height}
        const lost=bounds?width*height-area(box,bounds):0
        const score=occupied.reduce((s,b)=>s+area(box,b),0)*10+lost*6+gap+candidates.length/100
        candidates.push({...box,score})
      }
    }
    const place=candidates.sort((a,b)=>a.score-b.score)[0]
    for(const item of items){
      const x=place.x+item.dx,y=place.y+item.dy
      const tipX=clamp(cx,x+4,x+item.width-4),tipY=clamp(cy,y+5,y+item.height-5)
      const sx=clamp(tipX,n.x,n.x+n.width),sy=clamp(tipY,n.y,n.y+n.height)
      result.push({...item,x,y,tether:item.shape||items.every(i=>!i.shape)?'M'+sx+','+sy+' Q'+(sx*.65+tipX*.35-5)+','+(sy*.35+tipY*.65-5)+' '+tipX+','+tipY:null})
    }
    occupied.push(padded(place))
  }
  return result
}

// Older models can return a cited explanation with navigation but no writing.
// Re-use the actual cue, never fabricate or send an additional model turn.
export function planMentorCue(guide,index){
  const action=guide.plan.actions[index]
  const targets=actionTargets(action),spoken=guide.cues[index]||''
  const step=guide.cueSteps?.find(s=>targets.includes(s.id)&&spoken.includes(s.caption))
  const id=step?.id,cue=step&&(step.label==='hypothesis'?'Possibly: ':'')+step.caption.trim()
  if(!guide.mentor||!id||!cue||guide.plan.actions.some(a=>a.type==='writeNote'&&a.id===id))return null
  const text=cue.length<=84?cue:cue.slice(0,82).toWellFormed().replace(/\s+\S*$/u,'')+'…'
  return isInkText(text,84)?{type:'writeNote',id,text}:null
}


// SVG uses xMidYMid meet. Its visible paper may be much wider than the
// intrinsic graph; treating a letterbox as occupied paper makes text tiny.
export function frameMentorInk(scene,ids,viewport){
  if(!viewport?.width||!viewport.height||!scene.width||!scene.height)return null
  const targets=new Set(ids),boxes=scene.nodes.filter(n=>targets.has(n.id)||n.members?.some(id=>targets.has(id)))
  if(!boxes.length)return null
  const x=Math.min(...boxes.map(b=>b.x)), y=Math.min(...boxes.map(b=>b.y))
  const w=Math.max(...boxes.map(b=>b.x+b.width))-x,h=Math.max(...boxes.map(b=>b.y+b.height))-y
  const sw=viewport.width,sh=viewport.height,base=Math.min(sw/scene.width,sh/scene.height)
  const scale=Math.min(1.55,sw/(w+40),sh/(h+32))
  const k=clamp(scale/base,.001,16)
  return {x:x+(w-scene.width/k)/2,y:y+(h-scene.height/k)/2,k}
}
