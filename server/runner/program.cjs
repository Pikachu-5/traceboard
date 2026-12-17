'use strict'

// The entire untrusted language: a single integer expression or conditional.
// Parse ALL bytes; there is no native language engine, call instruction,
// property access, user string, dynamic name lookup, dependency, I/O or loop.
// The application may parse during review. Only this disposable child evaluates.
const integer = Number.isSafeInteger
const maxSamples = 128
const inRange = (n,lo,hi) => integer(n) && lo<=n && n<=hi
const record = (x,keys) => x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k))
const identifier = x => typeof x==='string' && /^[A-Za-z_]\w{0,79}$/.test(x) &&
  !x.startsWith('__') && !reserved.has(x)
const reserved = new Set(('if then else def return export default function class static this yield await async for in of with '+
  'True False None true false null undefined import from not or and is try catch except finally throw pass lambda raise '+
  'delete new const var let as break continue debugger do extends instanceof super switch case typeof void while '+
  'global nonlocal del assert elif struct enum implements interface package private protected public arguments eval').split(' '))

function validFixture(f,seconds) {
  if (![3,8,15].includes(seconds)) return false
  if (f?.kind==='single') return record(f,['kind'])
  const fields=['kind','samples','targetRps']
  if (f?.kind==='timing') {
    if (!inRange(f.delayMs,1,50)) return false
    fields.push('delayMs')
  } else if (f?.kind==='fault') {
    if (!inRange(f.every,2,f.samples)) return false
    fields.push('every')
  } else if (f?.kind!=='load') return false
  return record(f,fields) && inRange(f.samples,2,maxSamples) && inRange(f.targetRps,1,200) &&
    f.samples*Math.max(1000/f.targetRps,f.delayMs||0)<=Math.min(4000,seconds*1000-500)
}

function parse({language,source,symbol,args}) {
  const reject=()=>{throw Error('unsupported')}
  if (!identifier(symbol) || !Array.isArray(args) || args.length>16 || !args.every(integer) ||
      typeof source!=='string' || source.length>4096 || /[^\x20-\x7e\t\r\n]/.test(source)) reject()
  const py=language==='python'
  const match=py ? /^def[ \t]+(\w+)[ \t]*\(([^()\n]*)\)[ \t]*:[ \t]*(?:\r?\n[ \t]+)?return[ \t]+([^\r\n]+)$/.exec(source.trimEnd()) :
    language==='node' && /^export\s+function\s+(\w+)\s*\(([^()]*)\)\s*\{\s*return[ \t]+([^;\r\n{}]+);?\s*\}$/.exec(source.trim())
  if (!match || match[1]!==symbol) reject()
  const names=match[2].trim()?match[2].split(',').map(x=>x.trim()):[]
  if (names.length!==args.length || !names.every(identifier) || new Set(names).size!==names.length) reject()
  const body=match[3].trim()
  if (!body || /\+\+|--/.test(body)) reject()
  const tokens=body.match(/[A-Za-z_]\w*|[0-9]+|<=|>=|[^\s]/g)
  if (!tokens || tokens.length>128) reject()
  let cursor=0
  const take=x=>tokens[cursor]===x && (++cursor>0)
  const need=x=>{if(!take(x)) reject()}
  function atom() {
    if (take('(')) { const n=sum();need(')');return n }
    if (take('-')) return ['neg',atom()]
    const token=tokens[cursor++]
    if (/^(?:0|[1-9]\d*)$/.test(token) && integer(Number(token))) return ['n',Number(token)]
    const arg=names.indexOf(token)
    if (arg<0) reject()
    return ['arg',arg]
  }
  function product() {
    let n=atom()
    while(take('*')) n=['*',n,atom()]
    return n
  }
  function sum() {
    let n=product()
    while (['+','-'].includes(tokens[cursor])) n=[tokens[cursor++],n,product()]
    return n
  }
  let yes=sum(), no=null, condition=null
  if (cursor<tokens.length) {
    if (py) need('if')
    const left=py?sum():yes, op=tokens[cursor++]
    if (!['<','>','>=','<='].includes(op)) reject()
    condition=[op,left,sum()]
    if (py) need('else')
    else { need('?');yes=sum();need(':') }
    no=sum()
  }
  if (cursor!==tokens.length) reject()
  return {condition,yes,no}
}

function measure(ast,args) {
  function visit([op,a,b]) {
    if (op==='n') return a
    if (op==='arg') return args[a]
    const left=visit(a),right=op==='neg'?0:visit(b)
    switch(op) {
      case '<': return left<right
      case '>': return left>right
      case '<=': return left<=right
      case '>=': return left>=right
    }
    const n=op==='neg'?-left:op==='+'?left+right:op==='-'?left-right:left*right
    if (!integer(n)) throw RangeError()
    return n
  }
  if (!ast.condition) return ['return',visit(ast.yes)]
  return visit(ast.condition)?['then',visit(ast.yes)]:['else',visit(ast.no)]
}

// Serial, rate-limited, fixture-only. A fault skips evaluation on that sample;
// timing waits inside measured latency. No retries, bursts, URLs or service I/O.
async function sample(input) {
  if (!record(input,['source','language','symbol','args','fixture','seconds']) ||
      !validFixture(input.fixture,input.seconds)) throw Error('invalid')
  const ast=parse(input),f=input.fixture
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const start=process.hrtime.bigint(), events=[]
  const us=()=>Number((process.hrtime.bigint()-start)/1000n)
  let value=null
  for(let i=1;i<=(f.samples||1);i++){
    const offset=us()
    let outcome='fault'
    if(f.kind!=='fault' || i%f.every!==0) {
      if (f.kind==='timing') await sleep(f.delayMs)
      try { [outcome,value]=measure(ast,input.args) }
      catch(err){ if (!(err instanceof RangeError)) throw err;outcome='range' }
    }
    events.push([offset,us()-offset,outcome])
    if (f.targetRps) {
      const due=offset+Math.ceil(1e6/f.targetRps)
      while(us()<due) await sleep(Math.ceil((due-us())/1000))
    }
  }
  return {kind:'result',value,events,elapsedUs:Math.max(1,us())}
}

module.exports={parse,validFixture,record,maxSamples}
if(require.main===module) {
  async function main() {
    let data=''
    for await (const buf of process.stdin) {
      data+=buf.toString('utf8')
      if(data.length>12288) throw Error('oversize')
    }
    process.stdout.write(JSON.stringify(await sample(JSON.parse(data))))
  }
  main().catch(()=>{process.exitCode=1})
}
