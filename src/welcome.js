export const welcomeKey='traceboard.welcome.seen'

// Anonymous localhost has no person/account identity. Web Locks serializes
// cooperating tabs; the synchronous storage check remains the fallback.
export async function claimLocalWelcome({window:browser=globalThis.window,signal}={}) {
  const claim=()=>{
    if(signal?.aborted)return false
    try{
      const store=browser.localStorage
      if(store.getItem(welcomeKey)!==null)return false
      store.setItem(welcomeKey,'1')
      return true
    }catch{return false}
  }
  try{
    const locks=browser?.navigator?.locks
    if(locks?.request)return await locks.request(welcomeKey,{...(signal?{signal}:{})},claim)
    return claim()
  }catch{return false}
}

export async function claimHostedWelcome({signal,request=globalThis.fetch}={}) {
  if(signal?.aborted)return false
  try{
    const abort=AbortSignal.any([AbortSignal.timeout(4000),...(signal?[signal]:[])])
    const response=await request('/api/welcome/claim',{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:'{}',signal:abort})
    return response.ok&&!abort.aborted&&(await response.json())?.show===true&&!abort.aborted
  }catch{return false}
}
