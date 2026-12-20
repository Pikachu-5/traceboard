import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {hosted,hostingRegion,actor,login,trusted,trustedJudgePortal,consume,save,restore,history,permit} from './cloud.js'
import {workspace,folder,prepareBundledWorkspace} from './import.js'
import {remoteSource,archiveSource} from './connectors.js'
import {githubSync} from './githubSync.js'
import {hasAppGrant} from './githubApp.js'
import {connectCollaboration} from './collaboration.js'
import {governance,governanceEnabled,recordOperation,authorizeOperation} from './governance.js'
import {connectVoice,disconnectVoice} from './voice.js'
import {createNarrator,voices} from './narration.js'
import {ask,enabled,sketch,patch,capabilities} from './bedrock.js'
import {investigate} from './investigate.js'
import {createModelGate} from './modelGate.js'
import {snapshotCache} from './snapshots.js'
import {experimentService} from './experiments.js'
import {walkthrough} from './walkthrough.js'
import {claimWelcome,welcomeGuide} from './welcome.js'
import {createLearningStore} from './learningStore.js'
import {featureEvent,recordActivityAfter} from './usageEvents.js'
import {ApiError,requireValue,unavailable} from './errors.js'
import {createJudgeAccess,judgeRoute,judgeScope} from './judgeAccess.js'
import {serveJudgePortal} from './judgePortalStatic.js'

async function jsonBody(req,limit=16_000_000) {
  requireValue(req.method === 'POST','Expected a JSON POST.',405,'METHOD')
  requireValue(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''),'Expected application/json.',415,'CONTENT_TYPE')
  const parts=[]
  let size=0
  const check = bytes => requireValue(bytes <= limit,limit===16_000_000?'Request exceeds 16 MB. Choose a smaller selection.':'Request is too large.',413,'REQUEST_LIMIT')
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

