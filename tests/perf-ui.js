// Local fixtures for bench-browser.mjs only. No changes to shipped layout limits.
import assert from 'node:assert/strict'

const button=(page,name)=>page.getByRole('button',{name,exact:true})

// A fixed grid keeps all 100 genuine, interactive Diagram nodes visible. The
// shipped condensed overview intentionally does not expose 100 nodes at once.
export const stressLayout={
  name:'traceboard-test-100',enforce:'pre',
  transform(code,id) {
    if(!id.endsWith('/src/repoViews.js'))return
    const start='export async function layoutView(repo,pivot,scope,options={}) {'
    assert(code.includes(start),'Update the test-only projection for layoutView')
    return code.replace(start,start+`
      if(repo.name==='stress'){
        const nodes=repo.nodes.map((n,i)=>({...n,name:n.id,x:40+i%10*184,y:40+Math.floor(i/10)*88,
          width:162,height:56,color:['#d5ecff','#4575a0']}))
        return {nodes,total:nodes.length,width:1900,height:936,links:[],groups:[],
          presentation:projectView(repo,options).presentation}
      }`)
  }
}

// CDP diagnostic: pair the original input timestamp with the main-thread
// Paint that follows the frame where the new stroke/source is observable.
// Never retain a trace file or infer physical display presentation.
async function watchPaint(page,record) {
  const cdp=await page.context().newCDPSession(page)
  const events=[]
  cdp.on('Tracing.dataCollected',({value})=>{
    for(const e of value){
      if(e.name==='Paint'||e.name.startsWith('tb-input:'))
        events.push({name:e.name,ts:e.ts,dur:e.dur||0,pid:e.pid,tid:e.tid})
    }
  })
  await cdp.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing',transferMode:'ReportEvents'})
  return async()=>{
    const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve))
    await cdp.send('Tracing.end')
    await done
    await cdp.detach()
    const marks=new Map(events.filter(e=>e.name!=='Paint').map(e=>[e.name,e]))
    const paints=events.filter(e=>e.name==='Paint')
    for(const [key,input] of marks) {
      if(!key.endsWith(':input'))continue
      const label=key.split(':')[1]
      const ready=marks.get(key.replace(/:input$/,':ready')),end=marks.get(key.replace(/:input$/,':end'))
      const updates=ready&&end?paints.filter(e=>e.tid===input.tid&&e.pid===input.pid&&e.ts>=ready.ts&&e.ts<end.ts):[]
      const elapsed=updates.length?(Math.max(...updates.map(e=>e.ts+e.dur))-input.ts)/1000:null
      record(label+'Paint',elapsed,label==='ink'?16:50)
    }
  }
}

