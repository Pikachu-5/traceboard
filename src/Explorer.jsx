import React,{useDeferredValue,useMemo,useState} from 'react'
import {ChevronRight,FileCode2,Folder,Search,X} from 'lucide-react'
import SwipeRow from './micro/SwipeRow.jsx'
import GlideSelect from './micro/GlideSelect.jsx'
import {Glyph} from './art/Icons.jsx'
import {rank} from './investigation.js'
import {searchFiles,leaf} from './workspace.js'

function Tree({items,open,ask,focus,level=0}) {
  const folders=new Map(),files=[]
  for (const n of items) {
    const parts=n.id.split('/')
    if(parts.length===level+1||level>=24) files.push(n)
    else {
      const key=parts[level]
      if(!folders.has(key)) folders.set(key,[])
      folders.get(key).push(n)
    }
  }
  return <>
    {[...folders].map(([key,children])=><details key={key} open={(level===0&&items.length<100)||children.some(n=>n.id===focus)}>
      <summary title={key}><ChevronRight/><Folder/><span>{key}</span><small>{children.length}</small></summary>
      <Tree items={children} ask={ask} open={open} focus={focus} level={level+1}/>
    </details>)}
    {files.map(n=><SwipeRow key={n.id} id={n.id} ask={ask}><button title={n.id} aria-current={focus===n.id?'location':undefined} onClick={()=>open(n.id)}>
      <FileCode2/><span>{leaf(n.id)}</span>
    </button></SwipeRow>)}
  </>
}

function Coverage({repo,open}) {
  const c=repo.coverage
  return <details className="coverage">
    <summary><ChevronRight/>Index coverage <small>{repo.nodes.length} files</small></summary>
    <p>Revision <code>{repo.revision}</code>{repo.commit&&<> · commit <code>{repo.commit}</code></>}</p>
    {c?<p>{c.enumerated} enumerated · {c.selected} selected · {c.parsed} parsed as JS/TS · {c.excluded} excluded · {c.unreadable} unreadable · {c.pending} pending</p>
      :<p>{repo.skipped} files skipped.</p>}
    {Object.entries(c?.reasons||{}).map(([key,count])=><small key={key}>{key}: {count} </small>)}
    {!!repo.omitted&&<p>{repo.omitted} more omitted in your browser.</p>}
    {repo.notices?.map((s,i)=><p key={i}>{s}</p>)}
    <details>
      <summary>Model availability</summary>
      <p>{repo.hosted?'Hosted source index':'Local source index'} · {repo.capabilities?.region||'AWS region not configured'}</p>
      {['text','patch','sketch','voice'].map(feature=><p key={feature}>
        <strong>{feature}</strong> · {repo.capabilities?.[feature]?'Configured: '+repo.capabilities.models?.[feature]:'Off'}
      </p>)}
      <p>Configuration is not an access check. Each model action needs approval and can incur charges.</p>
      <p>{repo.capabilities?.runner ? 'Local Docker experiments are configured. Review checks the Linux engine and pinned image.' :
        'Local Docker experiments are off.'}{' '}
        {repo.capabilities?.fixtureRunner ? 'Restricted fixture experiments are configured for your account.' :
          'Restricted fixture experiments are off for this account.'}</p>
    </details>
    <p>Dashed links are inferred. Static imports and references are not runtime events. Other languages may only have symbol or text coverage.</p>
    {!!repo.packages?.length&&<details><summary>Packages · {repo.packages.length}</summary>
      {repo.packages.slice(0,50).map(pkg=><details key={pkg.id}>
        <summary>{pkg.id==='.'?'Repository root':pkg.id} · {pkg.files} files</summary>
        <p>{pkg.languages.join(', ')} · {pkg.tests} test files</p>
        <p>{Object.entries(pkg.analysis).map(([key,n])=>n+' '+key).join(' · ')}</p>
        {[...new Set([...pkg.entrypoints,...pkg.manifests])].map(id=><button key={id} onClick={()=>open(id)}>{id}</button>)}
      </details>)}
    </details>}
    {!!c?.placeholders?.length&&<details><summary>Files outside the index</summary>
      <p>Examples of omitted paths. Their content is not available for tracing.</p>
      {c.placeholders.map(item=><p key={item.id}>{item.id} · {item.reason}</p>)}
    </details>}
    {!!repo.cycles?.length&&<details><summary>Cycles ({repo.cycles.length})</summary>
      {repo.cycles.slice(0,15).map((loop,i)=><button key={i} onClick={()=>open(loop[0])}>{loop.join(' → ')}</button>)}
    </details>}
    {!!repo.unresolved?.length&&<details><summary>Unresolved ({repo.unresolved.length})</summary>
      {repo.unresolved.slice(0,50).map((r,i)=><button key={i} onClick={()=>open(r.id,r.line)}>{r.id}:{r.line} → {r.spec}</button>)}
    </details>}
  </details>
}