export function createTraceboardServer({cache=snapshotCache(),experiments=experimentService({hosted}),learningStore=createLearningStore(),loadWorkspace=workspace,judgeAccess=createJudgeAccess()}={}) {
  const worker = new AbortController()
  const models = createModelGate()
  const narrator=enabled&&process.env.TRACEBOARD_POLLY==='1'?createNarrator():null
  const sync=githubSync({hosted,signal:worker.signal})
  let live
  function closeActor(user) {
    cache.clear(user)
    closeSavedActor(user)
  }
  function closeSavedActor(user,id) {
    if(id)cache.clearSaved?.(user,id)
    else sync.clear(user)
    models.clear(user)
    live?.disconnect(user)
    disconnectVoice(user)
  }
  const server=createServer(async(req,res) => {
    if(await serveJudgePortal(req,res))return
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Permissions-Policy','camera=(), geolocation=(), microphone=(self)')
    if (req.url === '/health') return res.end('ok')
    const path=req.url.split('?')[0]
    if(path==='/api/judge-link') {
      res.setHeader('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers')
      if(!trustedJudgePortal(req))return res.writeHead(403).end()
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin)
      if(req.method==='OPTIONS'){
        if(req.headers['access-control-request-method']!=='POST'||
          req.headers['access-control-request-headers']?.trim().toLowerCase()!=='content-type')return res.writeHead(403).end()
        res.setHeader('Access-Control-Allow-Methods','POST')
        res.setHeader('Access-Control-Allow-Headers','Content-Type')
        return res.writeHead(204).end()
      }
    } else if (!trusted(req,server.address()?.port)) return res.writeHead(403).end()
    if(path==='/hooks/github') {
      try { await sync.webhook(req,res) }
      catch { if(!res.destroyed&&!res.writableEnded)res.writeHead(400).end() }
      return
    }
    if (path.startsWith('/api/')) {
      res.setHeader('Content-Type','application/json; charset=utf-8')
      const controller=new AbortController()
      res.once('close',() => { if (!res.writableFinished) controller.abort() })
      const {signal}=controller
      try {
        if(path==='/api/judge-link') {
          enforce('judge:issue',30,'Too many pass attempts. Wait one minute.')
          const b=await jsonBody(req,512)
          requireValue(Object.keys(b).length===1&&Object.hasOwn(b,'requestId'),'Invalid link request.',400,'BAD_REQUEST')
          const grant=await judgeAccess.issue(b.requestId,signal)
          return res.end(JSON.stringify({url:'https://'+req.headers.host+'/judge#invite='+grant.code,expiresAt:grant.expiresAt}))
        }
        // Never promote the guest cookie to a general Cognito principal. Voice,
        // collaboration and all account APIs keep their normal identity check.
        const signedIn=await actor(req)
        if(path==='/api/judge/redeem'||path==='/api/judge/open') {
          if(!hosted||governanceEnabled)throw new ApiError('Judge access is not enabled here.',403,'JUDGE_INVITE')
          if(signedIn)throw new ApiError('Sign out of your workspace account or open the judge link in a private window.',409,'JUDGE_SIGNED_IN')
          requireValue(req.url===path&&req.headers.origin==='https://'+req.headers.host,'Use the judge access page.',403,'JUDGE_INVITE')
          enforce(path,30,'Too many pass attempts. Wait one minute.')
          const b=await jsonBody(req,512)
          requireValue(Object.keys(b).length===1&&Object.hasOwn(b,'code'),'Enter the judge pass.',403,'JUDGE_INVITE')
          if(path==='/api/judge/open') {
            await judgeAccess.opened(b.code,signal)
            res.writeHead(204).end();return
          }
          const redemption=await judgeAccess.redeem(req,res,b.code,signal)
          if(redemption.created)console.info(JSON.stringify({metric:'traceboard_activity_v1',event:'judge_redeemed',actor:redemption.id,at:new Date().toISOString()}))
          res.end(JSON.stringify({success:true}));return
        }
        const guest=!signedIn&&hosted&&!governanceEnabled?await judgeAccess.identify(req):null
        const user=signedIn||guest?.id
        if (hosted && path !== '/api/login' && !user) return res.writeHead(401).end(JSON.stringify({login:true}))
        enforce('api:'+user,100,'Wait a minute before retrying.')
        const body=await jsonBody(req)
        if(guest&&!judgeRoute(path,body))throw judgeScope()
        const policy=hosted&&user&&governanceEnabled?await authorizeOperation(user,path,body,signal):undefined
        if (['/api/ask','/api/sketch','/api/patch'].includes(path)) {
          if (!enabled) throw unavailable('Bedrock is disabled on this server. Static investigation is still available.')
          requireValue(body.consent === true,'Review and approve this paid request first.',403,'CONSENT_REQUIRED')
        }
        const pin = () => cache.get(user,body)
        const remember = repo => cache.remember(user,repo)
        let learningAvailable=!guest&&!governanceEnabled&&learningStore.available(user)
        let result
        switch (path) {
          case '/api/capabilities': result={}; break
          case '/api/welcome/claim':
            if(hosted&&welcomeGuide)enforce('welcome:'+user,8,'Try Help to open the tour.');
            result={show:await claimWelcome(user,signal)}; break
          case '/api/workspace': result=remember(await loadWorkspace()); break
          case '/api/folder': result=remember(folder(body)); break
          case '/api/github':
            enforce('source:'+user,10,'Repository import limit reached. Retry in a minute.')
            result=remember(await remoteSource(user,body,signal)); break
          case '/api/archive':
            enforce('source:'+user,10,'Repository import limit reached. Retry in a minute.')
            result=remember(await archiveSource(body,signal)); break
          case '/api/sync':
            if(body.op!=='status')enforce('sync:'+user,10,'Source sync limit reached. Retry in a minute.')
            result=await sync.action(user,body,pin,remember,signal); break
          case '/api/investigate': result=investigate(pin(),body); break
          case '/api/learning': {
            if(hosted&&user&&!governanceEnabled){
              const repo=pin()
              requireValue(Object.keys(body).every(k=>['op','epoch','snapshotId','revision','digest','commit'].includes(k)),
                'Send only the memory action and current snapshot.')
              requireValue(body.digest===repo.digest&&Object.hasOwn(body,'commit')&&body.commit===(repo.commit??null),
                'The source changed. Reopen this revision before managing memory.',409,'STALE_REVISION')
              result={learning:await learningStore.operate(user,repo,body,signal)}
            }
            break
          }
          case '/api/narrate':
            if(!narrator)throw unavailable('Polly narration is disabled.')
            pin()
            enforce('speech:'+user,24,'Wait a minute before requesting more narration.')
            result=await narrator.speak(user,body,signal)
            break
          case '/api/ask':
          case '/api/patch':
          case '/api/sketch': {
            // Check ownership and immutable identity before even a cache hit.
            const repo=path==='/api/sketch'?null:pin()
            result=await models.run(user,path,body,signal,async(aborted,baseMeter)=>{
              // Await the persistent reservation immediately before the one
              // Converse send (SDK maxAttempts=1), not for cache hits or
              // validation failures. No grant is refunded on uncertain sends.
              const meter=guest?{...baseMeter,begin:async(...args)=>{
                await judgeAccess.reserve(guest,aborted);baseMeter.begin(...args)
              }}:baseMeter
              if(path!=='/api/ask')return repo?patch(body,repo,aborted,meter):sketch(body,aborted,meter)
              if(guest||governanceEnabled||!learningStore.supported(user,repo)||body.turnMode!=='canvas')return ask(body,repo,aborted,meter)
              // Capture the opt-in before generation, inside the metered gate.
              // A concurrent clear/disable rotates it; an idempotent replay
              // returns the response without performing a second append.
              const bounded=()=>AbortSignal.any([aborted,AbortSignal.timeout(2000)])
              const ticket=await learningStore.capture(user,repo,bounded())
              const answer=await ask(body,repo,aborted,meter)
              const learning=await learningStore.remember(user,repo,ticket,answer,bounded())
              return {...answer,learning}
            })
            if(!guest&&path==='/api/ask'&&narrator)narrator.remember(user,body.snapshotId,result)
            break
          }
          case '/api/experiment/review': result=await experiments.review(user,pin(),body,signal); break
          case '/api/experiment/run':
            enforce('experiment:'+user,4,'Experiment limit reached. Retry in a minute.')
            result=await experiments.run(user,pin(),body,signal); break
          case '/api/walkthrough':
            if (hosted) {
              const repo=['issue','open','check','fork'].includes(body.op)?pin():null
              if(repo&&(repo.access==='installation'||repo.connector==='github-app'))
                throw new ApiError('Sharing is disabled for private installation sources.',403,'PRIVATE_SOURCE')
              result=await walkthrough(user,body,repo,signal)
            }
            break
          case '/api/live':
            if(hosted&&live)result=await live.sync(user,body,signal,policy)
            break
          case '/api/governance':
            if(hosted&&governanceEnabled)result=await governance(user,body,signal,(owner,id)=>closeSavedActor(owner??user,id))
            break
          case '/api/login':
            if (hosted) {
              if (body.logout && user)closeActor(user)
              if(guest){await judgeAccess.logout(res,guest,signal);result={}}
              else result=await login(body,res)
            }
            break
          case '/api/history': if (hosted) result=await history(user,signal); break
          case '/api/restore': if (hosted) result=remember(await restore(user,body.id,signal,body.time)); break
          case '/api/save': if (hosted) result=await save(user,pin(),body.notebook,signal); break
        }
        if (!result) throw new ApiError('Unknown or unavailable operation.',404,'NOT_FOUND')
        if(learningAvailable&&result.revision&&result.digest&&result.files)learningAvailable=learningStore.supported(user,result)
        let auditUnavailable=false
        if(hosted&&user&&governanceEnabled) {
          // A failed audit append must not tell the client to repeat a
          // mutation that already committed. Restricted operations authorize first.
          try { await recordOperation(user,path,body,result,signal) }
          catch { auditUnavailable=true }
        }
        recordActivityAfter(res,hosted,user,featureEvent(path,result))
        res.end(JSON.stringify({...result,enabled,hosted,hostingRegion,
          ...(auditUnavailable?{auditUnavailable}:{}),
          capabilities:{...capabilities,...(narrator?{voices}:{}),welcomeGuide,runner:!!experiments.configured,
            fixtureRunner:!!experiments.canRunFixture?.(user),governance:!!governanceEnabled,
            privateGitHub:!!(!guest&&hosted&&user&&hasAppGrant(user)),githubSync:!!(!guest&&hosted&&user&&sync.available?.(user)),learning:learningAvailable,
            ...(guest?{judgeGuest:true,voice:false,voices:[],welcomeGuide:false,runner:false,fixtureRunner:false,governance:false}:{})}}))
      } catch (error) {
        if (signal.aborted || res.destroyed) return
        const safe=error instanceof ApiError ? error : new ApiError('The operation could not be completed. Retry or narrow the selection.',500,'INTERNAL',true)
        if (safe.status === 429) res.setHeader('Retry-After','60')
        res.writeHead(safe.status).end(JSON.stringify({error:safe.message,code:safe.code,retryable:safe.retryable}))
      }
      return
    }
    try {
      // The submitted demo URL opens the same authenticated workspace as /.
      const html=path==='/' || path==='/demo' || path==='/demo/' || path==='/judge' || path==='/judge/'
      if (!['GET','HEAD'].includes(req.method) || !html && !/^\/assets\/[\w-]+\.(js|css)$/.test(path)) throw Error()
      const data=await readFile(html ? 'dist/index.html' : 'dist'+path)
      res.setHeader('Content-Type',html ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : 'text/css')
      if(html&&hosted&&req.method==='GET'&&permit('page-views',120)) {
        // A short-lived first-party browser alias. No URL, IP, code or user agent.
        const seen=req.headers.cookie?.match(/(?:^|; *)__Host-trace-visit=([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:;|$)/)?.[1]
        const browser=seen||randomUUID()
        if(!seen)res.setHeader('Set-Cookie','__Host-trace-visit='+browser+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=259200')
        res.once('finish',()=>console.info(JSON.stringify({metric:'traceboard_activity_v1',event:'page_view',actor:browser,at:new Date().toISOString()})))
      }
      res.end(data)
    } catch { res.writeHead(404).end() }
  })
  const cleanup=setInterval(()=>{cache.prune();models.prune();sync.prune()},60_000).unref()
  server.once('listening',() => {
    if (enabled) connectVoice(server,server.address().port,cache)
    if (hosted) {
      live=connectCollaboration(server,server.address().port,cache)
      void consume(worker.signal,closeSavedActor)
    }
  })
  server.once('close',() => { clearInterval(cleanup); worker.abort() })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Only the deployed, immutable demo can reuse its own index. Local
  // re-indexing must observe edits, and uploads always use their own paths.
  const loadWorkspace=hosted?await prepareBundledWorkspace().catch(()=>{
    console.warn('Built-in workspace could not be prepared. Indexing on request.')
    return workspace
  }):workspace
  const server=createTraceboardServer({loadWorkspace})
  server.listen(Number(process.env.PORT||4140),hosted ? '0.0.0.0' : '127.0.0.1',() => {
    console.log(hosted ? 'Traceboard service listening' : 'Traceboard http://127.0.0.1:'+server.address().port)
  })
}
