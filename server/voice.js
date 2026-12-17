import {actor,trusted,permit,hosted} from './cloud.js'
import {authorizeOperation,recordOperation,governanceEnabled} from './governance.js'
import {enabled,sensitive,modelConfig,models,reviewedExcerpts} from './bedrock.js'
import {WebSocketServer} from 'ws'
import {BedrockRuntimeClient,InvokeModelWithBidirectionalStreamCommand} from '@aws-sdk/client-bedrock-runtime'
import {randomUUID} from 'node:crypto'
import {PassThrough} from 'node:stream'
import {sonicRelay,startEvents,endEvents} from './sonicProtocol.js'

export {startEvents,endEvents}

// Do not trust a browser to pin the reviewed excerpts to the correct user's
// snapshot. Limit historical context to explicitly reviewed, complete pairs.
export function voiceContext(raw,user,cache) {
  const body=JSON.parse(raw)
  if(body?.type!=='voice.start'||body.consent!==true) throw Error('Missing consent.')
  const repo=cache.get(user,body)
  const {packs}=reviewedExcerpts(repo,body.context)
  const history=body.history??[]
  if(!Array.isArray(history)||history.length>6||history.length%2||Buffer.byteLength(JSON.stringify(history))>6000||
     history.some((entry,i)=>entry?.role!==(i%2?'ASSISTANT':'USER')||typeof entry.caption!=='string'||
       !entry.caption.trim()||entry.caption.length>2000||sensitive(entry.caption)))throw Error('Invalid history.')
  return {context:JSON.stringify(packs),history}
}

function publicReason(error) {
  if(/throttl|quota/i.test(error?.name))return 'Sonic quota reached. Try later or use text.'
  if(/access|credentials|expiredtoken/i.test(error?.name))return 'Sonic access denied. Check the server task role and model access.'
  return 'Sonic unavailable. Check Bedrock access or use text.'
}

const activeVoice=new Map()
export function disconnectVoice(user) {
  activeVoice.get(user)?.(1008,'Workspace access changed. Reopen voice to continue.')
}