export default function Explorer({repo,focus,open,close,load,searchRef,ask}) {
  const [term,search]=useState(''),[language,setLanguage]=useState(''),[kind,setKind]=useState('')
  const query=useDeferredValue(term)
  const languages=useMemo(()=>[...new Set(repo.nodes.map(n=>n.language||n.ext).filter(Boolean))].sort(),[repo])
  const results=useMemo(()=>query.trim()||language||kind?searchFiles(repo,query,language,kind):null,[repo,query,language,kind])
  const starts=useMemo(()=>repo.ticket?rank(repo,repo.ticket.title):repo.suggestions||[],[repo])
  return <aside className="tree" aria-label="Explorer">
    <header><h2><Glyph name="folder"/>Explorer</h2><button aria-label="Close explorer" onClick={close}><X/></button></header>
    <div className="search">
      <label><Search/><input type="search" ref={searchRef} value={term} onChange={e=>search(e.target.value)} aria-label="Search repository" placeholder="Find files, code or symbols"/></label>
      <div className="fields">
        <GlideSelect value={language} ariaLabel="Language" options={[
          {value:'',label:'All languages'},...languages.map(value=>({value,label:value}))
        ]} size="sm" menuWidth={172} onChange={setLanguage}/>
        <GlideSelect value={kind} ariaLabel="Match type" options={[
          {value:'',label:'Everything'},{value:'path',label:'Paths'},{value:'symbol',label:'Symbols'},{value:'code',label:'Code'}
        ]} size="sm" menuWidth={142} align="right" onChange={setKind}/>
      </div>
    </div>
    <div className="tree-scroll">
      {repo.ticket&&<div className="ticket">
        <strong>#{repo.ticket.number} {repo.ticket.title}</strong>
        {repo.ticket.kind==='pull'&&repo.url&&<div className="row">{['base','head'].map(side=>
          <button key={side} aria-pressed={repo.side===side} onClick={()=>load('github',{url:repo.url,scope:repo.scope,side})}>{side} {repo.ticket[side]?.slice(0,7)}</button>
        )}</div>}
      </div>}
      {results?<div className="results">
        <p aria-live="polite">{results.length===150?'First 150 matches':results.length?results.length+' matches':'No matches. Try a different path or filter.'}</p>
        {results.map((r,i)=><button key={i} onClick={()=>open(r.id,r.line)}>
          <strong>{r.text||'(blank line)'}</strong><small>{r.type} · {r.id}:{r.line}</small>
        </button>)}
      </div>:<>
        {starts.length>0&&<details className="starts" open>
          <summary><ChevronRight/>{repo.ticket?'Likely starting points':'Start here'}</summary>
          {starts.slice(0,3).map(s=><button key={s.id} onClick={()=>open(s.id,s.line)}>
            <strong>{s.id}:{s.line}</strong><small>{s.reason||'Matched '+(s.hits||[]).join(', ')}</small>
          </button>)}
        </details>}
        <nav aria-label="Files"><Tree items={repo.nodes} ask={ask} focus={focus} open={open}/></nav>
      </>}
      <Coverage {...{repo,open}}/>
    </div>
    <footer>{repo.nodes.length} files · {repo.nodes.reduce((s,n)=>s+n.symbols.length,0)} symbols · Static map</footer>
  </aside>
}
