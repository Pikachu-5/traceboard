import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,Ticket} from 'lucide-react'
import StatusMark from './micro/StatusMark.jsx'
import {InvitationLayout} from './EntryHome.jsx'
import {beginBrandArrival} from './BoardBrand.jsx'

export default function Login({post,onSuccess}){
  const [user,setUser]=useState(''),[password,setPassword]=useState(''),[session,setSession]=useState(''),[issue,setIssue]=useState('')
  const [busy,setBusy]=useState(false),pending=useRef(false),brand=useRef(null),secret=useRef(null)
  useEffect(()=>{if(session)secret.current?.focus()},[session])
  async function submit(e){
    e.preventDefault()
    if(pending.current)return
    pending.current=true;setBusy(true);setIssue('')
    try{
      const result=await post('login',{user,password,session})
      setPassword('')
      if(result.session){setUser(result.user);setSession(result.session)}
      else {beginBrandArrival(brand.current);onSuccess()}
    }catch(error){setIssue(error.message||'Sign-in failed. Please try again.')}
    finally{pending.current=false;setBusy(false)}
  }
  return <InvitationLayout brandRef={brand} showcase={!session}>
        <h1 id="tb-auth-title">{session?'Set your password':'Open your workspace'}</h1>
        <p className="tb-auth-intro">{session?'Complete your invitation with a new password.':'Use the email from your invitation.'}</p>
        <form onSubmit={submit} aria-busy={busy}>
          {!session&&<label htmlFor="tb-auth-email">Email<input id="tb-auth-email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={e=>setUser(e.target.value)}/></label>}
          <label htmlFor="tb-auth-password">{session?'New password':'Password'}<input ref={secret} id="tb-auth-password" type="password" autoComplete={session?'new-password':'current-password'} required value={password}
            aria-describedby={session?'tb-auth-rules':undefined} onChange={e=>setPassword(e.target.value)}/></label>
          {session&&<p id="tb-auth-rules">Use upper and lower case letters, a number and a symbol.</p>}
          {issue&&<p role="alert" className="tb-auth-error">{issue}</p>}
          <button type="submit" disabled={busy} className="tb-auth-submit">{busy?(session?'Setting password…':'Signing in…'):(session?'Set password':'Sign in')}
            {busy?<span aria-hidden="true"><StatusMark status="pending"/></span>:<ArrowRight aria-hidden="true"/>}
          </button>
        </form>
        {!session&&<a className="tb-judge-link" href="/judge">
          <Ticket aria-hidden="true"/>Enter with a judge code<ArrowRight aria-hidden="true"/>
        </a>}
  </InvitationLayout>
}