export async function exerciseGestures(page,origin,record,count,trace=false) {
  await page.goto(origin)
  await page.waitForFunction(()=>document.querySelectorAll('svg.diagram .box').length===100)
  const boxes=page.locator('svg.diagram .box')
  const visible=()=>page.evaluate(()=>{
    const bounds=document.querySelector('.diagram').getBoundingClientRect()
    return [...document.querySelectorAll('.diagram .box')].filter(node=>{
      const p=node.getBoundingClientRect()
      return p.left>=bounds.left&&p.right<=bounds.right&&p.top>=bounds.top&&p.bottom<=bounds.bottom&&
        node.contains(document.elementFromPoint(p.x+p.width/2,p.y+p.height/2))
    }).length
  })
  assert.equal(await visible(),100)
  const positions=await page.evaluate(()=>{
    const view=document.querySelector('svg.diagram').getScreenCTM()
    const point=(x,y)=>{const p=new DOMPoint(x,y).matrixTransform(view);return [p.x,p.y]}
    return [point(10,12),point(55,14)]
  })
  const finishTrace=trace?await watchPaint(page,record):null
  await page.evaluate(trace=>{
    let seq=0
    window.startFrames=()=>{
      const gaps=[]
      let previous,raf
      const tick=t=>{if(previous)gaps.push(t-previous);previous=t;raf=requestAnimationFrame(tick)}
      raf=requestAnimationFrame(tick)
      window.stopFrames=()=>{
        cancelAnimationFrame(raf)
        const sorted=gaps.slice().sort((a,b)=>a-b)
        return {measuredIntervals:gaps.length,medianMs:Number(sorted[Math.floor(gaps.length/2)]?.toFixed(2)),
          lost60HzSlots:gaps.reduce((n,gap)=>n+Math.max(0,Math.round(gap*60/1000)-1),0),
          intervalsOver25Ms:gaps.filter(ms=>ms>25).length}
      }
    }
    // rAF + a posted task is an observable frame opportunity, not a display
    // presentation fence. Wait for the expected React update and count misses.
    const observe=(ev,label,check)=>{
      const tag='tb-input:'+label+':'+(++seq)
      if(trace)performance.mark(tag+':input',{startTime:ev.timeStamp})
      window.gesture=new Promise(resolve=>{
        const c=new MessageChannel()
        const dispatch=performance.now()-ev.timeStamp
        const poll=()=>requestAnimationFrame(()=>{
          const ready=check()
          if(trace&&ready)performance.mark(tag+':ready')
          c.port2.postMessage(ready)
        })
        c.port1.onmessage=({data:ready})=>{
          const elapsed=performance.now()-ev.timeStamp
          if(!ready&&elapsed<1000)return poll()
          if(trace)performance.mark(tag+':end')
          c.port1.close();c.port2.close()
          resolve({elapsed:ready?elapsed:null,dispatch})
        }
        poll()
      })
    }
    document.addEventListener('click',ev=>{
      const box=ev.target.closest('svg.diagram .box')
      if(!box||!ev.isTrusted||window.skipProbe)return
      const id=box.getAttribute('aria-label')
      observe(ev,'selection',()=>document.querySelector('.source-view h3')?.title===id)
    },true)
    document.addEventListener('pointermove',ev=>{
      if(!ev.buttons||!ev.isTrusted||!ev.target.closest('svg.diagram.pen'))return
      observe(ev,'ink',()=>{
        const lines=document.querySelectorAll('svg.diagram > polyline')
        return lines.length===window.expectedLines&&lines[lines.length-1].points.length===2
      })
    },true)
  },trace)
  const result={visibleNodes:100,links:0,projection:'fixture grid, production Diagram handlers'}
  await button(page,'Draw').click()
  await page.evaluate(()=>window.startFrames())
  for(let i=0;i<count;i++){
    await page.evaluate(()=>{window.gesture=null;window.expectedLines=document.querySelectorAll("svg.diagram > polyline").length+1})
    await page.mouse.move(...positions[0])
    await page.mouse.down()
    await page.mouse.move(...positions[1])
    const timing=await page.evaluate(()=>window.gesture)
    record('ink',timing?.elapsed,16)
    record('inkDispatch',timing?.dispatch)
    await page.mouse.up()
    // Periodically clear to avoid measuring the drawing history limit.
    if(i%20===19||i===count-1){
      await button(page,'Workspace tools').click()
      page.once('dialog',dialog=>dialog.accept())
      await button(page,'Reset layer').click()
    }
  }
  result.inkFrames=await page.evaluate(()=>window.stopFrames())
  await button(page,'Select or move files').click()
  await page.evaluate(()=>{window.skipProbe=true})
  await boxes.nth(0).click()
  await page.locator('.source-view h3').waitFor()
  assert.equal(await visible(),100)
  await page.evaluate(()=>window.startFrames())
  await page.evaluate(()=>{window.skipProbe=false})
  const centers=await boxes.evaluateAll(items=>items.map(node=>{
    const r=node.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]
  }))
  for(let i=1;i<=count;i++){
    await page.evaluate(()=>{window.gesture=null})
    await page.mouse.click(...centers[i%100])
    const timing=await page.evaluate(()=>window.gesture)
    record('selection',timing?.elapsed,50)
    record('selectionDispatch',timing?.dispatch)
  }
  result.selectionFrames=await page.evaluate(()=>window.stopFrames())
  await finishTrace?.()
  return result
}