export function connectVoice(server,port,cache) {
  if (!enabled) return
  // A conservative per-service ceiling, not an AWS-wide billing guarantee.
  // The token ceiling is enforced on the provider's cumulative usage events.
  const maxSessions=Number(process.env.TRACEBOARD_VOICE_SESSIONS??18)
  let sessions=0
  const ws = new WebSocketServer({noServer:true,maxPayload:40_000,perMessageDeflate:false})
  server.on('upgrade',async(req,socket,head) => {
    if (hosted && req.url==='/collaboration') return
    socket.on('error',() => socket.destroy())
    if (req.url !== '/voice' || !req.headers.origin || !trusted(req,port))return socket.destroy()
    const user=await actor(req).catch(()=>null)
    if(!user || socket.destroyed)return socket.destroy()
    ws.handleUpgrade(req,socket,head,client => {
      if(ws.clients.size>1)return client.close(1013,'Voice already active. Close the other session and retry.')
      ws.emit('connection',client,user)
    })
  })
  ws.on('connection',(socket,user) => {
    const controller = new AbortController()
    const promptName = randomUUID(), contentName = randomUUID()
    const stream = new PassThrough({objectMode:true,highWaterMark:48})
    let client,started=false,ending=false,total=0,closed=false,stall,reasonOnEnd
    let timer=setTimeout(() => close(1008,'No source received.'),10_000)
    // A validated WebSocket can outlive the HTTP request that opened it.
    // Expiry must override both the normal session limit and the close grace.
    const expires=hosted?Date.parse(process.env.EXPIRES):Infinity
    const cutoff=hosted?setTimeout(()=>close(1008,'Demo expired.'),Math.max(0,Math.min(200_000,expires-Date.now()))):null
    if(hosted)activeVoice.set(user,close)
    function cleanup() {
      if(activeVoice.get(user)===close)activeVoice.delete(user)
      if (closed) return
      closed=true
      clearTimeout(timer); clearTimeout(stall); clearTimeout(cutoff)
      controller.abort(); stream.destroy(); client?.destroy()
    }
    function close(code,reason) {
      cleanup()
      socket.close(code,reason)
    }
    const send = event => stream.write({chunk:{bytes:Buffer.from(JSON.stringify({event}))}})
    const relay=sonicRelay(packet=>{
      if(!closed && socket.readyState===1)socket.send(Buffer.isBuffer(packet)?packet:JSON.stringify(packet))
      if(packet.usage && packet.usage.input+packet.usage.output>=48_000)finish('Voice token limit reached.')
    })
    function finish(reason) {
      if(closed || ending)return
      ending=true;reasonOnEnd=reason
      for (const event of endEvents(promptName,contentName)) send(event)
      stream.end()
      clearTimeout(timer);clearTimeout(stall)
      timer=setTimeout(() => close(1000,reason),2000)
    }
    function resetStall() {
      clearTimeout(stall)
      stall=setTimeout(()=>finish('No microphone input. Start again or use text.'),12_000)
    }
    socket.on('close',cleanup)
    socket.on('error',() => { cleanup(); socket.terminate() })
    stream.on('error',() => close(1011,'Audio input unavailable.'))
    socket.on('message',async(buf,binary) => {
      if (closed || ending) return
      if(Date.now()>=expires)return close(1008,'Demo expired.')
      if (started) {
        if (!binary && buf.toString() === 'STOP')return finish('Voice stopped.')
        if (!binary || !buf.length || buf.length%2 || buf.length>4096 || (total+=buf.length)>5_760_000 || stream.writableNeedDrain)
          return close(1008,'Audio limit reached.')
        resetStall()
        send({audioInput:{promptName,contentName,content:buf.toString('base64')}})
        return
      }
      if(binary)return close(1008,'Review source before starting voice.')
      let reviewed
      try { reviewed=voiceContext(buf.toString(),user,cache) }
      catch { return close(1008,'Check the approved excerpts and reopen the snapshot before retrying.') }
      if(!Number.isSafeInteger(maxSessions)||sessions>=maxSessions)return close(1013,'Voice demo allowance reached. Use typed investigation.')
      started=true
      clearTimeout(timer);resetStall()
      timer=setTimeout(() => finish('Session limit reached.'),180_000)
      try {
        for (const event of startEvents(reviewed.context,promptName,contentName,reviewed.history)) send(event)
        // While approval is pending, frames stay in the existing bounded local
        // stream. No client or model request exists yet.
        if(governanceEnabled) {
          try{await authorizeOperation(user,'/api/voice',{consent:true},controller.signal)}
          catch{return close(1008,'Voice unavailable. Check workspace policy and access.')}
          if(closed||controller.signal.aborted)return
          if(ending||Date.now()>=expires)return close(1000,'Voice stopped.')
        }
        if(!permit('voice',3,3_600_000))return close(1013,'Voice session limit reached. Try in an hour or use text.')
        sessions++
        client = new BedrockRuntimeClient(modelConfig)
        const res=await client.send(new InvokeModelWithBidirectionalStreamCommand({modelId:models.voice,body:stream}),{abortSignal:controller.signal})
        if(governanceEnabled)void recordOperation(user,'/api/voice',{}, {},controller.signal)
        for await (const frame of res.body) {
          if (closed || socket.readyState !== 1) break
          if (!frame.chunk) throw Object.assign(Error('Stream error'),{name:Object.keys(frame)[0]})
          if (socket.bufferedAmount > 1_000_000) return close(1008,'Audio connection too slow.')
          relay(JSON.parse(Buffer.from(frame.chunk.bytes).toString()).event)
        }
        if (!closed) close(1000,reasonOnEnd||'Voice stopped.')
      } catch(error) { if (!closed) close(1011,publicReason(error)) }
    })
  })
}
