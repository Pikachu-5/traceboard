import {refractor} from 'refractor/core'
import markup from 'refractor/markup'
import javascript from 'refractor/javascript'
import jsx from 'refractor/jsx'
import typescript from 'refractor/typescript'
import tsx from 'refractor/tsx'
import python from 'refractor/python'
import c from 'refractor/c'
import cpp from 'refractor/cpp'
import csharp from 'refractor/csharp'
import go from 'refractor/go'
import rust from 'refractor/rust'
import java from 'refractor/java'
import kotlin from 'refractor/kotlin'
import sql from 'refractor/sql'
import json from 'refractor/json'
import json5 from 'refractor/json5'
import yaml from 'refractor/yaml'
import bash from 'refractor/bash'
import css from 'refractor/css'
import markdown from 'refractor/markdown'
import toml from 'refractor/toml'
import docker from 'refractor/docker'
import {coloredRows,grammarFor,sourceColorLimit} from './sourceColors.js'

for(const grammar of [markup,javascript,jsx,typescript,tsx,python,c,cpp,csharp,go,rust,java,kotlin,sql,json,json5,yaml,bash,css,markdown,toml,docker])refractor.register(grammar)

self.onmessage=({data:{path,source}})=>{
  try {
    const grammar=grammarFor(path)
    if(!grammar||source.length>sourceColorLimit)return self.postMessage(null)
    const rows=coloredRows(refractor.highlight(source,grammar))
    // If a grammar falls out of sync, prefer uncolored source to a wrong citation.
    if(rows.map(row=>row.map(part=>part[1]).join('')).join('\n')!==source)return self.postMessage(null)
    self.postMessage(rows)
  } catch {self.postMessage(null)}
}
