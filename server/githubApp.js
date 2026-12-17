import {sign} from 'node:crypto'
import {ApiError,requireValue,unavailable} from './errors.js'
import {limits,locator,readBounded,readScopedTree} from './import.js'

const denied='No matching GitHub App grant. Ask the administrator to authorize this exact repository and account.'
const positive=value=>Number.isSafeInteger(value) && value>0
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')

// Trust only an operator-owned allowlist, never a browser-supplied installation
// number, token, redirect or owner. Local sessions do not distinguish users.
function grants(user,env) {
  let entries
  try { entries=JSON.parse(env.TRACEBOARD_GITHUB_APP_REPOS || '[]') } catch {}
  if (env.TRACEBOARD_HOSTED!=='1' || !user || user==='local' ||
      !Array.isArray(entries) || entries.length>64 ||
      !/^[\w-]{1,100}$/.test(env.TRACEBOARD_GITHUB_APP_CLIENT_ID||'') ||
      !env.TRACEBOARD_GITHUB_APP_PRIVATE_KEY) return []
  return entries.filter(e=>e && e.actor===user && typeof e.name==='string' && positive(e.repositoryId) && positive(e.installationId))
}

export function hasAppGrant(user,env=process.env) {
  return grants(user,env).length>0
}

function grant(user,name,env) {
  const matches=grants(user,env).filter(e=>e.name===name)
  return matches.length===1 ? matches[0] : null
}

function appJwt(env) {
  const seconds=Math.floor(Date.now()/1000)
  const base=encode({typ:'JWT',alg:'RS256'})+'.'+encode({iat:seconds-60,exp:seconds+240,iss:env.TRACEBOARD_GITHUB_APP_CLIENT_ID})
  return base+'.'+sign('RSA-SHA256',Buffer.from(base),env.TRACEBOARD_GITHUB_APP_PRIVATE_KEY).toString('base64url')
}

export async function appSource(user,url,scope,abort,env=process.env) {
  const {name,kind,value}=locator(url)
  requireValue(!kind || kind==='commit' || kind==='tree','For a GitHub App use a repository, branch or commit link. Specify folders separately.')
  const access=grant(user,name,env)
  requireValue(access,denied,403,'SOURCE_ACCESS')
  const signal=AbortSignal.any([AbortSignal.timeout(35_000),...(abort?[abort]:[])])
  let token, budget=30_000_000
  const headers=(bearer,accept='application/vnd.github+json')=>({
    Authorization:'Bearer '+bearer,Accept:accept,'User-Agent':'Traceboard-repo-viewer'
  })
  async function request(route,bearer,cap,options={}) {
    const res=await fetch('https://api.github.com/'+route,{
      headers:headers(bearer),signal,...options,redirect:'error',credentials:'omit'
    })
    if (!res.ok) {
      await res.body?.cancel()
      if ([401,403,404,422].includes(res.status)) throw new ApiError(denied,403,'SOURCE_ACCESS')
      throw unavailable('GitHub App access is unavailable. Try a narrower folder or retry later.')
    }
    const bytes=await readBounded(res,Math.min(cap,budget),'GitHub App response too large. Choose a narrower folder.')
    budget-=bytes.length
    return bytes
  }
  try {
    const jwt=appJwt(env)
    const result=JSON.parse(await request('app/installations/'+access.installationId+'/access_tokens',jwt,128_000,{
      method:'POST',headers:{...headers(jwt),'Content-Type':'application/json'},
      body:JSON.stringify({repository_ids:[access.repositoryId],permissions:{contents:'read'}})
    }))
    if (typeof result.token==='string' && /^[\x21-\x7e]{20,2048}$/.test(result.token)) token=result.token
    const expires=Date.parse(result.expires_at)
    requireValue(token && expires>Date.now()+5_000 && expires<=Date.now()+3_660_000 &&
      result.permissions?.contents==='read' &&
      Object.entries(result.permissions).every(([k,v])=>['contents','metadata'].includes(k) && v==='read') &&
      Array.isArray(result.repositories) && result.repositories.length===1 &&
      result.repositories[0].id===access.repositoryId && result.repositories[0].full_name===name,
    'The installation did not return a repository-scoped read token.',403,'SOURCE_ACCESS')
    const base='repos/'+name
    const metadata=async(resource,_optional=false,max=1_000_000)=>
      JSON.parse(await request(base+(resource?'/'+resource:''),token,max))
    const info=await metadata('')
    requireValue(info.id===access.repositoryId && info.full_name===name && info.private===true,denied,403,'SOURCE_ACCESS')
    const ref=value||info.default_branch
    requireValue(typeof ref==='string' && ref.length<=255 && /^[\w./-]+$/.test(ref) &&
      ref.split('/').every(p=>p && p!=='.' && p!=='..'),'Choose a branch or a commit.')
    const commit=(await request(base+'/commits/'+encodeURIComponent(ref),token,256,{
      headers:headers(token,'application/vnd.github.sha')
    })).toString().trim()
    requireValue(/^[a-f0-9]{40}$/.test(commit) && (kind!=='commit' || commit.startsWith(value.toLowerCase())),
      'Unable to verify the requested private commit.',409,'COMMIT_MISMATCH')
    const readBlob=(oid,signal)=>request(base+'/git/blobs/'+oid,token,limits.file,{
      signal,headers:headers(token,'application/vnd.github.raw+json')
    })
    // No installation token is ever forwarded to another origin, a raw URL or
    // an archive host. readScopedTree verifies Git blob hashes before indexing.
    const repo=await readScopedTree({name,commit,scope,signal,metadata,readBlob})
    repo.notices.push('Private GitHub App import. Source is session-only and cannot be published as a hosted snapshot.')
    return {...repo,ref,connector:'github-app',access:'installation'}
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (signal.aborted) throw new ApiError('GitHub App import timed out or was cancelled.',408,'IMPORT_TIMEOUT',true)
    throw unavailable('Unable to verify this GitHub App source. Check server configuration and retry.')
  } finally {
    // Use a fresh timeout even on a cancelled import. If GitHub is offline,
    // the token still expires within an hour; never persist it for retries.
    if (token) {
      try {
        const response=await fetch('https://api.github.com/installation/token',{
          method:'DELETE',headers:headers(token),signal:AbortSignal.timeout(3_000),credentials:'omit',redirect:'error'
        })
        await response.body?.cancel()
      } catch {}
    }
  }
}
