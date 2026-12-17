import React,{useState} from 'react'
export default function Login({post,onSuccess}){
  const [user,setUser]=useState(''),[password,setPassword]=useState(''),[session,setSession]=useState(''),[issue,setIssue]=useState('')
  async function submit(e){
    e.preventDefault()
    try{
      const result=await post('login',{user,password,session})
      setPassword('');setIssue('')
      if(result.session){setUser(result.user);setSession(result.session)}
      else onSuccess()
    }catch(e){setIssue(e.message)}
  }
  return <div className="shade"><section className="modal">
    <h2>Traceboard</h2><p>{session?'Choose a new password with upper and lower case letters, a number and a symbol.':'Sign in with your private invitation.'}</p>
    <form onSubmit={submit} style={{display:'grid'}}>
      {!session&&<input type="email" aria-label="Email" placeholder="Email" required value={user} onChange={e=>setUser(e.target.value)}/>}
      <input type="password" aria-label="Password" placeholder={session?'New password':'Password'} required value={password} onChange={e=>setPassword(e.target.value)}/>
      <button className="primary">{session?'Set password':'Sign in'}</button>
    </form><p role="alert">{issue}</p>
  </section></div>
}
