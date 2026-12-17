import React,{useState} from 'react'
import {dismissContinuity,recallPatterns,revisionNotice} from './continuity.js'
import './continuity.css'

export default function Continuity({repo,memory,preferences,change,focus,question,open,showHistory}) {
  const [choice,select]=useState('')
  const excluded=new Set(preferences.dismissed)
  const revised=preferences.changes?revisionNotice(repo,focus):null
  const notice=revised&&!excluded.has(revised.key)?revised:null
  const recalls=preferences.notes?recallPatterns(repo,memory,{focus,question}).filter(n=>!excluded.has(n.key)):[]
  function dismiss(key){change(p=>dismissContinuity(p,key))}
  function toggle(e){const {name,checked}=e.target;change(p=>({...p,[name]:checked}))}
  const pending=notice||recalls.length>0
  return <details className="continuity">
    <summary>{pending?'Project cues available':'Project cues'}</summary>
    <div>
      <p>Optional cues use this board only. Nothing is sent to models.</p>
      <label><input name="changes" type="checkbox" checked={preferences.changes} onChange={toggle}/> Notice indexed revision changes</label>
      <label><input name="notes" type="checkbox" checked={preferences.notes} onChange={toggle}/> Recall my saved, cited project patterns</label>
      {!preferences.changes&&!preferences.notes&&<small>Quiet mode is on.</small>}
      {notice&&<article>
        <strong>{notice.total} indexed {notice.total===1?'file changed':'files changed'}</strong>
        <p>{notice.why}</p>
        {notice.active&&<p>The selected file appears in the changes.</p>}
        <ul>{notice.listed.map((item,i)=><li key={i}>{item.kind}: {item.from?item.from+' to ':''}{item.id}</li>)}</ul>
        <button onClick={showHistory}>Review history in Handoff</button>
        <button onClick={()=>dismiss(notice.key)}>Dismiss revision cue</button>
      </article>}
      {recalls.map(({key,entry,why})=><article key={key}>
        <strong>{entry.origin==='decision'?'Confirmed decision':'Saved project pattern'}</strong>
        <p>{entry.summary}</p>
        <small>{why} It is historical context, not an observation of current behavior.</small>
        <div className="continuity-actions">
          <button aria-expanded={choice===key} onClick={()=>select(choice===key?'':key)}>Inspect references</button>
          <button onClick={()=>dismiss(key)}>Dismiss recall</button>
        </div>
        {choice===key&&<ul>{entry.references.map(ref=><li key={ref.id+':'+ref.line}>
          <button onClick={()=>open(ref.id,ref.line)}>{ref.id}:{ref.line}</button>
        </li>)}</ul>}
      </article>)}
      {preferences.notes&&<button onClick={showHistory}>Inspect or remove saved notes in Handoff</button>}
      {preferences.dismissed.length>0&&<button onClick={()=>change(p=>({...p,dismissed:[]}))}>Clear cue dismissals</button>}
    </div>
  </details>
}
