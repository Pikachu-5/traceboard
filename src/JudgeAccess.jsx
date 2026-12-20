import React,{useCallback,useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Ticket} from 'lucide-react'
import Alpine from './art/Alpine.jsx'
import {BoardBrand} from './BoardBrand.jsx'
import {judgeLimitMessage} from './judgeLimits.js'

const limit=256
const invalid='That judge code is invalid or has expired. Check your private invitation or ask the submitter for a new one.'
const capacity='This invitation has reached its access limit. Ask the submitter for a new link.'
const running='Opening the workspace…'

// A fragment never goes to the web server. Scrub it from browser history
// before starting any request and hand the credential to exactly one consumer.
export function takeJudgeInvite(){
  let invite=new URLSearchParams(location.hash.slice(1)).get('invite')?.trim()||''
  if(location.hash||location.search)history.replaceState(history.state,'',location.pathname)
  return ()=>{const value=invite;invite='';return value}
}

function failure(status,code){
  if(status===410)return invalid
  if(code==='JUDGE_INVITE')return invalid
  if(code==='JUDGE_SEATS')return capacity
  const cap=judgeLimitMessage(code)
  if(cap)return cap+' Ask the submitter to restore access.'
  if(code==='JUDGE_BUSY')return 'Judge access is temporarily busy. Wait a minute and try again.'
  if(code==='JUDGE_SIGNED_IN')return 'You’re signed in to a workspace account. Open your judge link in a private window, or sign out first.'
  if(status===429)return 'Too many attempts just now. Wait a minute and try again.'
  if(status===400||status===401||status===403)return invalid
  if(status===404||status===503)return 'Judge access isn’t available right now. Ask the submitter to check the invitation.'
  return 'Couldn’t open the workspace. Check your connection and try again.'
}

export default function JudgeAccess({takeInvite}){
  const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[issue,setIssue]=useState('')
  const pending=useRef(false),input=useRef(null)
  const redeem=useCallback(async raw=>{
    const value=raw.trim()
    if(pending.current)return
    if(!value||value.length>limit){setIssue(invalid);return}
    pending.current=true;setIssue('');setBusy(true);setCode('')
    try{
      const response=await fetch('/api/judge/redeem',{
        method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',body:JSON.stringify({code:value})
      })
      const data=await response.json().catch(()=>null)
      if(response.ok&&data?.success===true){location.replace('/');return}
      setIssue(failure(response.status,data?.code))
    }catch{setIssue(failure())}
    pending.current=false;setBusy(false)
  },[])
  useEffect(()=>{
    const invite=takeInvite()
    if(invite.length>limit)setIssue(invalid)
    else if(invite)setCode(invite)
  },[takeInvite])
  useEffect(()=>{if(issue)input.current?.focus()},[issue])
  return <main className="tb-auth">
    <div className="tb-auth-sheet">
      <section className="tb-auth-entry" aria-labelledby="tb-auth-title">
        <BoardBrand signIn/>
        <div className="tb-judge-kicker"><Ticket aria-hidden="true"/> Hackathon judging</div>
        <h1 id="tb-auth-title">Judge access</h1>
        <p className="tb-auth-intro" id="tb-judge-help">Use your private judge code to open the real Traceboard workspace. No account needed.</p>
        <p className="tb-judge-privacy">For usage analytics, the organizer sees which features you use and when, under a random session ID. No prompts or code are included.</p>
        <form onSubmit={e=>{e.preventDefault();void redeem(code)}} aria-busy={busy}>
          <label htmlFor="tb-judge-code">Judge access code
            <input id="tb-judge-code" ref={input} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
              required maxLength={limit} readOnly={busy} value={code} aria-describedby="tb-judge-help" aria-invalid={!!issue}
              onChange={e=>{setCode(e.target.value);setIssue('')}}/>
          </label>
          <div className="tb-judge-status" role="status">{busy?running:''}</div>
          {issue&&<p className="tb-auth-error" role="alert">{issue}</p>}
          <button type="submit" disabled={busy||!code.trim()} className="tb-auth-submit">
            Open workspace<ArrowRight aria-hidden="true"/>
          </button>
        </form>
        <a className="tb-judge-return" href="/"><ArrowLeft aria-hidden="true"/> Back to workspace sign-in</a>
      </section>
      <aside className="tb-auth-preview">
        <Alpine/>
        <div><h2>Follow the code.</h2><p>Ask about the repository, inspect a cited line, and watch the assistant draw on the same canvas.</p></div>
      </aside>
    </div>
  </main>
}
