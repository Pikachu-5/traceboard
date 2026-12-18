import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,FileCode2} from 'lucide-react'
import {BoardBrand,beginBrandArrival} from './BoardBrand.jsx'

function ExampleTrail(){
  return <figure className="tb-auth-preview" aria-labelledby="tb-preview-title">
    <div className="tb-trail-page">
      <h2 id="tb-preview-title">Where does an order get its total?</h2>
      <div className="tb-auth-citation"><FileCode2 aria-hidden="true"/><code>src/order.ts:3</code></div>
      <pre className="tb-auth-code"><code><span>2</span>export function place(x, y) {'{'}{'\n'}<mark><span>3</span>  return sum(x, y)</mark>{'\n'}<span>4</span>{'}'}</code></pre>
      <div className="tb-auth-receipt"><Check aria-hidden="true"/><span>Source pinned to handoff</span></div>
    </div>
    <figcaption>Example walkthrough · no project data</figcaption>
  </figure>
}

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
  return <main className="tb-auth">
    <div className="tb-auth-sheet">
      <section className="tb-auth-entry" aria-labelledby="tb-auth-title">
        <BoardBrand signIn brandRef={brand}/>
        <h1 id="tb-auth-title">{session?'Set your password':'Open your workspace'}</h1>
        <p className="tb-auth-intro">{session?'Complete your invitation with a new password.':'Sign in with the email from your workspace invitation.'}</p>
        <form onSubmit={submit} aria-busy={busy}>
          {!session&&<label htmlFor="tb-auth-email">Email<input id="tb-auth-email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={e=>setUser(e.target.value)}/></label>}
          <label htmlFor="tb-auth-password">{session?'New password':'Password'}<input ref={secret} id="tb-auth-password" type="password" autoComplete={session?'new-password':'current-password'} required value={password}
            aria-describedby={session?'tb-auth-rules':undefined} onChange={e=>setPassword(e.target.value)}/></label>
          {session&&<p id="tb-auth-rules">Use upper and lower case letters, a number and a symbol.</p>}
          {issue&&<p role="alert" className="tb-auth-error">{issue}</p>}
          <button type="submit" disabled={busy} className="tb-auth-submit">{busy?(session?'Setting password…':'Signing in…'):(session?'Set password':'Sign in')}<ArrowRight aria-hidden="true"/></button>
        </form>
      </section>
      <ExampleTrail/>
    </div>
  </main>
}
