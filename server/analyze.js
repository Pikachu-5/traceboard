import ts from 'typescript'
import {posix as path} from 'node:path'
import {createHash} from 'node:crypto'
import {languageIndex,summarizePackages} from './languages.js'
import {sqlIndex} from './sqlIndex.js'

export const sha256 = input => createHash('sha256').update(input).digest('hex')
const extensions = ['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.py','.css','.scss','.json','.h','.hpp','.rs','.vue','.svelte']
const scriptExtensions = extensions.filter(ext => !['.py','.h','.hpp','.rs'].includes(ext))
const scriptSources = new Map([
  ['.js',['.ts','.tsx','.d.ts','.jsx']],['.jsx',['.tsx','.ts','.d.ts']],
  ['.mjs',['.mts','.d.mts']],['.cjs',['.cts','.d.cts']]
])
const languages = {
  js:'JavaScript',mjs:'JavaScript',cjs:'JavaScript',jsx:'JavaScript',ts:'TypeScript',mts:'TypeScript',cts:'TypeScript',tsx:'TypeScript',
  py:'Python',go:'Go',mod:'Go module',rs:'Rust',java:'Java',kt:'Kotlin',cs:'C#',swift:'Swift',cpp:'C++',cc:'C++',hpp:'C++',c:'C',h:'C/C++',
  rb:'Ruby',php:'PHP',dart:'Dart',scala:'Scala',lua:'Lua',zig:'Zig',ex:'Elixir',r:'R',md:'Markdown',toml:'TOML',
  json:'JSON',yaml:'YAML',yml:'YAML',html:'HTML',css:'CSS',scss:'SCSS',xml:'XML',sh:'Shell',sql:'SQL',vue:'Vue',svelte:'Svelte'
}
const manifest = /^(?:package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml|build\.gradle|setup\.py|requirements\.txt|cmakelists\.txt|.+\.csproj)$/i
const entry = /^(?:main|index|server|app|__main__|program|bootstrap|cli)\.[^.]+$/i
const testPath = /(?:^|\/)(?:__tests__|tests?|specs?)\/|(?:^|\/)test_[^/]+\.py$|[._-](?:spec|test)\.[^/]+$|Test\.(?:java|kt|cs)$/i
function role(id, entries) {
  const leaf = path.basename(id)
  if (testPath.test(id)) return 'test'
  if (manifest.test(leaf)) return 'manifest'
  if (/\.(?:md|txt)$/i.test(leaf) || /^(?:readme|license)$/i.test(leaf)) return 'documentation'
  if (entries.has(id) || entry.test(leaf)) return 'entrypoint'
  if (/^(?:Dockerfile|Makefile|CODEOWNERS)$|\.(?:json|toml|ya?ml|xml|gradle)$/i.test(leaf)) return 'configuration'
  return 'source'
}

