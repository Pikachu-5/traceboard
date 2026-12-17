import {posix as path} from 'node:path'

// Lightweight adapters only: a package import is evidence of a dependency,
// not proof that any function ran or that the compiler chose this declaration.
export function languageIndex(paths,files,project) {
  const namespaces=new Map(), modules=new Map()
  const add=(key,id) => {
    if (!namespaces.has(key)) namespaces.set(key,[])
    namespaces.get(key).push(id)
  }
  for (const id of paths) {
    if (path.basename(id) === 'go.mod') {
      const name=files[id].match(/^\s*module\s+["']?([\w./~-]+)/m)?.[1]
      if (name) modules.set(path.dirname(id),name)
    }
  }
  for (const id of paths) {
    const base=project.packageOf(id)
    if (id.endsWith('.go') && !id.endsWith('_test.go') && modules.has(base)) {
      add('go:'+path.join(modules.get(base),path.relative(base,path.dirname(id))),id)
    }
    if (/\.(?:java|kt)$/.test(id)) {
      const name=files[id].match(/^\s*package\s+([\w.]+)/m)?.[1]
      if (name) {
        add('jvm:'+name+'.'+path.parse(id).name,id)
        add('jvm:'+name+'.*',id)
      }
    }
    if (id.endsWith('.cs')) {
      const name=files[id].match(/^\s*namespace\s+([\w.]+)/m)?.[1]
      if (name) add('cs:'+name,id)
    }
  }
  return function forFile(id,ext,link,missing,notices) {
    const dir=path.dirname(id), root=project.packageOf(id)
    let inGoImports=false
    function members(key,line) {
      const ids=namespaces.get(key) || []
      if (ids.length>8) notices.add('Package references show up to eight candidate members each.')
      for (const target of ids.slice(0,8)) link(target,line,'inferred')
    }
    function rustModule(base,parts,line) {
      // Rust modules may be foo.rs or foo/mod.rs. Stop before an item name.
      for (let size=parts.length; size>0; size--) {
        const stem=path.join(base,...parts.slice(0,size))
        const target=[stem+'.rs',stem+'/mod.rs'].find(p => Object.hasOwn(files,p))
        if (target) { link(target,line,'inferred'); return true }
      }
      return false
    }
    return (s,line) => {
      if (ext === 'go') {
        if (/^\s*import\s*\(/.test(s)) { inGoImports=true; return }
        if (inGoImports && /^\s*\)/.test(s)) { inGoImports=false; return }
        const match=inGoImports ? s.match(/^\s*(?:[\w.]+\s+)?"([^"]+)"/) : s.match(/^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/)
        if (match) members('go:'+match[1],line)
      }
      if (ext === 'java' || ext === 'kt') {
        const spec=s.match(/^\s*import\s+(static\s+)?([\w.*]+)/)
        if (spec) members('jvm:'+(spec[1] ? spec[2].split('.').slice(0,-1).join('.') : spec[2]),line)
      }
      if (ext === 'cs') {
        const spec=s.match(/^\s*(?:global\s+)?using\s+([\w.]+)\s*;/)?.[1]
        if (spec) members('cs:'+spec,line)
      }
      if (ext === 'rs') {
        const mod=s.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/)?.[1]
        const local=/^(?:lib|main|mod)\.rs$/.test(path.basename(id)) ? dir : path.join(dir,path.parse(id).name)
        if (mod && !rustModule(local,[mod],line)) missing(line,mod)
        const spec=s.match(/^\s*(?:pub\s+)?use\s+(crate|self|super)::([\w:]+)/)
        if (spec) {
          const prefix=spec[1] === 'crate' ? path.join(root,'src') : spec[1] === 'super' ? path.dirname(local) : local
          rustModule(prefix,spec[2].split('::').filter(Boolean).slice(0,20),line)
        }
      }
      if (/^(?:cpp|cc|c|h|hpp)$/.test(ext)) {
        const target=s.match(/^\s*#\s*include\s*<([^>]+)>/)?.[1]
        if (target) link(project.find(path.join(root,'include',target)) || project.find(path.join(root,target)),line,'inferred')
      }
      if (ext === 'md') {
        for (const match of s.matchAll(/\]\(([^()\s?#]+)(?:[?#][^\s)]*)?\)/g)) {
          const spec=match[1]
          if (spec.includes(':') || spec.startsWith('//')) continue
          const destination=spec.startsWith('/') ? spec.slice(1) : path.join(dir,spec)
          if (Object.hasOwn(files,destination)) link(destination,line,'reference')
        }
      }
    }
  }
}

export function summarizePackages(nodes) {
  const summaries=new Map()
  for (const node of nodes) {
    const id=node.package
    if (!summaries.has(id)) summaries.set(id,{
      id,files:0,languages:new Set(),entrypoints:[],manifests:[],tests:0,
      analysis:{parsed:0,inferred:0,partial:0,inventory:0}
    })
    const p=summaries.get(id)
    p.files++
    p.languages.add(node.language)
    p.analysis[node.analysis]++
    if (node.role === 'entrypoint') p.entrypoints.push(node.id)
    if (node.role === 'manifest') p.manifests.push(node.id)
    if (node.role === 'test') p.tests++
  }
  return [...summaries.values()].map(p => ({...p,languages:[...p.languages].sort()}))
}
