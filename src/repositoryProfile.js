// Presentation hints from an immutable index. These roles never add an edge,
// imply a call ran, or rely on a repository's name or README claims.
const titles = {
  web:'Routes & components', api:'Request lifecycle', spring:'Spring layers',
  ml:'Model pipeline', services:'Service topology', database:'Data & queries',
  compiler:'Compiler stages', game:'Game systems', monorepo:'Workspace packages',
  structural:'Source structure'
}

const stages = {
  web:[
    ['Routes',/(?:^|\/)(?:pages|routes)\b|(?:^|\/)(?:page|layout|route)\.[jt]sx?$|createBrowserRouter\b|<Route\s+(?:path|index|element)\b/i],
    ['State & hooks',/(?:^|\/)(?:hooks?|store|state|context|providers?)\b|(?:^|\/)use[A-Z]\w*\.[jt]sx?$|(?:createContext|configureStore)\s*[(<]/],
    ['Server',/(?:^|\/)(?:server|backend|api)\/|(?:^|\/)server\.[cm]?[jt]s$/],
    ['Components',/\.([jt]sx)$|(?:^|\/)components?\/|(?:from\s+|require\s*\()\s*['"]react['"]/m],
    ['Styles',/\.s?css$/]
  ],
  api:[
    ['Routes',/(?:^|\/)(?:routes?|controllers?|handlers?)\b|\b(?:app|router|server|api)\.(?:post|get|put|patch|delete|route|api_route|websocket)\s*\(\s*['"]/im],
    ['Middleware',/(?:^|\/)(?:auth|middleware|middlewares)\b|\.use\s*\(|@app\.middleware\b/i],
    ['Services',/(?:^|\/)(?:services?|use[-_]?cases?|business)\b|Service\b/],
    ['Persistence',/(?:^|\/)(?:db|database|models?|repositor(?:y|ies)|storage)\b|(?:sqlalchemy|mongoose|prisma|sequelize)\b/i],
    ['Application',/\b(?:FastAPI|express)\s*\(|\.(?:listen|include_router)\s*\(/]
  ],
  spring:[
    ['Controllers',/@(?:Rest)?Controller\b|@(?:Request|Get|Post|Put|Patch|Delete)Mapping\b|Controller\.(?:java|kt)$/],
    ['Services',/@Service\b|Service\.(?:java|kt)$/],
    ['Repositories',/@Repository\b|\b(?:Jpa|Crud|PagingAndSorting)Repository\b|Repository\.(?:java|kt)$/],
    ['Entities',/@(?:Entity|Table|MappedSuperclass)\b/],
    ['Application',/@SpringBootApplication\b|\bSpringApplication\.run\b/]
  ],
  ml:[
    ['Training',/(?:^|\/)(?:train|finetune|trainer|pretrain)\b|\.backward\(|optimizer\.step\(|\bdef train\b/i],
    ['Inference',/(?:^|\/)(?:infer|inference|predict|serve|sample|generate)\b|\.generate\(|\.predict\(/i],
    ['Evaluation',/(?:^|\/)(?:eval|evaluate|evaluation|metrics|validate)\b|\bdef (?:estimate_loss|evaluate|validate)\b/i],
    ['Tokenization',/(?:^|\/)tokeniz(?:e|er|ation)\b|\btiktoken\b|\b\w*Tokenizer\b/],
    ['Input data',/(?:^|\/)(?:data|dataset|data_loader|dataloader|prepare)\b|\b(?:Dataset|DataLoader)\b|def get_batch\b/i],
    ['Attention & blocks',/\b(?:class\s+\w*(?:Attention|Block|Transformer)|MultiheadAttention|scaled_dot_product_attention)\b/],
    ['Model',/(?:^|\/)(?:models?|net|network|transformer)\b|(?:nn\.Module|def forward\b|keras\.Model)/i]
  ],
  compiler:[
    ['Lexing',/(?:^|\/)(?:lexer|scanner|lex|tokenizer)\b|\b(?:class|struct|fn|func|def|function)\s+\w*(?:lexer|lex|tokenize|scanner)\b/i],
    ['Parsing',/(?:^|\/)(?:parser|parse|ast|syntax)\b|\b(?:class|struct|fn|func|def|function)\s+\w*(?:parser|parse|astnode)\b/i],
    ['Lowering & IR',/(?:^|\/)(?:ir|lowering|lower|ssa|semantic|typecheck)\b|\b(?:IRBuilder|lowerToIR|SSAForm)\b/i],
    ['Optimization',/(?:^|\/)(?:optimizer|optimize|passes|regalloc)\b|\b(?:PassManager|RegisterAllocator)\b/i],
    ['Code generation',/(?:^|\/)(?:emitter|codegen|bytecode|emit|backend\/target)\b|\b(?:CodeGen|CodeGenerator|emitBytecode|emitPTX)\b/i]
  ],
  game:[
    ['Game loop',/(?:^|\/)(?:game|engine|loop|game[-_]?loop)\b|\b(?:GameLoop|FixedUpdate|requestAnimationFrame|SDL_PollEvent)\s*\(/i],
    ['Rendering',/(?:^|\/)(?:render(?:er|ing)?|graphics|shaders?|sprites?)\b|\b(?:SDL_Render\w+|glDraw\w+)\b/i],
    ['Physics',/(?:^|\/)(?:physics|collisions?|rigidbody)\b|\b(?:Rigidbody|OnCollisionEnter|Box2D)\b/i],
    ['Input',/(?:^|\/)(?:input|controls?|controllers?)\b|\bInput\.(?:GetAxis|GetKey)\w*\b/i],
    ['Audio',/(?:^|\/)(?:audio|sound)\b|\bAudioSource\b/i],
    ['Gameplay',/\b(?:MonoBehaviour|GameObject|pygame|UActorComponent|AActor)\b/]
  ],
  database:[
    ['Migrations',/(?:^|\/)migrations?\b|\balter\s+table\b/i],
    ['Schema',/\bcreate\s+(?:temporary\s+)?(?:table|schema|index|view)\b|\bforeign\s+key\b/i],
    ['Writes',/\b(?:insert\s+into|update\s+[\w.]+\s+set|delete\s+from)\b/i],
    ['Queries',/\bselect\s+(?:\*|\w+)|(?:^|\/)quer(?:y|ies)\b/i]
  ]
}

const eligible = {
  web:/^[cm]?[jt]sx?$|^s?css$/, api:/^[cm]?[jt]sx?$|^py$/, spring:/^(java|kt)$/,
  database:/^sql$/, ml:/^(py|r|rs|jl)$/, compiler:/^(ts|js|py|rs|go|c|cpp|cc|h|hpp|java|kt|cs|zig|swift)$/,
  game:/^(js|ts|py|rs|c|cpp|cc|h|hpp|cs|lua|gd|java|kt|swift)$/
}

function sourceLine(text,pattern) {
  const offset = text.search(pattern)
  if (offset < 0) return 0
  let line = 1
  for (let i=0;i<offset;i++) if (text.charCodeAt(i)===10) line++
  return line
}

const cache = new WeakMap()

function profile(repo) {
  // A profile is keyed by the actual snapshot object, not a mutable repo name.
  const prior = cache.get(repo)
  if (prior && prior.revision===repo.revision && prior.files===repo.files) return prior
  const signals = new Map(), byStage = new Map(), packages = new Map(), services = new Map()
  const add = (strategy,id,line,label,weight) => {
    if (!signals.has(strategy)) signals.set(strategy,{strategy,title:titles[strategy],score:0,evidence:[]})
    const entry = signals.get(strategy)
    if (entry.evidence.length < 8) entry.evidence.push({id,line,label})
    // Many similar files should not swamp a stronger workspace declaration.
    entry.score = Math.max(weight,entry.score)+(entry.evidence.length<8 ? .05 : 0)
  }
  const files = repo.files || {}
  for (const node of repo.nodes) {
    const {id,role} = node
    if (role==='documentation'||role==='test') continue
    const ext = node.ext || id.split('.').pop().toLowerCase()
    const code = (files[id]||'').slice(0,64000)
    const manifest = role==='manifest' || /(?:^|\/)(?:package\.json|Cargo\.toml|pyproject\.toml|pom\.xml|go\.mod)$/.test(id)
    if (manifest) {
      const pkg = id.slice(0,id.lastIndexOf('/')+1).slice(0,-1) || '.'
      packages.set(pkg,id)
      if (id.endsWith('package.json')) {
        try {
          const parsed = JSON.parse(code)
          if (parsed?.workspaces?.length || parsed?.workspaces?.packages?.length)
            add('monorepo',id,sourceLine(code,/"workspaces"/)||1,'Declared workspaces',12)
          const deps = {...parsed?.dependencies,...parsed?.devDependencies}
          for (const key of ['next','react','express']) if (Object.hasOwn(deps,key))
            add(key==='express'?'api':'web',id,sourceLine(code,new RegExp('"'+key+'"'))||1,key+' dependency',5)
        } catch { /* Invalid or oversized manifests are not proof. */ }
      }
      if (/Cargo\.toml$/.test(id) && /^\s*\[workspace\]/m.test(code))
        add('monorepo',id,sourceLine(code,/\[workspace\]/),'Cargo workspace',12)
      if (/(?:pom\.xml|build\.gradle)$/.test(id)&&/org\.springframework\.boot/.test(code))
        add('spring',id,sourceLine(code,/org\.springframework\.boot/),'Spring Boot dependency',7)
    }
    if (/(?:^|\/)pnpm-workspace\.yaml$/.test(id)&&/^packages:/m.test(code))
      add('monorepo',id,sourceLine(code,/^packages:/m),'Workspace manifest',12)
    const service = id.match(/(?:^|\/)(?:services|microservices)\/([^/]+)\//i)
    if (service) services.set(service[1],id)
    if (/(?:^|\/)(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/.test(id)) {
      const lines = code.split('\n'), header = lines.findIndex(line=>/^services:\s*(?:#.*)?$/.test(line))
      const roots = []
      if (header>=0) for (const line of lines.slice(header+1)) {
        if (/^\S/.test(line)) break
        if (/^ +[\w.-]+:/.test(line)) roots.push(line)
      }
      const indent = roots.length ? Math.min(...roots.map(l=>l.search(/\S/))) : -1
      if (roots.filter(l=>l.search(/\S/)===indent).length>=2)
        add('services',id,sourceLine(code,/^services:/m),'Multiple Compose services',14)
    }
    if (manifest||role==='configuration') continue
    // Ignore leading whole-line comments. Keep the original newline count so
    // evidence jumps still identify the exact source span.
    const uncommented = code.replace(/^[ \t]*(?:\/\/|#(?!include)|--[ \t]|\/\*|\*)[^\n]*/gm,'')
    // A source indexer may itself contain lexing patterns mentioning every
    // supported framework. A regex literal is not an import or declaration.
    const text = /^[cm]?[jt]sx?$/.test(ext) ? uncommented.replace(/(?:^|[(:,=!?])[ \t]*\/(?![/*])(?:\\[^\n]|[^\\/\n])+\/[dgimsuvy]*/gm,'') : uncommented
    const detect = (strategy,re,label,weight=7)=>{
      const line = sourceLine(text,re)
      if (line) add(strategy,id,line,label,weight)
    }
    if (eligible.web.test(ext)) {
      detect('web',/(?:\bfrom\s+|\brequire\s*\(\s*|\bimport\s*)['"](?:react(?:-dom)?|next)(?:\/[^'"]*)?['"]/,'React or Next.js import')
      if (/[jt]sx$/.test(ext)&&/<[A-Za-z]\w*(?:\s|\/?>)/.test(text))
        add('web',id,sourceLine(text,/<[A-Za-z]\w*(?:\s|\/?>)/),'JSX element',4)
    }
    if (eligible.api.test(ext))
      detect('api',/(?:\bfrom\s+|\brequire\s*\(\s*)['"]express['"]|^\s*(?:from|import)\s+fastapi\b|\bFastAPI\s*\(/m,'Express or FastAPI entry',8)
    if (eligible.spring.test(ext))
      detect('spring',/\bimport\s+org\.springframework\b|@(?:SpringBootApplication|RestController)\b/,'Spring annotation or import',9)
    if (eligible.ml.test(ext))
      detect('ml',/^(?:[ \t]*(?:from|import)\s+(?:torch(?:vision)?|tensorflow|keras|sklearn|jax|transformers|flax|pytorch_lightning)\b)|\bnn\.Module\b/m,'ML library or model definition',9)
    if (eligible.game.test(ext))
      detect('game',/(?:using|import|from)\s+(?:UnityEngine|pygame|Godot)\b|:\s*(?:public\s+)?(?:MonoBehaviour|UActorComponent|AActor)\b|\b(?:SDL_PollEvent|GameLoop)\s*\(/,'Engine or loop API',9)
    if (eligible.compiler.test(ext))
      detect('compiler',/\b(?:llvm::\w+|IRBuilder\s*<|(?:emitBytecode|emitPTX|yylex|yyparse)\s*\()/,'Compiler API',8)
    if (eligible.database.test(ext)) add('database',id,1,'SQL file',3)
    for (const [type,rules] of Object.entries(stages)) {
      if (!eligible[type].test(ext)) continue
      for (const [label,test] of rules) {
        const pathHit = test.test(id)
        const line = pathHit ? 1 : sourceLine(text,test)
        if (!line) continue
        if (!byStage.has(type)) byStage.set(type,new Map())
        const matches = byStage.get(type)
        if (!matches.has(id)) matches.set(id,[])
        matches.get(id).push({id,line,label})
      }
    }
  }
  if (services.size>=2) for (const [name,id] of services)
    add('services',id,1,'Service directory: '+name,13)
  const nested = [...packages.entries()].filter(([pkg])=>pkg!=='.')
  if (nested.length>=2) for (const [pkg,id] of nested)
    add('monorepo',id,1,'Package: '+pkg,11)
  for (const [type,required] of [
    ['compiler',['Lexing','Parsing','Lowering & IR','Optimization','Code generation']],
    ['game',['Game loop','Rendering','Physics','Gameplay']]
  ]) {
    const entries = [...byStage.get(type)?.values()||[]].flat().filter(item=>required.includes(item.label))
    const names = new Set(entries.map(s=>s.label))
    const strong = type==='compiler'
      ? (names.has('Lexing')||names.has('Lowering & IR')||names.has('Code generation'))
      : names.has('Game loop')||names.has('Gameplay')
    if (strong&&names.size>=2) for (const {id,line,label} of entries.slice(0,6)) add(type,id,line,label,6)
  }
  const ranked = [...signals.values()].sort((a,b)=>b.score-a.score||a.strategy.localeCompare(b.strategy))
  const best = ranked[0] || {strategy:'structural',title:titles.structural,evidence:[]}
  const {strategy,evidence} = best
  const title = strategy==='web'&&![...byStage.get('web')?.values()||[]].some(matches=>matches.some(m=>m.label==='Routes'))
    ? 'Component map' : best.title
  const roles = new Map(), groups = new Map()
  const fileStages = byStage.get(strategy)
  for (const n of repo.nodes) {
    let label
    const known = fileStages?.get(n.id)
    if (strategy==='services') label = n.id.match(/(?:^|\/)(?:services|microservices)\/([^/]+)\//i)?.[1]
      || (n.id.includes('/') ? n.id.split('/')[0] : undefined)
    if (strategy==='monorepo'&&n.package&&n.package!=='.') label = n.package
    if (!label&&known?.length) label = known[0].label
    if (strategy==='structural') label = n.id.includes('/') ? n.id.split('/')[0] : 'Repository root'
    label ||= ({test:'Tests',entrypoint:'Entry points',manifest:'Project setup',configuration:'Project setup',documentation:'Guides'})[n.role]||'Other source'
    groups.set(n.id,label)
    // Surface multiple evidence-backed stages in one source (e.g. a
    // single-file ML notebook). Do not create fake per-stage file IDs.
    for (const match of known?.length ? known : [{id:n.id,line:1,label}])
      if (!roles.has(match.label)) roles.set(match.label,match)
  }
  const data = {strategy,title,evidence,stages:[...roles.values()].slice(0,20),
    alternatives:ranked.slice(1,5).map(({strategy,title})=>({strategy,title}))}
  const result = {revision:repo.revision,files,groups,data}
  cache.set(repo,result)
  return result
}

export const repositoryProfile = repo => profile(repo).data
export const repositoryGroups = repo => profile(repo).groups
