import React,{useMemo,useState} from 'react'
import {compareSnapshots} from './revisionShelf.js'

const tag=source=>(source.commit||source.revision).slice(0,12)
const context=7

function ReadOnlySource({before,after,row,open}) {
  const [side,setSide]=useState(row.from?'before':'after')
  const left=useMemo(()=>row.from?before.files[row.from].split('\n'):[],[before,row.from])
  const right=useMemo(()=>row.to?after.files[row.to].split('\n'):[],[after,row.to])
  const first=useMemo(()=>{
    let index=0
    while(index<left.length && index<right.length && left[index]===right[index]) index++
    return index===left.length && index===right.length ? 1 : index+1
  },[left,right])
  const [cursor,move]=useState(first)
  const lines=side==='before'?left:right, file=side==='before'?row.from:row.to
  const line=Math.max(1,Math.min(lines.length,cursor))
  const start=Math.max(0,line-context-1)
  return <div className="tb-revision-source">
    <div className="tb-insight-row">
      {row.from&&<button onClick={()=>setSide('before')} aria-pressed={side==='before'}>Before · {tag(before)}</button>}
      {row.to&&<button onClick={()=>setSide('after')} aria-pressed={side==='after'}>Now · {tag(after)}</button>}
    </div>
    <b>{file}</b>
    <small>Read-only snapshot · {lines.length} lines. Line numbers stay on their own snapshot.</small>
    <div className="tb-insight-row">
      <button disabled={line===1} onClick={()=>move(Math.max(1,line-2*context))}>Earlier</button>
      <label>Line <input type="number" min="1" max={lines.length} value={line} onChange={e=>move(Math.trunc(Number(e.target.value))||1)}/></label>
      <button disabled={line===lines.length} onClick={()=>move(Math.min(lines.length,line+2*context))}>Later</button>
    </div>
    <pre tabIndex={0} aria-label={'Source at '+tag(side==='before'?before:after)}>{lines.slice(start,line+context).map((value,i)=>
      <code key={start+i} data-active={start+i+1===line}>{String(start+i+1).padStart(4)}  {value}{'\n'}</code>)}</pre>
    {side==='after'&&<button onClick={()=>open(file,line)}>Inspect current source at L{line}</button>}
  </div>
}

function SnapshotDiff({before,after,open,latest}) {
  const [query,search]=useState(''),[includeAll,include]=useState(false),[page,setPage]=useState(0)
  const comparison=useMemo(()=>compareSnapshots(before,after),[before,after])
  if (!comparison) return <p>No comparable snapshots in this access scope.</p>
  const {rows,counts,ambiguous,partial}=comparison, size=12
  const shown=rows.filter(row=>(includeAll || row.kind!=='Unchanged') &&
    [row.from,row.to].some(id=>id?.toLowerCase().includes(query.trim().toLowerCase())))
  return <>
    <b>{latest?'Since my last visit in this tab':'Earlier snapshot comparison'}</b>
    <small title={(before.commit||before.digest)+' → '+(after.commit||after.digest)}>{tag(before)} → {tag(after)} · {before.nodes.length} → {after.nodes.length} files</small>
    <p>{Object.entries(counts).map(([kind,n])=>n+' '+kind.toLowerCase()).join(' · ')}</p>
    <small>Moves are unique identical contents, not confirmed renames. Edited moves remain separate entries. Notes never move automatically.</small>
    {['folder','archive'].includes(after.mode)&&<p>Compared by input name only. Confirm these are the same project.</p>}
    {partial&&<p>Selected files only. Additions or removals can reflect a changed selection.</p>}
    {!!ambiguous&&<p role="status">{ambiguous} ambiguous entries: multiple or surviving copies. Review manually.</p>}
    <input aria-label="Find a revision path" value={query} placeholder="Find a file in either snapshot" onChange={e=>{search(e.target.value);setPage(0)}}/>
    <label><input type="checkbox" checked={includeAll} onChange={e=>{include(e.target.checked);setPage(0)}}/> Include unchanged files</label>
    <div className="tb-insight-row">
      <small>{shown.length} results</small>
      {shown.length>size&&<>
        <button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <small>{page+1}/{Math.ceil(shown.length/size)}</small>
        <button disabled={(page+1)*size>=shown.length} onClick={()=>setPage(page+1)}>Next</button>
      </>}
    </div>
    {shown.slice(page*size,(page+1)*size).map(row=><RevisionRow key={JSON.stringify([row.from,row.to])} {...{row,before,after,open}}/>)}
  </>
}

function RevisionRow({row,before,after,open}) {
  const [expanded,setExpanded]=useState(false)
  return <details onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary><strong>{row.kind}</strong> · {row.from||row.to}{row.kind==='Moved'?' → '+row.to:''}{row.ambiguous?' · Review match':''}</summary>
    {expanded&&<ReadOnlySource {...{before,after,row,open}}/>}
  </details>
}

export default function RevisionShelf({repo,shelf,open}) {
  const [index,setIndex]=useState(0)
  const before=shelf[index]||shelf[0]
  if (repo.access==='installation'||repo.connector==='github-app') return <p>Previous installation source is not retained. Reopen an authorized revision from its provider.</p>
  if (repo.hosted) return <p>For access safety this tab does not retain prior hosted source. Use Open repo → Private snapshots for authorized history.</p>
  if (!before) return <p>Only this snapshot is available. Re-index after a change or open a different pinned commit of this repository in the same scope. The last three local versions stay in this tab only.</p>
  return <>
    <label>Compare with <select value={before===shelf[0]?0:index} onChange={e=>setIndex(Number(e.target.value))}>
      {shelf.map((s,i)=><option key={i} value={i}>{i===0?'Previous':'Earlier '+(i+1)} · {tag(s)}</option>)}
    </select></label>
    <SnapshotDiff key={before.digest+before.commit} {...{before,open}} after={repo} latest={before===shelf[0]}/>
    <small>Up to three previous source snapshots. Switching projects, access scope or reloading clears this local history.</small>
  </>
}