export async function exerciseVoice(page,origin,record,count) {
  await page.addInitScript(()=>{
    const state=window.probe={starts:0,stops:0,frames:0}
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      const ctx=state.mic=new AudioContext()
      const out=ctx.createMediaStreamDestination(),source=ctx.createConstantSource()
      source.offset.value=0;source.connect(out);source.start()
      await ctx.resume()
      state.track=out.stream.getAudioTracks()[0]
      return out.stream
    }})
    // Route playback through an analyser BEFORE a zero-gain output. No sounds
    // reach the system speakers; observe actual Web Audio samples, not just stop().
    const connect=AudioBufferSourceNode.prototype.connect
    AudioBufferSourceNode.prototype.connect=function(){
      if(!state.analyser){
        const ctx=this.context
        state.analyser=ctx.createAnalyser();state.analyser.fftSize=256
        const sink=ctx.createGain();sink.gain.value=0
        state.analyser.connect(sink).connect(ctx.destination)
      }
      state.starts++
      return connect.call(this,state.analyser)
    }
    const stop=AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop=function(...args){state.stops++;return stop.apply(this,args)}
    const buffer=new Float32Array(256)
    state.playing=()=>{
      if(!state.analyser)return false
      state.analyser.getFloatTimeDomainData(buffer)
      return buffer.some(v=>Math.abs(v)>.01)
    }
    // Deliberately replace, not forward, the browser socket. No cloud SDK.
    window.WebSocket=class {
      constructor(){state.socket=this;this.readyState=0;this.bufferedAmount=0
        queueMicrotask(()=>{this.readyState=1;this.onopen?.()})}
      send(packet){if(typeof packet!=='string')state.frames++}
      close(){this.readyState=3;this.onclose?.({reason:'Fixture stream lost.'})}
    }
    const wave=new Int16Array(24000)
    for(let i=0;i<wave.length;i++)wave[i]=Math.round(12000*Math.sin(i*.08))
    state.sound=()=>state.socket.onmessage({data:wave.buffer.slice(0)})
    state.turn=i=>{
      state.socket.onmessage({data:JSON.stringify({turn:i,role:'USER',caption:'Where does read get value? '+i})})
      state.sound()
    }
    document.addEventListener('click',event=>{
      if(!event.isTrusted||event.target.closest('button')?.textContent.trim()!=='Interrupt')return
      const wasPlaying=state.playing()
      state.silence=new Promise(resolve=>{
        function sample(){
          const ms=performance.now()-event.timeStamp
          if(!wasPlaying||ms>1000)return resolve(null)
          if(!state.playing())return resolve(ms)
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
    },true)
  })
  await page.goto(origin)
  await page.locator('.box[aria-label="api/index.js"]').click()
  await button(page,'Review microphone access').click()
  await button(page,'Start voice').click()
  await page.waitForFunction(()=>window.probe.frames>0)
  for(let i=1;i<=count;i++){
    await page.evaluate(i=>{window.probe.silence=null;window.probe.turn(i)},i)
    await page.waitForFunction(()=>window.probe.playing())
    await button(page,'Interrupt').click()
    const elapsed=await page.evaluate(()=>window.probe.silence)
    record('interruptToSilentGraph',elapsed,150)
    assert.deepEqual(await page.evaluate(()=>{window.probe.sound();return [window.probe.starts,window.probe.stops]}),[i,i],
      'A late audio packet was scheduled after interruption or a source was not stopped')
  }
  await page.evaluate(()=>window.probe.socket.close())
  await page.getByText('Fixture stream lost.',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>window.probe.track.readyState),'ended')
  await page.evaluate(()=>window.probe.mic.close())
  await page.getByLabel('Investigation question').fill('Simulate throttling')
  await button(page,'Trace in source').click()
  await page.getByRole('alert').filter({hasText:'Wait a minute'}).waitFor()
  await button(page,'Close panel').click()
  await page.locator('.box[aria-label="core/value.js"]').click()
  await page.locator('.source-view h3[title="core/value.js"]').waitFor()
  await page.getByLabel('Ask about this map').fill('Find value after interruption')
  await button(page,'Investigate map').click()
  await page.locator('p.quote').filter({hasText:'Find value after interruption'}).waitFor()
  await page.locator('.steps li button[title="core/value.js"]').first().waitFor()
  return {syntheticInterruptions:count,latePacketsRejected:count,streamLossReleasedTrack:true,
    syntheticHttp429:true,sourceAndTypedRetry:true,realSpeechLatency:null}
}
