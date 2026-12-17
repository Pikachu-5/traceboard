import ts from 'typescript'
import path from 'node:path'
import {createHash} from 'node:crypto'

const extensions = ['.js','.jsx','.ts','.tsx','.mjs','.cjs','.py','.css','.json','.h','.hpp','.rs']
export function analyze(name, files) {
  const paths = Object.keys(files).sort()
  const revision = createHash('sha256').update(JSON.stringify(paths.map(p=>[p,files[p]]))).digest('hex').slice(0,12)
  const edges = [], seen=new Set()
  const nodes = paths.map(id=>{
    const code=files[id], ext=path.extname(id).slice(1), symbols=[]
    function link(spec,line,kind='import') {
      let base=path.posix.join(path.posix.dirname(id),spec)
      const candidates=[base]
      if(ext==='py') candidates.push(spec,'src/'+spec)
      if(/\.js$/.test(base)) candidates.push(base.slice(0,-3))
      const target=candidates.flatMap(p=>[p,...extensions.map(e=>p+e),...extensions.map(e=>p+'/index'+e),p+'/__init__.py']).find(p=>Object.hasOwn(files,p))
      const key=JSON.stringify([id,target])
      if(!target || target===id || seen.has(key)) return
      seen.add(key)
      edges.push({source:id,target,line,kind})
    }
    if(/^(?:[cm]?[jt]sx?)$/.test(ext)){
      const file=ts.createSourceFile(id,code,ts.ScriptTarget.Latest,true)
      function visit(n){
        const line=()=>file.getLineAndCharacterOfPosition(n.getStart(file)).line+1
        if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n)||ts.isCallExpression(n) && ['require','import'].includes(n.expression.getText(file))){
          const spec=n.moduleSpecifier || n.arguments?.[0]
          if(spec && ts.isStringLiteral(spec) && spec.text.startsWith('.')) link(spec.text,line())
        }
        if(n.name && (ts.isClassDeclaration(n)||ts.isFunctionDeclaration(n)||ts.isInterfaceDeclaration(n)||ts.isMethodDeclaration(n)||ts.isVariableDeclaration(n)&&n.initializer&&ts.isArrowFunction(n.initializer)))
          symbols.push({name:n.name.getText(file),line:line()})
        ts.forEachChild(n,visit)
      }
      visit(file)
    }else code.split('\n').forEach((s,i)=>{
      const sym=s.match(/^\s*(?:pub\s+|export\s+|async\s+|public\s+|private\s+|static\s+)*(?:def|fn|func|class|struct|interface)\s+(\w+)/)
      if(sym) symbols.push({name:sym[1],line:i+1})
      const py=ext==='py' && s.match(/^\s*(?:from\s+([\w.]+)\s+import\s+(\w+)|import\s+([\w.]+))/)
      if(py){
        const moduleName=py[1]||py[3]
        const dots=moduleName.match(/^\.+/)?.[0].length||0
        const spec='../'.repeat(Math.max(0,dots-1))+moduleName.slice(dots).replaceAll('.','/')
        if(py[2]) link([spec,py[2]].filter(Boolean).join('/'),i+1,'inferred')
        if(spec) link(spec,i+1,'inferred')
      }
      const ref=s.match(/^\s*(?:#include\s+"|@import\s+['"])([^'"]+)/)
      if(ref) link(ref[1],i+1,'inferred')
      if(ext==='html') for(const m of s.matchAll(/(?:src|href)=["']\/?([^"']+)/g)) link(m[1],i+1,'reference')
    })
    return {id,ext,symbols,lines:code.trimEnd().split('\n').length}
  })
  return {name,revision,nodes,edges,files}
}
