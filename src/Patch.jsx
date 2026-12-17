import React,{useState,useMemo} from 'react'
import {createTwoFilesPatch} from 'diff'
import {download} from './evidence.js'

export default function Patch({repo,id,close}){
  const source=repo.files[id]
  const [edited,edit]=useState(source)
  const safe=!/[\r\n\t\\]/.test(id)&&!id.startsWith('/')&&!id.split('/').includes('..')
  const patch=useMemo(()=>edited===source?'':createTwoFilesPatch('a/'+id,'b/'+id,source,edited,repo.revision,'proposal',{context:3,timeout:500}),[edited])
  const tests=repo.nodes.filter(n=>/(__tests__|tests?\/|[._]test[._]|[._]spec[._]|test_)/i.test(n.id))
  return <section className="patch">
    <b>Proposed edit · {repo.revision}</b>
    <p>Only the preview changes. No code runs. Review the exported diff before sharing.</p>
    <textarea aria-label="Proposed source" spellCheck={false} value={edited} maxLength={200000} onChange={e=>edit(e.target.value)}/>
    <pre>{patch??'Diff too expensive. Try a smaller edit.'}</pre>
    <p>Possible tests · {tests.slice(0,4).map(n=>n.id).join(', ')||'None detected'}</p>
    <div className="row"><button onClick={close}>Discard</button><button className="primary" disabled={!safe||!patch} onClick={()=>download(repo.revision+'.patch',patch)}>Export patch</button></div>
  </section>
}