// Nothing is loaded from disk: even aliases and package entrypoints resolve only
// against the caller's in-memory snapshot, never through Node's module loader.
function projectIndex(paths, files) {
  const packages = new Set(), aliases = new Map(), entries = new Set(), names = new Map(), directoryMains = new Map()
  for (const id of paths) {
    const dir = path.dirname(id), leaf = path.basename(id)
    if (manifest.test(leaf)) packages.add(dir)
    if (!['package.json','tsconfig.json','jsconfig.json'].includes(leaf)) continue
    try {
      if (leaf === 'package.json') {
        const p = JSON.parse(files[id])
        // For literal CommonJS directory loads, a declared, exact indexed
        // main takes precedence over index.*. Stay within that directory;
        // don't traverse a nested manifest or guess at a missing entry.
        if (typeof p.main==='string' && p.main.length<=512 && !path.isAbsolute(p.main)) {
          const rel=path.normalize(p.main), target=path.join(dir,rel)
          if (rel!=='.' && rel!=='..' && !rel.startsWith('../') && Object.hasOwn(files,target))
            directoryMains.set(dir,target)
        }
        const bins = typeof p.bin === 'string' ? [p.bin] : p.bin && typeof p.bin === 'object' ? Object.values(p.bin).slice(0,16) : []
        const candidates = [p.module,p.main,typeof p.exports === 'string' ? p.exports : p.exports?.['.'],...bins]
        let main
        for (const rel of candidates) {
          if (typeof rel !== 'string' || !rel || path.isAbsolute(rel)) continue
          const target = path.join(dir,rel)
          if (!Object.hasOwn(files,target)) continue
          entries.add(target)
          main ??= target
        }
        main ??= ['index.js','index.ts'].map(f => path.join(dir,f)).find(f => Object.hasOwn(files,f))
        if (main && typeof p.name === 'string') names.set(p.name, names.has(p.name) ? null : main)
      } else {
        const {config,error} = ts.parseConfigFileTextToJson(id,files[id])
        if (error) continue
        const opts = config?.compilerOptions
        if (!opts?.paths || typeof opts.paths !== 'object') continue
        const base = path.join(dir, typeof opts.baseUrl === 'string' ? opts.baseUrl : '.')
        aliases.set(dir, Object.entries(opts.paths).slice(0,32).flatMap(([key,values]) => {
          if (!Array.isArray(values) || !key || key.includes('*') && !key.endsWith('*')) return []
          return values.slice(0,4).filter(v => typeof v === 'string' && v.length <= 512).map(value => ({key,base,value}))
        }))
      }
    } catch { /* Unknown manifests stay visible as files, never as modules. */ }
  }
  function nearest(id, containers) {
    for (let dir = path.dirname(id); ; dir = path.dirname(dir)) {
      if (containers.has(dir)) return dir
      if (dir === '.') break
    }
  }
  function find(base,script=false,commonjs=false) {
    if (base==='..' || base.startsWith('../') || path.isAbsolute(base)) return
    // An exact indexed file is the explicit reference. We do not emulate
    // per-project TypeScript resolution when both source and output exist.
    if (Object.hasOwn(files,base)) return base
    // If only source files exist, keep the emitted
    // extension's module family rather than guessing a same-stem sibling.
    const ext=path.extname(base), sources=scriptSources.get(ext)
    if (sources) {
      const stem=base.slice(0,-ext.length)
      return sources.map(suffix=>stem+suffix).find(id=>Object.hasOwn(files,id))
    }
    const suffixes=script ? scriptExtensions : extensions
    for (const suffix of suffixes) if (Object.hasOwn(files,base+suffix)) return base+suffix
    if (commonjs) {
      const main=directoryMains.get(base.replace(/\/+$/,'')||'.')
      if (main) return main
    }
    const index=path.join(base,'index')
    for (const suffix of suffixes) if (Object.hasOwn(files,index+suffix)) return index+suffix
    if (!script && Object.hasOwn(files,base+'/__init__.py')) return base+'/__init__.py'
  }
  function modulePath(id, spec, commonjs) {
    if (spec.startsWith('.')) return find(path.join(path.dirname(id),spec),true,commonjs)
    if (names.get(spec)) return names.get(spec)
    const dir = nearest(id,aliases)
    for (const {key,base,value} of aliases.get(dir) || []) {
      const star = key.endsWith('*')
      if (star ? !spec.startsWith(key.slice(0,-1)) : key !== spec) continue
      const target = find(path.join(base,value.replace('*',() => star ? spec.slice(key.length-1) : '')),true)
      if (target) return target
    }
  }
  return {find,modulePath,entries,packageOf:id => nearest(id,packages) ?? '.'}
}

// Tarjan components, not all simple cycles (exponential in dense graphs).
function components(paths, edges) {
  const out = new Map(paths.map(id => [id,[]])), stack = [], inStack = new Set()
  for (const e of edges) out.get(e.source).push(e.target)
  const order = new Map(), low = new Map(), groups = []
  function visit(id) {
    order.set(id,order.size); low.set(id,order.get(id))
    stack.push(id); inStack.add(id)
    for (const next of out.get(id)) {
      if (!order.has(next)) {
        visit(next)
        low.set(id,Math.min(low.get(id),low.get(next)))
      } else if (inStack.has(next)) low.set(id,Math.min(low.get(id),order.get(next)))
    }
    if (order.get(id) !== low.get(id)) return
    const group = []
    do {
      const member = stack.pop()
      inStack.delete(member); group.push(member)
    } while (group.at(-1) !== id)
    if (group.length > 1) groups.push(group.sort())
  }
  for (const id of paths) if (!order.has(id)) visit(id)
  return groups
}

