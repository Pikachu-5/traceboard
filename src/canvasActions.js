// This schema runs on the server and again at the rendering boundary. No
// strings become selectors, function names, HTML or executable instructions.
export const canvasViews = Object.freeze(['architecture','flow','dependencies','sequence','impact','compare'])
export const conceptShapes = Object.freeze(['database','service','queue','client'])
// Only short single-line labels pass into the ink engine. Coordinates, SVG,
// code, URLs, controls and style never come from the model.
export function isInkText(value,limit) {
  return typeof value==='string' && !!value.trim() && value.length<=limit && value.isWellFormed() &&
    !/[<>\p{Cc}\p{Cf}\u2028\u2029]/u.test(value) && !/(?:\w+:\/\/|\b(?:javascript|data):|\bwww\.)/i.test(value)
}
export const maxActions = 32
const fields = {
  focus:['id'], highlight:['ids'], dim:['ids'], expand:['id'], collapse:[],
  drawConcept:['id','shape'], writeNote:['id'], trace:['ids'], annotate:['id'], circle:['id'], connect:['source','target'],
  openSource:['id','line'], switchView:['view'], compare:[], restore:[]
}
const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o)
  && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null)
const known = (o,keys) => plain(o) && Object.keys(o).every(k=>keys.includes(k))
const check = (valid,why) => { if (!valid) throw Error(why) }

export function validateActionPlan(repo,plan) {
  check(known(plan,['revision','digest','commit','actions']) &&
    typeof repo?.revision==='string' && repo.revision && plan.revision===repo.revision &&
    (!Object.hasOwn(plan,'digest') || (typeof plan.digest==='string'&&!!plan.digest&&plan.digest===repo.digest)) &&
    (plan.commit??null)===(repo.commit||null),'This walkthrough belongs to another revision. Reopen its snapshot.')
  check(Array.isArray(plan.actions) && plan.actions.length>0 && plan.actions.length<=maxActions,
    'Expected 1–32 canvas actions.')
  const files = new Set(repo.nodes.map(n=>n.id))
  const valid = id => typeof id==='string' && !!id && files.has(id) &&
    Object.hasOwn(repo.files,id) && typeof repo.files[id]==='string'
  const adjacent = (a,b) => repo.edges.some(e=>
    (e.source===a && e.target===b) || (e.source===b && e.target===a))
  const actions = Array.from(plan.actions,a=>{
    check(plain(a) && typeof a.type==='string' && Object.hasOwn(fields,a.type) &&
      known(a,['type','text',...fields[a.type]]),'Unsupported canvas instruction.')
    const out={type:a.type}
    for (const key of fields[a.type]) {
      const value=a[key]
      switch(key) {
        case 'shape': check(conceptShapes.includes(value),'Unsupported concept shape.'); break
        case 'view':
          check(canvasViews.includes(value),'Unknown repository view.')
          break
        case 'ids':
          check(Array.isArray(value) && value.length>0 && value.length<=12 &&
            new Set(value).size===value.length && Array.from(value).every(valid),
            'Canvas selection must contain 1–12 distinct indexed files.')
          if (a.type==='trace') {
            check(value.length>=2 && value.every((id,i)=>!i||adjacent(value[i-1],id)),
              'Cannot trace across a missing repository link.')
          }
          break
        case 'line':
          check(Number.isSafeInteger(value) && value>=1 && value<=repo.files[a.id].split('\n').length,
            'The cited line is outside the indexed file.')
          break
        default: check(valid(value),'The target is not in this snapshot.')
      }
      out[key]=Array.isArray(value)?[...value]:value
    }
    if (a.type==='drawConcept'||a.type==='writeNote') {
      check(isInkText(a.text,a.type==='drawConcept'?28:84),'Expected a short, plain ink label.')
    }
    if (a.type==='connect') check(a.source!==a.target,'A proposal needs two different files.')
    if (a.type==='annotate'||Object.hasOwn(a,'text')) {
      check(typeof a.text==='string' && a.text.trim() && a.text.length<=240 &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(a.text),
        'Expected a short, readable canvas caption.')
      out.text=a.text.trim()
    }
    return out
  })
  return {revision:repo.revision,...(plan.digest?{digest:plan.digest}:{}),commit:repo.commit||null,actions}
}

export const actionTargets = action => action?.ids || (action?.id?[action.id]:
  action?.source?[action.source,action.target]:[])

// Overlay and human pins/ink have independent histories. Never turn a
// suggested connection into an indexed dependency.
export const blankOverlay = () => ({
  focus:null,highlight:[],dim:[],trace:[],notes:[],circles:[],connections:[],concepts:[],writings:[]
})
export function projectAction(state,action) {
  const {type,id,ids,source,target}=action
  switch (type) {
    case 'focus': case 'expand': case 'openSource':
      return {...state,focus:id,dim:state.dim.filter(x=>x!==id)}
    case 'collapse': return {...state,focus:null}
    case 'trace': return {...state,trace:ids,focus:ids[0],dim:state.dim.filter(x=>!ids.includes(x))}
    case 'highlight': return {...state,highlight:ids,dim:state.dim.filter(x=>!ids.includes(x))}
    case 'dim': return {...state,dim:ids}
    case 'drawConcept': return {...state,concepts:[...state.concepts.filter(c=>c.id!==id||c.shape!==action.shape),action]}
    case 'writeNote': return {...state,writings:[...state.writings.filter(c=>c.id!==id),action]}
    case 'circle': return {...state,circles:[...new Set([...state.circles,id])]}
    case 'annotate': return {...state,notes:[...state.notes.filter(x=>x.id!==id),action]}
    case 'connect': return {...state,connections:[
      ...state.connections.filter(x=>x.source!==source||x.target!==target),action]}
    case 'restore': return blankOverlay()
    default: return state
  }
}

export function frameTargets(graph,targets,padding=144) {
  const ids=new Set(targets)
  const nodes=graph.nodes.filter(n=>ids.has(n.id)||n.members?.some(id=>ids.has(id)))
  if (!nodes.length) return null
  const x=Math.min(...nodes.map(n=>n.x)), y=Math.min(...nodes.map(n=>n.y))
  const w=Math.max(...nodes.map(n=>n.x+n.width))-x
  const h=Math.max(...nodes.map(n=>n.y+n.height))-y
  const k=Math.max(.001,Math.min(16,graph.width/(w+padding),graph.height/(h+padding-12)))
  return {x:x+(w-graph.width/k)/2,y:y+(h-graph.height/k)/2,k}
}
