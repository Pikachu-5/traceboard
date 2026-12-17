import {previewFolder} from './workspace.js'

const batch=512
const schedule=()=>globalThis.scheduler?.yield?.() ?? new Promise(resolve=>setTimeout(resolve,0))

// Bounded metadata pass over a FileList. Never touch file bytes or make
// network requests during review. The subsequent readFolder caps still apply.
export async function inventoryFolder(files,{signal,progress=()=>{},yieldControl=schedule}={}) {
  const check=()=>signal?.throwIfAborted()
  const step=async()=>{check();await yieldControl();check()}
  check()
  const total=files.length
  if (!Number.isSafeInteger(total) || total>100000) throw Error('Select a smaller folder (100,000 paths maximum for review).')
  const name=files[0]?.webkitRelativePath.split('/')[0], reasons=new Map()
  let parts=[]
  for (let i=0;i<total;i+=batch) {
    const end=Math.min(i+batch,total)
    const page=previewFolder(Array.prototype.slice.call(files,i,end))
    if (page.items.length) parts.push(page.items)
    for (const [why,count] of page.reasons) reasons.set(why,(reasons.get(why)||0)+count)
    progress({stage:'Reviewing paths',done:end,total})
    check()
    if (end<total) await step()
  }
  if (parts.length>1) {
    progress({stage:'Sorting paths',done:total,total})
    await step()
  }
  let count=0
  while (parts.length>1) {
    const next=[]
    for (let n=0;n<parts.length;n+=2) {
      const a=parts[n],b=parts[n+1]
      if (!b) {next.push(a);continue}
      let i=0,j=0
      const merged=[]
      while(i<a.length||j<b.length) {
        if (j===b.length || i<a.length && a[i].id.localeCompare(b[j].id)<=0) merged.push(a[i++])
        else merged.push(b[j++])
        if (++count===4096) {count=0;await step()}
      }
      next.push(merged)
    }
    parts=next
  }
  check()
  return {name,items:parts[0]||[],reasons:[...reasons],total}
}

export function reviewPage(matches,index) {
  const size=200
  const pages=Math.ceil(matches.length/size)
  const page=Math.max(0,Math.min(index,pages-1))
  const start=page*size,end=Math.min(matches.length,start+size)
  return {items:matches.slice(start,end),page,pages,start,end}
}
