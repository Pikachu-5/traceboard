import React from 'react'
import {ArrowLeft,ArrowRight,CircleHelp,Ticket} from 'lucide-react'
import {BoardBrand} from './BoardBrand.jsx'

// Winter owns the only illustration. A separate sheet keeps input and focus
// states independent of the moving landscape.
export function InvitationLayout({children,brandRef,entryLink}) {
  return <main className="tb-auth">
    <header className="tb-entry-signature">
      <BoardBrand signIn brandRef={brandRef}/>
      {entryLink==='judge'&&<a className="tb-judge-link" href="/judge" aria-label="Enter with a judge code"><Ticket aria-hidden="true"/>
        <span className="tb-entry-link-full">Enter with a judge code</span><span className="tb-entry-link-short">Judge code</span>
      </a>}
      {entryLink==='signin'&&<a className="tb-judge-return" href="/" aria-label="Back to workspace sign-in"><ArrowLeft aria-hidden="true"/>
        <span className="tb-entry-link-full">Back to workspace sign-in</span><span className="tb-entry-link-short">Workspace sign-in</span>
      </a>}
    </header>
    <div className="tb-auth-spread">
      <div className="tb-entry-story">
        <div>
          <p className="tb-entry-question">Where does <br/><em>this repo</em> start?</p>
          <p className="tb-entry-caption">Ask about unfamiliar code. Follow the answer across the map to the exact file and line.</p>
        </div>
      </div>
      <section className="tb-auth-entry" aria-labelledby="tb-auth-title"><div className="tb-auth-fields">{children}</div></section>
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
