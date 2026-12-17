import React from 'react'
import {ChevronDown,Play,Trash2} from 'lucide-react'
import {cleanBrief} from './evidence.js'
import {emptySession,replayPlan,withSession} from './session.js'

export function Citations({references=[],open,remove}) {
  return references.map((ref,i)=><div className="nt-row nt-reference" key={i}>
    <button title={ref.id} onClick={()=>open(ref.id,ref.line)}>{ref.id}:{ref.line}</button>
    {remove && <button aria-label={'Remove reference '+(i+1)} onClick={()=>remove(i)}><Trash2/></button>}
  </div>)
}

function Actions({plan}) {
  if(!plan)return null
  return <details>
    <summary><ChevronDown/>{plan.actions.length} canvas actions</summary>
    <ol className="nt-actions">{plan.actions.map((a,i)=><li key={i}>
      <strong>{a.type}</strong>{[a.id,a.line,a.view,a.source,a.target,a.ids?.join(' → '),a.text].filter(Boolean).join(' · ')}
    </li>)}</ol>
  </details>
}

export default function Session({
  repo,book,locked,persist,recent,edit,setEdit,inspect,replay,report,authorize,previous,showDecision
}) {
  const session=book.session||emptySession()
  function save() {
    const {excludePlan,plan,...rest}=edit
    const entry={...rest,time:new Date().toISOString(),reviewed:true,...(plan&&!excludePlan?{plan}:{})}
    if(persist(withSession(book,{...session,entries:[entry,...session.entries]}))) {
      setEdit(null)
      report('Saved the reviewed summary and source references. No audio or raw transcript was recorded.')
    }
  }
  function remove(i) {
    if(!confirm('Forget this investigation in the current notebook? Independent copies stay unchanged.'))return
    persist(withSession(book,{...session,entries:session.entries.filter((_,n)=>n!==i)}))
  }
  async function play(entry) {
    if(!await authorize())return
    try {
      const plan=replayPlan(repo,entry)
      if(plan)replay(plan)
    } catch(e) {report(e.message,true)}
  }
  function makeActive(i) {
    const decisions=session.decisions.filter((_,n)=>n!==i)
    if(book.brief.confirmed) decisions.unshift(book.brief)
    else if(Object.values(book.brief).some(value=>typeof value==='string' && value.trim())) {
      report('Confirm or remove the current decision draft first.',true);return
    }
    if(persist(withSession({...book,brief:session.decisions[i]},{...session,decisions})))showDecision()
  }
  return <>
    <p>Replay saved steps on this exact revision without a model call. Summaries describe past investigations, not observed runtime behavior.</p>
    {!locked && !edit && <div className="nt-item">
      <strong>This session</strong>
      <p>Choose a question to review before saving. Unselected questions stay in this tab.</p>
      {recent.map((item,i)=><button type="button" className="nt-choice" key={i} onClick={()=>setEdit(item)}>
        {item.question || item.summary || 'Review walkthrough'}
      </button>)}
      <button onClick={()=>setEdit({origin:'manual',question:'',summary:'',references:[]})}>Write a summary</button>
    </div>}
    {!locked && edit && <div className="nt-item">
      <strong>Review this investigation</strong>
      <label className="nt-field">Question (optional)
        <textarea rows={2} maxLength={1000} value={edit.question} onChange={e=>setEdit({...edit,question:e.target.value})}/>
      </label>
      <label className="nt-field">Session summary
        <textarea rows={3} maxLength={1200} value={edit.summary} onChange={e=>setEdit({...edit,summary:e.target.value})}/>
      </label>
      <Citations references={edit.references} open={inspect} remove={index=>setEdit({...edit,
        references:edit.references.filter((_,n)=>n!==index)})}/>
      {edit.plan && <>
        <label className="nt-check"><input type="checkbox" checked={!edit.excludePlan}
          onChange={e=>setEdit({...edit,excludePlan:!e.target.checked})}/>Keep the canvas actions and captions below</label>
        <Actions plan={edit.plan}/>
      </>}
      <p>Review captions and file paths for sensitive text. This does not save the source or a recording.</p>
      <div className="nt-row">
        <button className="nt-main" disabled={!edit.summary.trim()} onClick={save}>Save summary</button>
        <button onClick={()=>setEdit(null)}>Cancel</button>
      </div>
    </div>}
    {session.entries.length>0 && <div className="nt-item"><strong>Saved investigations</strong>
      {session.entries.map((e,i)=><div key={i} className="nt-chapter">
        <small>{e.origin==='model'?'Model interpretation':e.origin==='static'?'Source investigation':'Personal note'} · {new Date(e.time).toLocaleString()}</small>
        {e.question && <strong>{e.question}</strong>}
        <p>{e.summary}</p>
        <Actions plan={e.plan}/>
        <Citations references={e.references} open={inspect}/>
        <div className="nt-row">
          {replay && (e.plan || e.references.length>0) && <button className="nt-main" onClick={()=>play(e)}><Play/>Replay on map</button>}
          {!locked && <button aria-label={'Forget investigation '+(i+1)} onClick={()=>remove(i)}><Trash2/>Forget</button>}
        </div>
      </div>)}
    </div>}
    {!!session.decisions.length && <div className="nt-item">
      <strong>Other confirmed decisions</strong>
      {session.decisions.map((brief,i)=><details key={i}>
        <summary><ChevronDown/>{brief.title}</summary>
        <p>{brief.author} · {brief.confirmedAt?new Date(brief.confirmedAt).toLocaleString():'Confirmed in this revision'}</p>
        {Object.entries(cleanBrief(brief,repo)).filter(([k,v])=>typeof v==='string' && v && !['author','title','confirmedAt'].includes(k))
          .map(([k,v])=><p key={k}><b>{k}:</b> {v}</p>)}
        <Citations references={brief.references} open={inspect}/>
        {!locked && <button disabled={previous} onClick={()=>makeActive(i)}>Open for revision</button>}
      </details>)}
    </div>}
    {!session.entries.length && !session.decisions.length && !edit &&
      <p>No previous summaries or additional decisions saved for this revision.</p>}
  </>
}