export function analyze(name, files) {
  const paths = Object.keys(files).sort()
  const digest = sha256(JSON.stringify(paths.map(id => [id,files[id]])))
  const project = projectIndex(paths,files)
  const adapter = languageIndex(paths,files,project)
  const sql = sqlIndex(paths,files)
  const edges = [], calls = [], unresolved = [], notices = new Set()
  const incoming = new Map(), outgoing = new Map()
  const nodes = paths.map(id => {
    const code = files[id], ext = path.extname(id).slice(1).toLowerCase(), symbols = [], seen = new Set()
    const lines = code.split('\n')
    let analysis = 'inventory'
    function link(target, line, kind='import') {
      if (!target || target === id || seen.has(target)) return
      if (edges.length >= 12000) { notices.add('Dependency edge limit reached.'); return }
      seen.add(target); edges.push({source:id,target,line,kind})
      incoming.set(target,(incoming.get(target)||0)+1)
      outgoing.set(id,(outgoing.get(id)||0)+1)
    }
    function missing(line,spec) {
      if (unresolved.length < 500) unresolved.push({id,line,spec:spec.slice(0,160)})
      else notices.add('Unresolved reference limit reached.')
    }
    function symbol(name,line) {
      if (symbols.length < 250) symbols.push({name:name.slice(0,120),line})
      else notices.add('Some files reached the per-file symbol limit.')
    }
    if (/^[cm]?[jt]sx?$/.test(ext)) {
      try {
        const file = ts.createSourceFile(id,code,ts.ScriptTarget.Latest,true)
        // The source viewer, patcher and evidence packs split on LF. TypeScript
        // also counts bare CR and Unicode separators. Remap just the line numbers,
        // never the original source bytes used for hashes and patch approval.
        const starts=file.getLineStarts()
        let visible=0
        const viewerLines=starts.length===lines.length ? null :
          starts.map(start => !start || code[start-1]==='\n' ? ++visible : visible)
        const bindings = new Map(), sites = []
        analysis = file.parseDiagnostics?.length ? 'partial' : 'parsed'
        if (analysis === 'partial') notices.add('Syntax errors may limit some TypeScript or JavaScript links.')
        function visit(n) {
          const line = () => {
            const i=file.getLineAndCharacterOfPosition(n.getStart(file)).line
            return viewerLines ? viewerLines[i] : i+1
          }
          const call = ts.isCallExpression(n)
          const commonjs = call && ts.isIdentifier(n.expression) && n.expression.text === 'require'
          const load = commonjs || call && n.expression.kind === ts.SyntaxKind.ImportKeyword
          if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || load) {
            const spec = n.moduleSpecifier || n.arguments?.[0]
            if (spec && ts.isStringLiteralLike(spec) && spec.text.length <= 512) {
              const target = project.modulePath(id,spec.text,commonjs)
              if (target) {
                link(target,line())
                const clause = n.importClause
                if (clause?.name) bindings.set(clause.name.text,{target,symbol:'default'})
                const named = clause?.namedBindings
                if (named && ts.isNamespaceImport(named)) bindings.set(named.name.text,{target,symbol:'*'})
                for (const e of named?.elements || []) bindings.set(e.name.text,{target,symbol:e.propertyName?.text || e.name.text})
              } else if (spec.text.startsWith('.')) missing(line(),spec.text)
            } else if (load) missing(line(),'Dynamic module expression')
          } else if (call && sites.length < 500) {
            const expr = n.expression
            if (ts.isIdentifier(expr)) sites.push({key:expr.text,line:line()})
            else if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression))
              sites.push({key:expr.expression.text,member:expr.name.text,line:line()})
          }
          if (n.name && (ts.isClassDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isInterfaceDeclaration(n) ||
              ts.isMethodDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isVariableDeclaration(n) && n.initializer &&
              (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)))) symbol(n.name.getText(file),line())
          ts.forEachChild(n,visit)
        }
        visit(file)
        for (const site of sites) {
          const binding = bindings.get(site.key)
          if (!binding || binding.target === id || (binding.symbol === '*') !== Boolean(site.member)) continue
          if (calls.length >= 6000) { notices.add('Call-site hint limit reached.'); break }
          // A referenced binding can be shadowed: this is a search hint, not runtime evidence.
          calls.push({source:id,target:binding.target,line:site.line,symbol:site.member || binding.symbol,kind:'inferred'})
        }
      } catch {
        analysis = 'partial'
        notices.add('Some files could not be parsed fully; their text is still searchable.')
      }
    } else if (ext==='sql') {
      analysis = 'inferred'
      sql(id,link,notices)
    } else if (/^(?:py|c|cc|cpp|h|hpp|rs|go|kt|java|cs|swift|php|rb|dart|html|css|scss|scala|lua|zig|ex|r|md)$/.test(ext)) {
      analysis = 'inferred'
      const inspect = adapter(id,ext,link,missing,notices)
      lines.forEach((s,i) => {
        const line = i+1
        inspect(s,line)
        if (ext === 'md') {
          const heading = s.match(/^#{1,6}\s+(.+)/)?.[1]
          if (heading) symbol(heading,line)
          return
        }
        const sym = s.match(/^\s*(?:pub\s+|export\s+|async\s+|public\s+|private\s+|static\s+)*(?:def|fn|func|function|class|struct|interface|enum|trait)\s+(?:\([^)]*\)\s*)?(\w+)/)
        if (sym) symbol(sym[1],line)
        else if (/^(?:cpp|cc|h|hpp|c|cs|kt|java)$/.test(ext)) {
          // Declaration-shaped lines only. These are navigation hints, not compiler bindings.
          const signature = s.trim()
          const at = signature.indexOf('(')
          if (at > 0 && signature.includes(')') && /(?:\{|=>|\))$/.test(signature)) {
            const tokens = signature.slice(0,at).trim().split(/\s+/)
            const name = tokens.at(-1)
            if (tokens.length > 1 && !tokens.includes('=') && !['if','while','switch','for','catch','return','throw','await'].includes(tokens[0]) &&
              /^[\w:~]+$/.test(name)) symbol(name,line)
          }
        }
        const py = ext === 'py' && s.match(/^\s*(?:from\s+([\w.]+)\s+import\s+(\w+)|import\s+([\w.]+))/)
        if (py) {
          const moduleName = py[1] || py[3], dots = moduleName.match(/^\.+/)?.[0].length || 0
          const spec = '../'.repeat(Math.max(0,dots-1))+moduleName.slice(dots).replaceAll('.','/')
          const root = project.packageOf(id)
          const bases = dots ? [path.join(path.dirname(id),spec || '.')] : [path.join(root,spec),path.join(root,'src',spec),path.join(path.dirname(id),spec),spec]
          const findModule = base => [base+'.py',path.join(base,'__init__.py')].find(p => Object.hasOwn(files,p))
          let found = false
          for (const base of bases) {
            const target = py[2] && findModule(path.join(base,py[2])) || findModule(base)
            if (target) { link(target,line,'inferred'); found = true; break }
          }
          if (!found && dots) missing(line,moduleName)
        }
        const ref = s.match(/^\s*(?:#include\s+"|@import\s+['"])([^'"]+)/)
        if (ref) {
          const target = project.find(path.join(path.dirname(id),ref[1])) || project.find(ref[1])
          if (target) link(target,line,'inferred')
          else missing(line,ref[1])
        }
        if (ext === 'html') for (const m of s.matchAll(/(?:src|href)=["']([^"']+)/g)) {
          const rel = m[1].split(/[?#]/)[0]
          if (rel && !/^(?:https?:|\/\/|data:)/i.test(rel))
            link(project.find(rel.startsWith('/') ? rel.slice(1) : path.join(path.dirname(id),rel)),line,'reference')
        }
      })
    }
    return {id,ext,symbols,lines:lines.length,hash:sha256(code),role:role(id,project.entries),
      language:languages[ext] || 'Text',package:project.packageOf(id),analysis}
  })
  const ranked = nodes.map(n => {
    const entrypoint = project.entries.has(n.id), readme = /^readme(?:\.md|\.txt)?$/i.test(path.basename(n.id))
    const out = outgoing.get(n.id)||0, uses = incoming.get(n.id)||0
    const reason = entrypoint ? 'Declared package entry' : n.role === 'entrypoint' ? 'Conventional entrypoint' :
      readme ? 'Project overview' : out ? 'Links to '+out+' local files' : uses ? 'Referenced by '+uses+' local files' :
        n.role === 'manifest' ? 'Package manifest' : n.role === 'test' ? 'Test candidate' : 'Source inventory'
    const score = (entrypoint ? 90 : n.role === 'entrypoint' ? 75 : readme ? 65 : n.role === 'manifest' ? 30 : n.role === 'test' ? -5 : 0)
      + Math.min(20,out*3+uses) - n.id.split('/').length
    return {id:n.id,package:n.package,line:n.symbols[0]?.line || 1,reason,score}
  }).sort((a,b) => b.score-a.score)
  // Prefer a useful first stop in each nested package over multiple siblings.
  const covered = new Set(), first = [], rest = []
  for (const item of ranked) {
    if (covered.has(item.package) || item.score < 20) rest.push(item)
    else { covered.add(item.package); first.push(item) }
  }
  const suggestions = [...first,...rest].slice(0,8).map(({id,line,reason}) => ({id,line,reason}))
  const packages = summarizePackages(nodes)
  return {name,revision:digest.slice(0,12),digest,nodes,edges,files,packages,calls,cycles:components(paths,edges),unresolved,suggestions,notices:[...notices]}
}
