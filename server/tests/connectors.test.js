import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,verify} from 'node:crypto'
import {crc32} from 'node:zlib'
import {archiveSource,remoteSource,projectLocator} from '../connectors.js'
import {appSource} from '../githubApp.js'
import {sourceLink} from '../../src/sourceLinks.js'
import {encodeSnapshot,decodeSnapshot} from '../published.js'

const commit='a'.repeat(40), other='b'.repeat(40)
const run=(url,more)=>remoteSource('alice',{url,...more})
const json=Response.json.bind(Response)

// Uncompressed ZIP fixture, entirely in memory. The comment deliberately
// resembles a real Git commit but must never confer identity on local input.
function zip(files,comment=commit) {
  const payload=[],directory=[]
  let offset=0
  for (const [path,text] of Object.entries(files)) {
    const name=Buffer.from(path),data=Buffer.from(text),local=Buffer.alloc(30),header=Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20,4); local.writeUInt16LE(0x800,6)
    local.writeUInt32LE(crc32(data),14)
    local.writeUInt32LE(data.length,18); local.writeUInt32LE(data.length,22); local.writeUInt16LE(name.length,26)
    header.writeUInt32LE(0x02014b50); header.writeUInt16LE(0x0314,4)
    local.copy(header,6,4,30); header.writeUInt32LE(0x81a40000,38); header.writeUInt32LE(offset,42)
    payload.push(local,name,data); directory.push(header,name)
    offset+=local.length+name.length+data.length
  }
  const dir=Buffer.concat(directory),end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(directory.length/2,8); end.writeUInt16LE(directory.length/2,10)
  end.writeUInt32LE(dir.length,12); end.writeUInt32LE(offset,16); end.writeUInt16LE(comment.length,20)
  return Buffer.concat([...payload,dir,end,Buffer.from(comment)])
}

test('invalid hosts, paths, credentials, refs and scopes are rejected without fetching',async t=>{
  let reads=0
  t.mock.method(globalThis,'fetch',async()=>{reads++;throw Error('No network')})
  for(const url of ['https://evil.net/acme/app','https://user@gitlab.com/acme/app','https://bitbucket.org:443/ws/repo',
    'https://bitbucket.org/workspace/repo/src/../secret','https://gitlab.com/group/%2frepo','https://gitlab.com/gr/repo?access_token=x',
    'http://gitlab.com/user/repo','https://bitbucket.org/org/repo/pull-requests/1','https://gitlab.com/one',
    'https://gitlab.com/group/repo/-/commit/notasha','https://gitlab.com/../project','https://github.com/org/repo/../bad'])
    await assert.rejects(run(url))
  await assert.rejects(run('https://gitlab.com/acme/repo',{scope:'../secrets'}))
  await assert.rejects(run('https://gitlab.com/acme/repo',{access:'installation'}))
  await assert.rejects(run('https://github.com/acme/repo',{access:'pat'}))
  assert.equal(reads,0)
  assert.equal(projectLocator('https://gitlab.com/co/ops/app.git').slug,'co/ops/app')
})

test('GitLab subgroup: immutable ZIP by exact project ID, scoped paths and honest provenance after restore',async t=>{
  const urls=[]
  let returned=commit,visibility='public',comment=commit
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    urls.push(url)
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    if (url==='https://gitlab.com/api/v4/projects/acme%2Fteam%2Fapp')
      return json({visibility,id:42,path_with_namespace:'acme/team/app',default_branch:'trunk'})
    if (url==='https://gitlab.com/api/v4/projects/42/repository/commits/feature%2Ftest%2Fsrc') return new Response(null,{status:404})
    if (url.startsWith('https://gitlab.com/api/v4/projects/42/repository/commits/')) return json({id:returned})
    if (url==='https://gitlab.com/api/v4/projects/42/repository/archive.zip?sha='+commit+'&include_lfs_blobs=false')
      return new Response(zip({'repo/src/a.js':'export const safe=1','repo/readme.md':'hi'},comment))
    throw Error('Unexpected request')
  })
  const origin='https://gitlab.com/acme/team/app'
  const repo=await run(origin+'/-/tree/feature/test/src')
  assert.equal(urls.length,4)
  assert.equal(repo.ref,'feature/test')
  assert.equal(repo.scope,'src')
  assert.equal(repo.connector,'gitlab')
  assert.equal(repo.commit,commit)
  assert.deepEqual(Object.keys(repo.files),['src/a.js'])
  const encoded=encodeSnapshot(repo)
  const restored=decodeSnapshot(encoded.bytes,{revision:repo.revision,commit,digest:encoded.digest,hasNotebook:false})
  assert.deepEqual(sourceLink(restored,'src/a b.js',2),{label:'GitLab',url:origin+'/-/blob/'+commit+'/src/a%20b.js#L2'})
  returned=other
  await assert.rejects(run(origin+'/-/commit/'+commit),e=>e.code==='COMMIT_MISMATCH')
  returned=commit;comment=other
  await assert.rejects(run(origin),e=>e.code==='COMMIT_MISMATCH')
  visibility='private'
  await assert.rejects(run(origin),e=>e.code==='SOURCE_ACCESS')
})

