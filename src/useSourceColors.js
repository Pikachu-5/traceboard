import {useEffect,useState} from 'react'
import {grammarFor,sourceColorLimit} from './sourceColors.js'

export function useSourceColors(path,source) {
  const [result,setResult]=useState(null)
  useEffect(()=>{
    if(!grammarFor(path)||source.length>sourceColorLimit)return
    let worker
    try{worker=new Worker(new URL('./sourceColorWorker.js',import.meta.url),{type:'module'})}
    catch{return}
    let active=true
    const stop=()=>{active=false;worker.terminate();clearTimeout(timer)}
    const timer=setTimeout(stop,3000)
    worker.onmessage=({data})=>{
      if(active&&data)setResult({path,source,rows:data})
      stop()
    }
    worker.onerror=stop
    worker.postMessage({path,source})
    return stop
  },[path,source])
  return result?.path===path&&result.source===source?result.rows:null
}
