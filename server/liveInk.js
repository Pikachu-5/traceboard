// Stored on a single expiring walkthrough grant, never on the source snapshot.
// Only a shared stroke is durable. Cursors, pointer events and nicknames are not.
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export const validId=id=>typeof id==='string' && uuid.test(id)
export const validLayer=id=>typeof id==='string' && /^[a-f0-9]{64}$/.test(id)
const coordinate=x=>Number.isInteger(x) && Math.abs(x)<=50_000
export const validPoint=p=>Array.isArray(p) && p.length===2 && p.every(coordinate)
const shape=(o,keys)=>Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k))
const common=['kind','id','seq','layer']
const target=[...common,'target','base']
const positive=n=>Number.isSafeInteger(n) && n>0
export function validEdit(op) {
  if(!validId(op?.id) || !validLayer(op.layer) || !positive(op.seq))return false
  if(op.kind==='add')return shape(op,[...common,'points']) && Array.isArray(op.points) &&
    op.points.length>=2 && op.points.length<=96 && op.points.every(validPoint)
  if(!validId(op.target) || !positive(op.base))return false
  if(op.kind==='erase')return shape(op,target)
  return op.kind==='move' && shape(op,[...target,'dx','dy']) &&
    coordinate(op.dx) && coordinate(op.dy) && !!(op.dx||op.dy)
}

export const emptyBoard=()=>({revision:0,marks:[],heads:{}})

// A reconnect can replay exactly the last command (including a lost ACK).
// Older retries cannot resurrect erased objects. Different actors editing
// different objects do not conflict just because the board revision changed.
export function applyEdit(board,role,op) {
  const {marks,heads}=board,revision=board.revision+1
  const prev=heads[role]
  if(!['owner','guest'].includes(role) || !validEdit(op))return {issue:'invalid'}
  if(prev?.seq===op.seq && prev.id===op.id)return {board,replay:true}
  if(op.seq!==(prev?.seq||0)+1)return {issue:'conflict'}
  const {layer,id,seq}=op
  let next,undo
  if(op.kind==='add') {
    if(marks.some(m=>m.id===id))return {issue:'conflict'}
    if(marks.length>=64)return {issue:'full'}
    next=[...marks,{id,author:role,layer,points:op.points,version:revision}]
    undo={kind:'erase',layer,target:id,base:revision}
  } else {
    const mark=marks.find(m=>m.id===op.target && m.layer===layer)
    if(!mark || mark.version!==op.base)return {issue:'conflict'}
    if(op.kind==='move') {
      const points=mark.points.map(([x,y])=>[x+op.dx,y+op.dy])
      if(!points.every(validPoint))return {issue:'bounds'}
      next=marks.map(m=>m===mark?{...m,points,version:revision}:m)
      undo={kind:'move',layer,target:mark.id,base:revision,dx:-op.dx,dy:-op.dy}
    } else {
      if(mark.author!==role)return {issue:'forbidden'}
      next=marks.filter(m=>m!==mark)
      undo={kind:'add',layer,points:mark.points}
    }
  }
  const updated={revision,marks:next,heads:{...heads,[role]:{seq,id,undo}}}
  if(Buffer.byteLength(JSON.stringify(updated))>64*1024)return {issue:'full'}
  return {board:updated}
}

// Don't expose the other participant's undo history or idempotency tokens.
export function boardView(board,role) {
  const {revision,marks,heads}=board
  return {revision,marks,head:heads[role]||null}
}