test('Bitbucket walks only pinned API objects; ignores hostile links and rejects substituted object commits',async t=>{
  const base='https://api.bitbucket.org/2.0/repositories/acme/repo'
  const src=base+'/src/'+commit+'/'
  const urls=[]
  const external='https://example.invalid/never-fetch'
  let actual=commit, next=src+'?pagelen=100&page=opaque-cursor'
  const item=(path,attributes=[],type='commit_file')=>({path,type,attributes,commit:{hash:actual},size:2,links:{self:{href:external}}})
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    urls.push(url)
    assert.equal(options.redirect,'error')
    if (url===base) return json({full_name:'acme/repo',is_private:false,mainbranch:{name:'main'}})
    if (url===base+'/commit/main') return json({hash:commit})
    if (url===src+'?pagelen=100') return json({values:[item('src',[],'commit_directory'),item('link.txt',['link']),item('node_modules',[],'commit_directory')],next})
    if (url===src+'?pagelen=100&page=opaque-cursor') return json({values:[item('.env.txt'),item('mod.js',['subrepository'])]})
    if (url===src+'src/?pagelen=100') return json({values:[item('src/a b.js')]})
    if (url===src+'src/a%20b.js') return new Response('ok')
    throw Error('Unexpected request')
  })
  const url='https://bitbucket.org/acme/repo'
  const repo=await run(url)
  assert.equal(urls.length,6)
  assert.ok(urls.every(x=>x.startsWith(base)))
  assert.deepEqual(Object.keys(repo.files),['src/a b.js'])
  assert.equal(repo.files['src/a b.js'],'ok')
  assert.equal(repo.coverage.reasons.link,1)
  assert.equal(repo.coverage.reasons.submodule,1)
  // An unvisited subtree makes coverage partial even with no pending files.
  assert.equal(repo.coverage.pending,0)
  assert.equal(repo.coverage.complete,false)
  const saved=encodeSnapshot(repo)
  const restored=decodeSnapshot(saved.bytes,{digest:saved.digest,revision:repo.revision,commit,hasNotebook:false})
  assert(restored.notices.some(note=>note.includes('partial inventory')))
  assert.equal(sourceLink(repo,'src/a b.js',1).url,url+'/src/'+commit+'/src/a%20b.js#lines-1')
  next=external
  await assert.rejects(run(url),e=>e.code==='COMMIT_MISMATCH')
  next=src.replace(commit,other)+'?pagelen=100&page=foreign-revision'
  await assert.rejects(run(url),e=>e.code==='COMMIT_MISMATCH')
  assert(!urls.includes(external))
  assert(!urls.some(a=>a.includes(other)))
  actual=other
  await assert.rejects(run(url),e=>e.code==='COMMIT_MISMATCH')
})

test('local ZIP accepts flat and wrapped projects, rejects deceptive paths and never honors comments as commit IDs',async()=>{
  const load=files=>archiveSource({name:'project.zip',data:zip(files).toString('base64')})
  const flat=await load({'a.js':'x','.github/CODEOWNERS':'* @team','CODEOWNERS':'* @root',
    'docs/CODEOWNERS':'* @docs','.github/private.js':'no','other/CODEOWNERS':'no'})
  assert.equal(flat.commit,null)
  assert.equal(flat.connector,'zip')
  assert.deepEqual(Object.keys(flat.files).sort(),['.github/CODEOWNERS','CODEOWNERS','a.js','docs/CODEOWNERS'])
  assert.equal(sourceLink(flat,'a.js',1),null)
  const repo=await load({'wrap/src/demo.js':'throw Error("Do not execute")','wrap/.env.txt':'ignored'})
  assert.deepEqual(Object.keys(repo.files),['src/demo.js'])
  await assert.rejects(load({'../bad.js':'bad'}))
  await assert.rejects(load({'.hidden/never.js':'bad'}))
  await assert.rejects(archiveSource({name:'../bad.zip',data:'abc'}))
  await assert.rejects(archiveSource({name:'bad.zip',data:'not-a-zip'}))
})

