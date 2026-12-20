// Same cursor token boundaries as React Bits Prompt Bar. A mention resolves
// against this revision only. Quoted paths work for files containing spaces.
export function tokenAt(text,caret){
  const m=text.slice(0,caret).match(/(^|\s)([@/])([^\s@]*)$/)
  if(!m||m[2]==='/'&&m[3].includes('/'))return null
  return {kind:m[2]==='@'?'at':'slash',query:m[3].toLowerCase(),start:m.index+m[1].length,end:caret}
}

export function fileToken(id){
  return '@'+(/[\s"'@]/.test(id)?JSON.stringify(id):id)
}

export function mentionedFiles(text,files){
  const found=new Set()
  for(const m of text.matchAll(/(?:^|\s)@("(?:[^"\\]|\\.)*"|[^\s"]+)/g)){
    let id=m[1]
    if(id.startsWith('"')){
      try{id=JSON.parse(id)}catch{continue}
    }else if(!Object.hasOwn(files,id))id=id.replace(/[,.?!;:]+$/,'')
    if(Object.hasOwn(files,id))found.add(id)
  }
  return [...found]
}
