import {useLayoutEffect,useRef,useState} from 'react'
import {pinOf} from './nativeTurnData.js'
import {canPersist,learningScope,loadLearning,mergeFacts,saveLearning,validFact} from './repoLearning.js'

const empty=()=>({enabled:false,facts:[]})
function local(){try{return window.localStorage}catch{return null}}
const stateOf=(repo,x)=>{
  if(x?.available!==true||typeof x.enabled!=='boolean'||!Array.isArray(x.facts))throw Error('Repository memory is unavailable.')
  return {enabled:x.enabled,facts:x.enabled?mergeFacts([],x.facts.filter(f=>validFact(repo,f))):[]}
}

export function useRepoLearning(repo,post){
  const hosted=repo.hosted===true&&repo.capabilities?.learning===true
  const initial=()=>hosted?empty():loadLearning(repo,repo.hosted?null:local())
  const [learning,setLearning]=useState(initial),[availability,setAvailability]=useState(hosted?'loading':canPersist(repo)?'browser':'session')
  const ref=useRef(learning),epoch=useRef(0),pending=useRef(null),serial=useRef(0),remoteEpoch=useRef(null)
  const key=learningScope(repo)+'|'+repo.snapshotId+'|'+hosted
  function apply(next){ref.current=next;setLearning(next)}
  function store(next){apply(next);if(canPersist(repo))setAvailability(saveLearning(repo,next,local())?'browser':'session')}
  function abort(){serial.current++;pending.current?.abort();pending.current=null}
  async function remote(op){
    abort();const before=serial.current,c=new AbortController();pending.current=c
    setAvailability('loading')
    try{
      const v=await post('learning',{...pinOf(repo),op,...(op==='get'?{}:{epoch:remoteEpoch.current})},c.signal)
      if(serial.current!==before||c.signal.aborted)return
      const next=stateOf(repo,v.learning);apply(next);remoteEpoch.current=v.learning.epoch;setAvailability('account')
    }catch{
      if(serial.current!==before||c.signal.aborted)return
      apply(empty());setAvailability('unavailable')
    }finally{if(serial.current===before)pending.current=null}
  }
  useLayoutEffect(()=>{
    abort();epoch.current++;apply(initial());remoteEpoch.current=null
    if(hosted)remote('get')
    else setAvailability(canPersist(repo)?'browser':'session')
    return ()=>{abort();epoch.current++}
  },[key])
  function change(next){
    epoch.current++
    if(hosted){const op=next.enabled&&ref.current.enabled?'clear':next.enabled?'enable':'disable';apply(empty());return remote(op)}
    store(next)
  }
  function afterTurn(wire,found,began){
    if(epoch.current!==began)return
    if(hosted){
      // Reload authoritative actor-scoped rows only after the server confirms
      // the write. Never put hosted source, facts or receipts into localStorage.
      const status=wire?.learning?.status
      if(status==='saved'||status==='stale'||status==='off')remote('get')
      if(status==='unavailable'){apply(empty());setAvailability('unavailable')}
      return
    }
    if(ref.current.enabled&&found.length)store({...ref.current,facts:mergeFacts(ref.current.facts,found)})
  }
  return {learning,ref,epoch,availability,change,afterTurn,retry:()=>hosted&&remote('get')}
}