test('private GitHub App requires exact actor + repository before any request; short-lived token remains server-side and is revoked',async t=>{
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const name='acme/private-app',user='alice'
  const grant={actor:user,name,repositoryId:101,installationId:3}
  const env={
    TRACEBOARD_HOSTED:'1',
    TRACEBOARD_GITHUB_APP_REPOS:JSON.stringify([grant]),
    TRACEBOARD_GITHUB_APP_CLIENT_ID:'Iv1-test',
    TRACEBOARD_GITHUB_APP_PRIVATE_KEY:privateKey.export({format:'pem',type:'pkcs8'})
  }
  const payload='export const privateValue=3'
  const oid=createHash('sha1').update('blob '+payload.length+'\0'+payload).digest('hex')
  const token='installation-test-'+'x'.repeat(32)
  let source=payload,permission='read',requests=0,revocations=0
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    requests++
    assert.equal(opts.redirect,'error')
    assert.equal(new URL(url).origin,'https://api.github.com')
    const bearer=opts.headers.Authorization.slice(7)
    if (url.endsWith('/app/installations/3/access_tokens')) {
      assert.equal(opts.method,'POST')
      const parts=bearer.split('.')
      assert.ok(verify('RSA-SHA256',Buffer.from(parts.slice(0,2).join('.')),publicKey,Buffer.from(parts[2],'base64url')))
      assert.deepEqual(JSON.parse(opts.body),{repository_ids:[101],permissions:{contents:'read'}})
      return json({token,expires_at:new Date(Date.now()+3600_000).toISOString(),
        permissions:{contents:permission,metadata:'read'},repositories:[{id:101,full_name:name}]})
    }
    assert.equal(bearer,token)
    if (url.endsWith('/installation/token')) { revocations++;assert.equal(opts.method,'DELETE');return new Response(null,{status:204}) }
    if (url.endsWith('/repos/'+name)) return json({id:101,private:true,full_name:name,default_branch:'main'})
    if (url.endsWith('/commits/main')) return new Response(commit)
    if (url.endsWith('/git/trees/'+commit+'?recursive=1')) return json({tree:[{type:'blob',mode:'100644',path:'file.ts',sha:oid,size:payload.length}]})
    if (url.endsWith('/git/blobs/'+oid)) return new Response(source)
    throw Error('Unexpected request')
  })
  const open=(actor,project,settings=env)=>appSource(actor,project,'',undefined,settings)
  await assert.rejects(open('bob',name),e=>e.code==='SOURCE_ACCESS')
  await assert.rejects(open(user,name+'2'),e=>e.code==='SOURCE_ACCESS')
  await assert.rejects(open(user,name,{...env,TRACEBOARD_HOSTED:'0'}),e=>e.code==='SOURCE_ACCESS')
  assert.equal(requests,0)
  const repo=await open(user,name)
  assert.equal(repo.connector,'github-app')
  assert.equal(repo.files['file.ts'],payload)
  assert.equal(repo.commit,commit)
  assert.ok(!JSON.stringify(repo).includes(token))
  assert.throws(()=>encodeSnapshot(repo),e=>e.code==='SOURCE_ACCESS')
  assert.equal(revocations,1)
  source='tampered'
  await assert.rejects(open(user,name),e=>e.code==='COMMIT_MISMATCH')
  assert.equal(revocations,2)
  permission='write'
  await assert.rejects(open(user,name),e=>e.code==='SOURCE_ACCESS')
  assert.equal(revocations,3)
})

test('GitLab 406 on ZIP falls back to its pinned tree, rejects corrupted bytes, and skips linked or private raw blobs',async t=>{
  const base='https://gitlab.com/api/v4/projects/',api=base+'73/repository/'
  const src='export const hello=3'
  const oid=createHash('sha1').update('blob '+Buffer.byteLength(src)).update(Buffer.from([0])).update(src).digest('hex')
  const fetched=[]
  let current=src
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    fetched.push(url)
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    if(url===base+'org%2Fsample')return json({visibility:'public',id:73,path_with_namespace:'org/sample',default_branch:'main'})
    if(url===api+'commits/main')return json({id:commit})
    if(url===api+'archive.zip?sha='+commit+'&include_lfs_blobs=false')return json({message:'Not Acceptable'},{status:406})
    if(url===api+'tree?ref='+commit+'&recursive=true&per_page=100&page=1&path=src')
      return json([
        {path:'src/app.ts',type:'blob',mode:'100644',id:oid},
        {path:'src/private-key.txt',type:'blob',mode:'100644',id:other},
        {path:'src/subrepo',type:'commit',mode:'160000',id:other},
        {path:'src/alias.ts',type:'blob',mode:'120000',id:other}
      ])
    if(url===api+'blobs/'+oid+'/raw')return new Response(current)
    throw Error('Unexpected request')
  })
  const repo=await run('https://gitlab.com/org/sample',{scope:'src'})
  assert.equal(repo.commit,commit)
  assert.equal(repo.scope,'src')
  assert.deepEqual(Object.keys(repo.files),['src/app.ts'])
  assert.deepEqual(repo.coverage.reasons,{private:1,submodule:1,link:1})
  assert.equal(fetched.filter(url=>url.includes('/blobs/')).length,1)
  assert(repo.notices.some(note=>note.includes('verified Git objects')))
  current='export const hello=9'
  await assert.rejects(run('https://gitlab.com/org/sample',{scope:'src'}),e=>e.code==='COMMIT_MISMATCH')
})

