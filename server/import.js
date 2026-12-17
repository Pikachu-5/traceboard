import {readFile,readdir} from 'node:fs/promises'
import yauzl from 'yauzl'
import {analyze} from './analyze.js'

function collection(name){
  const files=Object.create(null)
  let total=0,count=0,skipped=0
  return {
    accept(id,size){
      if(/(^|\/)(\.|node_modules\/|dist\/|build\/|target\/|vendor\/|coverage\/|output\/|package-lock\.json|.*\.min\.|.*(?:secret|credentials|private.key))/i.test(id)||!/\.(?:[cm]?[jt]sx?|py|html|css|scss|json|md|rs|go|java|kt|cs|swift|rb|php|c|cpp|cc|h|hpp|toml|yaml|yml|sql|vue|svelte|sh|txt|dart|scala|lua|xml|gradle|zig|ex|r)$/i.test(id)||size>180000){skipped++;return false}
      if(++count>1500 || (total+=size)>8e6) throw Error('Project exceeds 1,500 files or 8 MB of text. Choose a smaller folder.')
      return true
    },
    add(id,buf){ if(!buf.includes(0)) files[id]=buf.toString('utf8'); else skipped++ },
    finish(){
      if(!Object.keys(files).length) throw Error('No supported text files found.')
      return {...analyze(name,files),skipped}
    }
  }
}
export async function workspace(){
  const c=collection('traceboard')
  for(const dir of ['src','server','tests','.']){
    for(const f of await readdir(dir,{withFileTypes:true})){
      if(!f.isFile()) continue
      const id=dir==='.'?f.name:dir+'/'+f.name
      if(dir==='.'&&!['index.html','package.json','README.md'].includes(id)) continue
      const buf=await readFile(id)
      if(c.accept(id,buf.length)) c.add(id,buf)
    }
  }
  return c.finish()
}
export function folder({name,files}){
  const c=collection(String(name).slice(0,120))
  for(const [id,code] of Object.entries(files)){
    if(c.accept(id,Buffer.byteLength(code))) c.add(id,Buffer.from(code))
  }
  return c.finish()
}
export function locator(url){
  const match=/^(?:https:\/\/github\.com\/)?([a-z\d-]+)\/([\w.-]+?)(?:\.git)?(?:\/(tree|commit|issues|pull)\/([\w./-]+?))?\/?$/i.exec(url.trim())
  if(!match||match[2]==='.'||match[2]==='..'||match[4]?.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('Enter a public github.com/owner/repo URL or a tree, commit, pull or issues link.')
  const [,owner,repo,kind,value]=match
  if(['pull','issues'].includes(kind)&&!/^\d+$/.test(value))throw Error('Expected an issue or pull request number.')
  return {name:owner+'/'+repo,kind,value}
}
export async function github(url,side='head'){
  const {name,kind,value}=locator(url), c=collection(name)
  let ref=value||'HEAD',ticket=null
  if(kind==='pull'||kind==='issues'){
    const response=await fetch('https://api.github.com/repos/'+name+'/'+(kind==='pull'?'pulls':'issues')+'/'+value,{redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!response.ok)throw Error('GitHub could not resolve the ticket ('+response.status+').')
    const data=await response.json()
    ticket={number:value,title:data.title,kind}
    if(kind==='pull'){
      ticket.base=data.base.sha;ticket.head=data.head.sha
      ref=side==='base'?ticket.base:ticket.head
    }else ref='HEAD'
  }
  const res=await fetch('https://codeload.github.com/'+name+'/zip/'+ref,{signal:AbortSignal.timeout(25000),redirect:'error'})
  if(!res.ok) throw Error('GitHub could not open this public repository ('+res.status+').')
  const chunks=[]
  let bytes=0
  for await(const chunk of res.body){
    if((bytes+=chunk.length)>25e6) throw Error('Archive exceeds 25 MB. Import a folder instead.')
    chunks.push(chunk)
  }
  const zip=await yauzl.fromBufferPromise(Buffer.concat(chunks),{lazyEntries:true})
  let entries=0
  for await(const e of zip.eachEntry()){
    if(++entries>25000) throw Error('Archive has too many entries.')
    const id=e.fileName.split('/').slice(1).join('/')
    if(!id||id.endsWith('/')||!c.accept(id,e.uncompressedSize)) continue
    if(((e.externalFileAttributes>>>16)&0xf000)===0xa000)continue
    const stream=await zip.openReadStreamPromise(e)
    const data=[]
    for await(const part of stream) data.push(part)
    c.add(id,Buffer.concat(data))
  }
  const commit=String(zip.comment||'').trim()
  return {...c.finish(),ticket,ref,side,commit:/^[a-f0-9]{40}$/.test(commit)?commit:null}
}
