import React from 'react'
import {ArrowRight,CircleHelp} from 'lucide-react'
import {BoardBrand} from './BoardBrand.jsx'

// The landscape comes from Winter once, behind both routes. Keep the text and
// form on opaque surfaces where they overlap the ridgeline.
export function InvitationLayout({children,brandRef}) {
  return <main className="tb-auth">
    <div className="tb-auth-sheet">
      <div className="tb-entry-signature"><BoardBrand signIn brandRef={brandRef}/></div>
      <div className="tb-entry-story">
        <h2>New repo.<br/><span>Where do I start?</span></h2>
        <p>Ask about the code. Follow the answer to the file and line that explain it.</p>
      </div>
      <section className="tb-auth-entry" aria-labelledby="tb-auth-title">{children}</section>
    </div>
  </main>
}

export function EntryEmpty({busy,onOpen,onHelp}) {
  return <main className="welcome tb-entry-empty">
    <BoardBrand/>
    {!busy&&<>
      <button className="welcome-help" type="button" data-welcome-help aria-label="Help: quick tour" title="Help: quick tour" onClick={onHelp}><CircleHelp aria-hidden="true"/></button>
      <section aria-labelledby="empty-repo-title">
        <h1 id="empty-repo-title">Find your first file.</h1>
        <p>Open a repository to see how its files connect and ask where to begin.</p>
        <button className="primary" onClick={onOpen}>Open repo <ArrowRight aria-hidden="true"/></button>
      </section>
    </>}
  </main>
}