function mockGitLabFallback(t,sources,read,archive=()=>new Response(null,{status:406})) {
  const base='https://gitlab.com/api/v4/projects/', api=base+'84/repository/'
  const blobs=new Map()
  const tree=sources.map((text,i)=>{
    const id=createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex')
    blobs.set(api+'blobs/'+id+'/raw',i)
    return {path:i+'.txt',type:'blob',mode:'100644',id}
  })
  t.mock.method(globalThis,'fetch',async (url,{signal})=>{
    if(url===base+'org%2Fbatch')return json({visibility:'public',id:84,path_with_namespace:'org/batch',default_branch:'main'})
    if(url===api+'commits/main')return json({id:commit})
    if(url===api+'archive.zip?sha='+commit+'&include_lfs_blobs=false')return archive()
    if(url===api+'tree?ref='+commit+'&recursive=true&per_page=100&page=1')return json(tree)
    if(blobs.has(url))return read(blobs.get(url),signal)
    throw Error('Unexpected request')
  })
  return signal=>remoteSource('alice',{url:'https://gitlab.com/org/batch'},signal)
}

test('GitLab excludes oversize blobs and admits other verified bytes in tree order despite reverse completion',async t=>{
  // Exactly 78 of these fit. One oversize, one over the 8 MB budget,
  // and one beyond the 80-read limit must have distinct explanations.
  const sources=Array.from({length:81},(_,i)=>String(i).padEnd(i===0?180001:102000,'x'))
  let peak=0,reads=0
  const waiting=[]
  const open=mockGitLabFallback(t,sources,i=>new Promise(resolve=>{
    reads++
    waiting.push(()=>resolve(new Response(sources[i])))
    peak=Math.max(peak,waiting.length)
    if(waiting.length===1)setImmediate(()=>{for(const finish of waiting.splice(0).reverse())finish()})
  }))
  const repo=await open()
  assert.equal(peak,4)
  assert.equal(reads,80)
  assert.equal(repo.coverage.complete,false)
  assert.deepEqual(repo.coverage.reasons,{remoteBudget:1,oversize:1,budget:1})
  assert.deepEqual(Object.keys(repo.files),Array.from({length:78},(_,i)=>(i+1)+'.txt'))
})

test('GitLab counts a canceled oversized archive and blobs against one terminal byte budget',async t=>{
  // Both request limits are crossed by the last blob's chunk. An ordinary
  // per-blob size rejection can skip that file; a cumulative breach cannot.
  const sources=Array.from({length:41},(_,i)=>String(i).padEnd(i===40?180_001:122_000,'x'))
  const reads=[]
  let archiveBytes=0,archiveCancelled=false
  const archive=()=>new Response(new ReadableStream({
    pull(controller){
      const bytes=Math.min(64_000,25_000_001-archiveBytes)
      if(!bytes){controller.close();return}
      archiveBytes+=bytes
      controller.enqueue(new Uint8Array(bytes))
    },
    cancel(){archiveCancelled=true}
  },{highWaterMark:0}))
  const open=mockGitLabFallback(t,sources,i=>{reads.push(i);return new Response(sources[i])},archive)
  await assert.rejects(open(),e=>e.status===413 && e.code==='IMPORT_TOTAL_LIMIT')
  assert.equal(archiveBytes,25_000_001)
  assert.equal(archiveCancelled,true)
  assert.equal(reads.length,41)
})

test('GitLab cancels sibling reads on a failed hash and never starts the next batch',async t=>{
  const started=[],cancelled=[]
  const open=mockGitLabFallback(t,Array.from({length:7},(_,i)=>'text '+i),(i,signal)=>{
    started.push(i)
    if(i===0)return new Response('wrong contents')
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
      cancelled.push(i);reject(signal.reason)
    },{once:true}))
  })
  await assert.rejects(open(),e=>e.code==='COMMIT_MISMATCH')
  assert.deepEqual(started,[0,1,2,3])
  assert.deepEqual(cancelled,[1,2,3])
})

test('GitLab does not publish the last batch if the caller cancels during a read',async t=>{
  const stop=new AbortController()
  const open=mockGitLabFallback(t,['ok'],()=>{
    stop.abort()
    return new Response('ok')
  })
  await assert.rejects(open(stop.signal),e=>e.code==='IMPORT_TIMEOUT')
})
