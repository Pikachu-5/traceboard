// Keep the grammar worker bounded; large and unsupported files are still readable.
const grammars = new Map(Object.entries({
  js:'javascript',mjs:'javascript',cjs:'javascript',jsx:'jsx',
  ts:'typescript',mts:'typescript',cts:'typescript',tsx:'tsx',
  py:'python',pyw:'python',c:'c',h:'c',cc:'cpp',cpp:'cpp',cxx:'cpp',hpp:'cpp',
  cs:'csharp',go:'go',rs:'rust',java:'java',kt:'kotlin',kts:'kotlin',
  sql:'sql',json:'json',jsonc:'json5',yaml:'yaml',yml:'yaml',
  sh:'bash',bash:'bash',html:'markup',htm:'markup',svg:'markup',xml:'markup',
  css:'css',md:'markdown',markdown:'markdown',toml:'toml'
}))
export function grammarFor(path) {
  const name=path.toLowerCase().split('/').at(-1)
  if(name==='dockerfile')return 'docker'
  if(['.bashrc','.bash_profile'].includes(name))return 'bash'
  const dot=name.lastIndexOf('.')
  return dot>=0?grammars.get(name.slice(dot+1)):undefined
}
export const sourceColorLimit=96_000

const colors=new Map(Object.entries({
  comment:'comment',prolog:'comment',doctype:'comment',cdata:'comment',
  keyword:'keyword',atrule:'keyword',directive:'keyword',important:'keyword',
  string:'string','template-string':'string',char:'string','attr-value':'string',
  number:'number',boolean:'number',constant:'number',null:'number',
  function:'function','function-variable':'function','class-name':'type',builtin:'type',namespace:'type',
  property:'property','attr-name':'property',parameter:'property',variable:'property',selector:'tag',tag:'tag',
  operator:'operator',punctuation:'punctuation',regex:'regex',
  'template-punctuation':'punctuation','interpolation-punctuation':'punctuation'
}))
// Split the grammar tree into source lines without serializing any HTML.
export function coloredRows(tree) {
  const rows=[[]]
  let count=0
  function add(value,tone) {
    const parts=value.split('\n')
    for(let i=0;i<parts.length;i++){
      if(i)rows.push([])
      const text=parts[i]
      if(!text)continue
      const row=rows.at(-1), before=row.at(-1)
      if(before&&before[0]===tone)before[1]+=text
      else {
        if(++count>24_000)throw Error('Highlighted token limit')
        row.push([tone,text])
      }
    }
  }
  function visit(node,tone) {
    if(node.type==='text'){add(node.value,tone);return}
    if(node.type==='element'){
      const list=node.properties?.className
      if(Array.isArray(list))tone=list.map(c=>colors.get(c)).find(Boolean)??tone
    }
    for(const child of node.children??[])visit(child,tone)
  }
  visit(tree,'')
  return rows
}
