import React,{useLayoutEffect,useRef} from 'react'
import {ArrowLeft,ArrowRight,CircleHelp} from 'lucide-react'
import {BoardBrand,canBrandArrive} from './BoardBrand.jsx'
import landscape from './art/dusk.webp?inline'
import BlurText from './micro/BlurText.jsx'
import TiltedCard from './micro/TiltedCard.jsx'

// Winter owns the only illustration. A separate sheet keeps input and focus
// states independent of the moving landscape.
export function InvitationLayout({children,entryLink,showcase=false,leaving=false,onLeave}) {
  const sheet=useRef(null)
  useLayoutEffect(()=>{
    if(!leaving)return
    if(!canBrandArrive()){onLeave();return}
    const media=window.matchMedia('(prefers-reduced-motion: reduce)')
    const anim=sheet.current.animate([{transform:'translateX(0)'},{transform:'translateX(-100%)'}],
      {duration:340,easing:'cubic-bezier(.52,.03,.25,1)',fill:'forwards'})
    const changed=()=>{if(media.matches)onLeave()}
    anim.onfinish=onLeave
    media.addEventListener('change',changed)
    return ()=>{anim.onfinish=null;anim.cancel();media.removeEventListener('change',changed)}
  },[leaving,onLeave])
  return <main ref={sheet} className="tb-auth" data-leaving={leaving||undefined} inert={leaving}>
    <div className="tb-auth-spread">
      <div className="tb-entry-story" style={leaving?{"--entry-landscape":`url("${landscape}")`}:undefined}>
        <div>
          <BoardBrand signIn/>
          <p className="tb-entry-question">{showcase?<>
            <span className="sr-only">Where does this repo start?</span>
            <span aria-hidden="true"><BlurText text="Where does" delay={55}/><br/><em><BlurText text="this repo start?" delay={55}/></em></span>
          </>:<>Where does <br/><em>this repo start?</em></>}</p>
          <p className="tb-entry-caption">Ask about unfamiliar code. Follow the answer across the map to the exact file and line.</p>
          {showcase&&<EntryTrace/>}
        </div>
      </div>
      <section className="tb-auth-entry" aria-labelledby="tb-auth-title"><div className="tb-auth-fields">
        {children}
        {entryLink==='signin'&&<a className="tb-judge-return" href="/"><ArrowLeft aria-hidden="true"/>Back to workspace sign-in</a>}
      </div></section>
    </div>
  </main>
}

// Decorative example using Traceboard's actual app entry, not a second board
// or a control. The form itself does not move.
function EntryTrace(){
  return <TiltedCard className="tb-entry-preview" aria-hidden="true" amplitude={4}>
    <div className="tb-entry-trace">
      <svg viewBox="0 0 278 100" className="tb-entry-route" fill="none">
        <path className="tb-entry-branches" d="M26 52H74 M74 52V24H115 M74 52V79H115"/>
        <path className="tb-entry-active-route" pathLength="1" d="M74 52H115"/>
        <rect className="tb-entry-node" x="16" y="46" width="12" height="12" rx="3"/>
        <circle className="tb-entry-node" cx="74" cy="52" r="4"/>
        <rect className="tb-entry-node" x="115" y="19" width="36" height="10" rx="4"/>
        <rect className="tb-entry-node" x="115" y="74" width="36" height="10" rx="4"/>
        <path className="tb-entry-circle" pathLength="1" d="M219 40C247 45 236 64 193 68C151 72 103 69 108 51C111 40 149 35 197 36"/>
      </svg>
      <span className="tb-entry-trace-file">src/main.jsx</span>
      <span className="tb-entry-trace-note">Start here</span>
    </div>
  </TiltedCard>
}

export function EntryEmpty({busy,onOpen,onHelp,revealing=false}) {
  return <main className="welcome tb-entry-empty tb-arrival-content" inert={revealing}>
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
