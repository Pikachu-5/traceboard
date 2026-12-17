// A conservative subset of CODEOWNERS. No user-built regular expressions,
// shell expansions, directory traversal, Git calls, or account lookups.
const locations = ['.github/CODEOWNERS','CODEOWNERS','docs/CODEOWNERS']
const alias = /^@[a-zA-Z0-9][a-zA-Z0-9-]{0,79}(?:\/[a-zA-Z0-9_.-]{1,100})?$/
const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const budget = Symbol('matching budget')
function tick(state) { if (--state.left<0) throw budget }

function segment(pattern,text,state) {
  if (!pattern.includes('*')&&!pattern.includes('?')) return pattern===text
  let i=0,j=0,star=-1,start=0
  while (j<text.length) {
    tick(state)
    if (pattern[i]==='*') { star=i++; start=j }
    else if (pattern[i]==='?' || pattern[i]===text[j]) { i++; j++ }
    else if (star>=0) { i=star+1; j=++start }
    else return false
  }
  while (pattern[i]==='*') i++
  return i===pattern.length
}

function matches(rule,path,state) {
  const parts=rule.parts
  let i=0,j=0,star=-1,start=0
  while (j<path.length) {
    tick(state)
    if (parts[i]==='**') { star=i++; start=j }
    else if (parts[i]!=null && segment(parts[i],path[j],state)) { i++; j++ }
    else if (star>=0) { i=star+1; j=++start }
    else return false
  }
  // An explicit trailing "/**" requires a descendant, not the file itself.
  return i===parts.length
}

function parseRule(raw,line) {
  if (raw.length>4096) return null
  const [pattern,...declared]=raw.split(/\s+/)
  if (pattern.length>300 || /[!\\[\]\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(pattern) ||
    pattern.includes('//') || declared.length>24 || declared.some(name=>
      name.length>160 || (!alias.test(name) && !email.test(name)))) return null
  const parts=pattern.replace(/^\//,'').replace(/\/$/,'').split('/')
  if (parts.length>48 || parts.some(s=>!s || s==='.' || s==='..' || s!=='**'&&s.includes('**'))) return null
  if (parts.length===1 && !pattern.startsWith('/') && pattern!=='**') parts.unshift('**')
  if (pattern.endsWith('/')) parts.push('**')
  const owners=[...new Set(declared.filter(name=>alias.test(name)))]
  const withheld=declared.some(name=>email.test(name))
  return {line,pattern,parts,owners,withheld,assigned:owners.length>0 || withheld}
}

export function declaredOwners(repo) {
  const source=locations.find(id=>Object.hasOwn(repo.files,id))
  const rules=[],unsupported=[],byFile=new Map()
  const result={source,unsupported,byFile,limited:false,matched:0}
  if (!source) return result
  const lines=repo.files[source].split('\n')
  for (let i=0;i<lines.length;i++) {
    const text=lines[i].replace(/(?:^|\s)#.*$/,'').trim()
    if (!text) continue
    if (rules.length+unsupported.length>=512) { result.limited=true; return result }
    const rule=parseRule(text,i+1)
    if (rule) rules.push(rule)
    else unsupported.push(i+1)
  }
  // Only declarations later than an unsupported rule are safe to present:
  // that rule might have overridden any earlier match.
  const threshold=unsupported.at(-1) ?? 0
  const state={left:4_000_000}
  rules.reverse()
  try {
    for (const node of repo.nodes) {
      const path=node.id.split('/')
      for (const rule of rules) {
        if (rule.line<=threshold) break
        if (!matches(rule,path,state)) continue
        byFile.set(node.id,rule)
        if (rule.assigned) result.matched++
        break
      }
    }
  } catch (error) {
    if (error!==budget) throw error
    result.limited=true
  }
  return result
}
