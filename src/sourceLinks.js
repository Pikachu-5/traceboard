// Construct external links from our own pinned identity, not from arbitrary
// URLs found in source code, imported metadata or a pasted ref.
export function sourceLink(repo,id,line) {
  if (!/^[a-f0-9]{40}$/i.test(repo.commit) || !Number.isSafeInteger(line) || line<1 ||
      typeof id!=='string' || id.split('/').some(part=>!part || part==='.' || part==='..')) return null
  const path=repo.commit+'/'+id.split('/').map(encodeURIComponent).join('/')
  const parts=repo.name.split('/')
  if (parts.some(p=>!p || p==='.' || p==='..' || !/^[\w.-]+$/.test(p))) return null
  if (repo.connector==='gitlab' && parts.length>=3 && parts[0]==='gitlab.com')
    return {label:'GitLab',url:'https://gitlab.com/'+parts.slice(1).join('/')+'/-/blob/'+path+'#L'+line}
  if (repo.connector==='bitbucket' && parts.length===3 && parts[0]==='bitbucket.org')
    return {label:'Bitbucket',url:'https://bitbucket.org/'+parts.slice(1).join('/')+'/src/'+path+'#lines-'+line}
  if (parts.length===2 && [undefined,'github','github-app'].includes(repo.connector))
    return {label:'GitHub',url:'https://github.com/'+repo.name+'/blob/'+path+'#L'+line}
  return null
}
