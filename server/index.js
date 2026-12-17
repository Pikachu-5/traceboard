import {hosted,actor,login,trusted,consume,save,restore,history,permit} from './cloud.js'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {workspace,folder,github} from './import.js'
import {connectVoice} from './voice.js'
import {ask,enabled,sketch} from './bedrock.js'

const port=Number(process.env.PORT||4140)
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  if(req.url==='/health')return res.end('ok')
  if(!trusted(req,port)){
    res.writeHead(403).end()
    return
  }
  const path=req.url.split('?')[0]
  if(path.startsWith('/api/')){
    res.setHeader('Content-Type','application/json')
    try{
      if(req.method!=='POST'||req.headers['content-type']!=='application/json') throw Error('Expected JSON POST')
      const user=await actor(req)
      if(hosted&&path!=='/api/login'&&!user)return res.writeHead(401).end(JSON.stringify({login:true}))
      if(!permit('api',100))throw Error('Wait a minute before retrying.')
      if(['/api/ask','/api/sketch'].includes(path)&&!permit('model',6))throw Error('Model request limit reached. Retry in a minute.')
      const parts=[]
      let size=0
      for await(const b of req){
        if((size+=b.length)>16e6) throw Error('Request too large')
        parts.push(b)
      }
      const body=JSON.parse(Buffer.concat(parts))
      const result=hosted&&path==='/api/login'?await login(body,res):
        hosted&&path==='/api/history'?await history(user):
        hosted&&path==='/api/restore'?await restore(user,body.id):
        hosted&&path==='/api/save'?await save(user,folder(body)):
        path==='/api/workspace'?await workspace():
        path==='/api/github'?await github(body.url,body.side):
        path==='/api/sketch'?await sketch(body):
        path==='/api/folder'?folder(body):path==='/api/ask'?await ask(body):null
      if(!result)throw Error('Unknown operation')
      res.end(JSON.stringify({...result,enabled,hosted}))
    }catch(e){ res.writeHead(400).end(JSON.stringify({error:e.message})) }
    return
  }
  try{
    if(path!=='/'&&!/^\/assets\/[\w-]+\.(js|css)$/.test(path)) throw Error()
    const data=await readFile(path==='/'?'dist/index.html':'dist'+path)
    res.setHeader('Content-Type',path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css')
    res.end(data)
  }catch{res.writeHead(404).end()}
})
if(enabled)connectVoice(server,port)
if(hosted)consume()
server.listen(port,hosted?'0.0.0.0':'127.0.0.1',()=>console.log(hosted?'Traceboard service listening':'Traceboard http://127.0.0.1:'+port))
