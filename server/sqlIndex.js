// Cross-file SQL hints for simple, unquoted identifiers. Do not execute SQL or
// infer joins by column name. Unknown schemas, quoted names, CTEs and ambiguous
// declarations lose links rather than becoming asserted dependencies.
const declaration = /\bcreate\s+(?:or\s+replace\s+)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?([a-z_]\w*(?:\.[a-z_]\w*)?)(?![\w.])/gi
const use = /\b(?:from|join|references|update|insert\s+into|alter\s+table|delete\s+from)\s+([a-z_]\w*(?:\.[a-z_]\w*)?)(?![\w.])/gi

function sqlLines(code,visit) {
  let block=0, quote='', dollar=''
  const lines=code.split('\n')
  for (let i=0;i<lines.length;i++) {
    const line=lines[i]
    let text=''
    for (let j=0;j<line.length;j++) {
      const c=line[j], next=line[j+1]
      if (dollar) {
        if (c==='$'&&line.startsWith(dollar,j)) {j+=dollar.length-1;dollar=''}
      } else if (block) {
        if (c==='*'&&next==='/') {block--;j++}
        else if (c==='/'&&next==='*') {block++;j++}
      } else if (quote) {
        if (c===quote) {
          if (next===quote) j++
          else quote=''
        } else if (c==='\\') j++
      } else if (c==='-'&&next==='-') break
      else if (c==='/'&&next==='*') {block++;j++;text+=' '}
      else if ("'\"[".includes(c)||c.charCodeAt(0)===96) {quote=c==='['?']':c;text+=' ? '}
      else if (c==='$'&&(dollar=line.slice(j,j+66).match(/^\$(?:[a-z_]\w{0,62})?\$/i)?.[0]||'')) {
        j+=dollar.length-1;text+=' ? '
      } else text+=c
    }
    visit(text,i+1)
  }
}

export function sqlIndex(paths,files) {
  const declarations=new Map(), references=new Map()
  let count=0
  for (const id of paths) {
    if (!/\.sql$/i.test(id)) continue
    const uses=new Map()
    let hasCTE=false
    sqlLines(files[id],(text,line)=>{
      if (/\bwith\b/i.test(text)) hasCTE=true
      for (const match of text.matchAll(declaration)) {
        const name=match[1].toLowerCase()
        // Retain ambiguity even if there is a later third definition.
        if (++count>12000) break
        declarations.set(name,declarations.has(name)?null:id)
      }
      if (hasCTE||uses.size>=256) return
      for (const match of text.matchAll(use)) {
        const name=match[1].toLowerCase()
        if (!uses.has(name)) uses.set(name,line)
        if (uses.size>=256) break
      }
    })
    if (!hasCTE) references.set(id,uses)
  }
  return (id,link,notices)=>{
    if (count>12000) {notices.add('SQL declaration limit reached; SQL hints omitted.');return}
    const uses=references.get(id)
    if (!uses) return
    if (uses.size>=256) notices.add('Some SQL files reached the reference hint limit.')
    for (const [name,line] of uses) {
      const target=declarations.get(name)
      if (target===null) notices.add('Ambiguous SQL declarations are not linked.')
      if (target&&target!==id) link(target,line,'inferred')
    }
  }
}
