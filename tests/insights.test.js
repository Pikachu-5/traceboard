import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {trace} from '../src/evidence.js'
import {declaredOwners} from '../src/ownership.js'
import {churnLayer,historyLimit,historyTemplate,parseHistory,ownershipLayer,runtimeLayer,staticLayer,heatForNodes} from '../src/insights.js'
import {advanceShelf,compareSnapshots} from '../src/revisionShelf.js'
import {inventoryFolder,reviewPage} from '../src/inventory.js'
import {previewFolder,readFolder} from '../src/workspace.js'

const sha=value=>createHash('sha256').update(value).digest('hex')
function fixture(files,extra={}) {
  const digest=sha(JSON.stringify(files))
  return {files,mode:'folder',name:'tiny',commit:null,revision:digest.slice(0,12),digest,edges:[],
    nodes:Object.keys(files).map(id=>({id,hash:sha(files[id]),lines:files[id].split('\n').length})),...extra}
}
const repo=fixture({'src/x.js':'let i=1\n++i\n','src/y.js':'export const y=0','README.md':'read me'})

test('only exact CODEOWNERS paths pass local hidden-file and metadata filters',()=>{
  const ids=['CODEOWNERS','docs/CODEOWNERS','.github/CODEOWNERS','.github/workflows/data.yml','.git/HEAD',
    '.github/CODEOWNERS.txt','extra/CODEOWNERS','private/CODEOWNERS','other/.github/CODEOWNERS','../CODEOWNERS']
  const p=previewFolder(ids.map(id=>({size:100,webkitRelativePath:'sample/'+id})))
  assert.deepEqual(p.items.map(item=>item.id).sort(),ids.slice(0,3).sort())
  assert.equal(p.total,ids.length)
})

test('declarations honor precedence, glob depth, empty overrides and withheld emails',()=>{
  const sample=fixture({'CODEOWNERS':'* @wrong','docs/CODEOWNERS':'* @also-wrong',
    '.github/CODEOWNERS':'# project\n* @base\n/src/** @org/dev @lead\n/src/test/* @qa # only direct\n/src/test/z.js\n**/README.?d team@example.com\n',
    'src/x.js':'','src/test/nested/b.js':'','src/test/b.js':'','src/test/z.js':'','docs/README.md':'','README.md':'','lib/a.js':''})
  const layer=ownershipLayer(sample), map=layer.points
  assert.equal(layer.evidence.source,'.github/CODEOWNERS')
  assert.equal(map.get('src/test/nested/b.js').description,'@org/dev, @lead')
  assert.equal(map.get('src/test/b.js').anchor.line,4)
  assert.equal(map.get('src/test/z.js').value,0)
  assert.equal(map.get('src/test/z.js').anchor.line,5)
  assert.equal(map.get('README.md').description,'email withheld')
  assert.equal(map.get('docs/README.md').description,'email withheld')
  assert.equal(map.get('lib/a.js').description,'@base')
  assert.equal(ownershipLayer(sample,'@qa').points.size,1)
  assert.deepEqual(layer.aliases,['@base','@lead','@org/dev','@qa'])
})

test('unsupported declarations and rule budgets cannot silently resurrect stale owners',()=>{
  const report=declaredOwners(fixture({'CODEOWNERS':'* @base\n!*.js @unknown\n/src/ @current','src/a.js':'','a.js':''}))
  assert.deepEqual(report.unsupported,[2])
  assert.equal(report.byFile.has('a.js'),false)
  assert.equal(report.byFile.get('src/a.js').owners[0],'@current')
  const limited=declaredOwners(fixture({'CODEOWNERS':'* @base\n'.repeat(513),'a.js':''}))
  assert.equal(limited.limited,true);assert.equal(limited.byFile.size,0)
  assert.equal(declaredOwners(repo).source,undefined)
})

