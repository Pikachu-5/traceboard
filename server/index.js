import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {hosted,hostingRegion,actor,login,trusted,consume,save,restore,history,permit} from './cloud.js'
import {workspace,folder,github} from './import.js'
import {connectVoice} from './voice.js'
import {ask,enabled,sketch,patch,capabilities} from './bedrock.js'
import {investigate} from './investigate.js'
import {snapshotCache} from './snapshots.js'
import {ApiError,requireValue,unavailable} from './errors.js'

async function jsonBody(req) {
  requireValue(req.method === 'POST','Expected a JSON POST.',405,'METHOD')
  requireValue(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''),'Expected application/json.',415,'CONTENT_TYPE')
  const parts=[]
  let size=0
  const check = bytes => requireValue(bytes <= 16_000_000,'Request exceeds 16 MB. Choose a smaller selection.',413,'REQUEST_LIMIT')
  check(Number(req.headers['content-length'] || 0))
  for await (const chunk of req) {
    check(size+=chunk.length)
    parts.push(chunk)
  }
  let body
  try { body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts))) }
  catch { throw new ApiError('Invalid JSON request.',400,'BAD_JSON') }
  requireValue(body && typeof body === 'object' && !Array.isArray(body),'Expected a JSON object.',400,'BAD_JSON')
  return body
}
function enforce(key,limit,message) {
  if (!permit(key,limit)) throw new ApiError(message,429,'RATE_LIMIT',true)
}

export function createTraceboardServer({cache=snapshotCache()}={}) {
  const worker = new AbortController()
  const server=createServer(async(req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Permissions-Policy','camera=(), geolocation=(), microphone=(self)')
    if (req.url === '/health') return res.end('ok')
    if (!trusted(req,server.address()?.port)) return res.writeHead(403).end()
    const path=req.url.split('?')[0]
    if (path.startsWith('/api/')) {
      res.setHeader('Content-Type','application/json; charset=utf-8')
      const controller=new AbortController()
      res.once('close',() => { if (!res.writableFinished) controller.abort() })
      const {signal}=controller
      try {
        const user=await actor(req)
        if (hosted && path !== '/api/login' && !user) return res.writeHead(401).end(JSON.stringify({login:true}))
        enforce('api:'+user,100,'Wait a minute before retrying.')
        const body=await jsonBody(req)
        if (['/api/ask','/api/sketch','/api/patch'].includes(path)) {
          if (!enabled) throw unavailable('Bedrock is disabled on this server. Static investigation is still available.')
          requireValue(body.consent === true,'Review and approve this paid request first.',403,'CONSENT_REQUIRED')
          enforce('model',6,'Model request limit reached. Retry in a minute.')
        }
        const pin = () => cache.get(user,body)
        const remember = repo => cache.remember(user,repo)
        let result
        switch (path) {
          case '/api/capabilities': result={}; break
          case '/api/workspace': result=remember(await workspace()); break
          case '/api/folder': result=remember(folder(body)); break
          case '/api/github':
            enforce('github:'+user,10,'GitHub import limit reached. Retry in a minute.')
            result=remember(await github(body.url,body.side,body.scope,signal)); break
          case '/api/investigate': result=investigate(pin(),body); break
          case '/api/ask': result=await ask(body,pin(),signal); break
          case '/api/patch': result=await patch(body,pin(),signal); break
          case '/api/sketch': result=await sketch(body,signal); break
          case '/api/login':
            if (hosted) {
              if (body.logout && user) cache.clear(user)
              result=await login(body,res)
            }
            break
          case '/api/history': if (hosted) result=await history(user,signal); break
          case '/api/restore': if (hosted) result=remember(await restore(user,body.id,signal)); break
          case '/api/save': if (hosted) result=await save(user,pin(),body.notebook,signal); break
        }
        if (!result) throw new ApiError('Unknown or unavailable operation.',404,'NOT_FOUND')
        res.end(JSON.stringify({...result,enabled,hosted,hostingRegion,capabilities}))
      } catch (error) {
        if (signal.aborted || res.destroyed) return
        const safe=error instanceof ApiError ? error : new ApiError('The operation could not be completed. Retry or narrow the selection.',500,'INTERNAL',true)
        if (safe.status === 429) res.setHeader('Retry-After','60')
        res.writeHead(safe.status).end(JSON.stringify({error:safe.message,code:safe.code,retryable:safe.retryable}))
      }
      return
    }
    try {
      if (!['GET','HEAD'].includes(req.method) || path !== '/' && !/^\/assets\/[\w-]+\.(js|css)$/.test(path)) throw Error()
      const data=await readFile(path === '/' ? 'dist/index.html' : 'dist'+path)
      res.setHeader('Content-Type',path === '/' ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : 'text/css')
      res.end(data)
    } catch { res.writeHead(404).end() }
  })
  const cleanup=setInterval(cache.prune,60_000).unref()
  server.once('listening',() => {
    if (enabled) connectVoice(server,server.address().port)
    if (hosted) void consume(worker.signal)
  })
  server.once('close',() => { clearInterval(cleanup); worker.abort() })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server=createTraceboardServer()
  server.listen(Number(process.env.PORT||4140),hosted ? '0.0.0.0' : '127.0.0.1',() => {
    console.log(hosted ? 'Traceboard service listening' : 'Traceboard http://127.0.0.1:'+server.address().port)
  })
}