const start='2026-12-01T00:00:00.000Z',end='2026-12-02T00:00:00.000Z'
const history=()=>({...historyTemplate(repo),origin:'Reviewed export',from:start,until:end,totalCommits:4,commits:[
  {sha:'a'.repeat(40),at:start,contributor:'c1',files:[{id:'src/x.js',added:2,removed:1},{id:'gone.js',added:8,removed:0}]},
  {sha:'b'.repeat(40),at:end,contributor:null,files:[{id:'src/x.js',added:3,removed:0},{id:'src/y.js',added:1,removed:0}]}
]})
test('churn ranks exact supplied paths and keeps missing records distinct from zero',()=>{
  const review=parseHistory(repo,JSON.stringify(history()))
  assert.deepEqual(review.aliases,['c1'])
  assert.equal(JSON.stringify(review).includes('gone.js'),false)
  const all=churnLayer(review)
  assert.deepEqual([all.total,all.records,all.missing,all.anonymous,all.commits],[7,4,1,1,2])
  assert.equal(all.points.get('src/x.js').samples.length,2)
  assert.equal(all.points.has('README.md'),false)
  assert.equal(churnLayer(review,'c1').total,3)
  const heat=heatForNodes([{id:'src',members:['src/x.js','src/y.js']},{id:'src/y.js'},{id:'README.md'}],all)
  assert.deepEqual(heat.map(h=>[h.value,h.covered,h.ratio]),[[7,2,1],[1,1,1/7]])
})
test('untrusted history rejects wrong pins, duplicates, extra attributes, invalid counts, paths, PII and ranges',()=>{
  for (const mutate of [
    v=>{v.digest='0'.repeat(64)},v=>{v.commit='f'.repeat(40)},v=>{v.revision='new'},
    v=>{v.name='another'},v=>{v.commits[0].files.push(v.commits[0].files[0])},
    v=>{v.commits[0].files[0].added=-1},v=>{v.commits[0].files[0].id='../x.js'},
    v=>{v.commits[0].message='sensitive'},v=>{v.commits[0].contributor='test@example.com'},
    v=>{v.commits[1].sha=v.commits[0].sha},v=>{v.commits[0].at='2026-12-03T00:00:00.000Z'},
    v=>{v.totalCommits=1},v=>{v.commits=[]},v=>{v.from='last week'}
  ]) {
    const v=history();mutate(v)
    assert.throws(()=>parseHistory(repo,JSON.stringify(v)))
  }
  assert.throws(()=>parseHistory(repo,'x'.repeat(historyLimit+1)),/1 MiB/)
})
test('runtime overlays retain exact event anchors and gaps without promoting static connectivity',()=>{
  const envelope={type:'trace',version:1,revision:repo.revision,digest:repo.digest,mode:'simulated',origin:'external',runId:'run',
    scenario:'test',patchHash:'base',harnessHash:'h',imageDigest:'i',fixtureDigest:'f',adapter:'js',limits:'2s',seed:'1'}
  const event={worker:'a',kind:'write',request:'x',symbol:'x',summary:'',id:'src/x.js',line:2}
  const run=trace(repo,{...envelope,events:[{...event,eventId:'1',sequence:1,offsetMs:10},
    {...event,eventId:'2',sequence:3,line:99,offsetMs:17},{...event,eventId:'3',sequence:4,kind:'read'}]})
  const layer=runtimeLayer(run)
  assert.deepEqual([layer.records,layer.missing,layer.gaps,layer.timed,layer.first,layer.last],[3,1,1,2,10,17])
  assert.equal(layer.points.get('src/x.js').line,2)
  assert.equal(runtimeLayer(run,'write').points.get('src/x.js').value,1)
  const edges=[{source:'src/x.js',target:'src/y.js',kind:'import',line:2},{source:'README.md',target:'src/y.js',kind:'inferred',line:1}]
  const links=staticLayer({...repo,edges})
  assert.equal(links.points.get('src/y.js').value,1)
  assert.equal(links.points.get('src/x.js').value,0)
  assert.equal(layer.points.has('src/y.js'),false)
})

test('revision comparison keeps original snapshots; only unique exact moves pair',()=>{
  const old=fixture({'same':'same','old':'moved','del':'gone','duplicate':'shared','survivor':'shared','diff':'old'},
    {snapshotId:'never-retain',token:'must-not-leak',omitted:1})
  const current=fixture({'same':'same','next':'moved','new':'added','copy':'shared','survivor':'shared','diff':'new'})
  const [saved]=advanceShelf([],old,current)
  old.files.old='after import mutation'
  assert.equal(saved.files.old,'moved');assert.equal(saved.snapshotId,undefined);assert.equal(saved.token,undefined)
  const review=compareSnapshots(saved,current)
  assert.deepEqual(review.counts,{Added:2,Removed:2,Changed:1,Moved:1,Unchanged:2})
  assert.equal(review.ambiguous,2)
  assert.equal(review.partial,true)
  assert.equal(review.rows.find(row=>row.kind==='Moved').to,'next')
  assert.deepEqual(advanceShelf([saved],current,current),[saved])
})

test('revision shelf is capped by project, scope, provider, access and history length',()=>{
  const base=fixture({'a':'f'},{mode:'github',connector:'github',commit:'0'.repeat(40)})
  let old=base,shelf=[]
  for (let i=1;i<=5;i++) {
    const next={...base,commit:String(i).repeat(40)}
    shelf=advanceShelf(shelf,old,next);old=next
  }
  assert.equal(shelf.length,3)
  for(const change of [{hosted:true},{access:'installation'},{access:'restricted'},{connector:'github-app'},{connector:'gitlab'},
      {name:'other'},{scope:'another'},{mode:'restore'}]) {
    assert.deepEqual(advanceShelf(shelf,old,{...base,...change}),[])
    assert.equal(compareSnapshots({...base,...change},old),null)
  }
})

test('metadata paging matches synchronous filtering, cancels before reading and preserves source caps',async()=>{
  const files=Array.from({length:540},(_,i)=>({webkitRelativePath:'sample/src/'+(540-i)+(i%11?'.js':'.bin'),size:1,
    arrayBuffer:()=>{throw Error('must not read source')}}))
  const result=await inventoryFolder(files,{yieldControl:async()=>{}})
  assert.deepEqual(result,previewFolder(files))
  assert.equal(reviewPage(result.items,0).end,200)
  assert.equal(reviewPage(result.items,99).end,result.items.length)
  assert.equal(reviewPage([],2).page,0)
  const ctrl=new AbortController()
  await assert.rejects(inventoryFolder(files,{signal:ctrl.signal,yieldControl:async()=>ctrl.abort()}),{name:'AbortError'})
  await assert.rejects(readFolder(result,Array(1501).fill(result.items[0]),ctrl.signal,()=>{}),/1,500/)
})
