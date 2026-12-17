// Static guest programs, passed as argv (never interpolated repository text).
// All project input arrives as JSON via stdin *after* daemon policy inspection.
// The expected value and the approval handle never enter the guest.
const node = String.raw`
const fs = require('node:fs'), path = require('node:path')
const {pathToFileURL} = require('node:url')
const send = (x) => process.stdout.write(JSON.stringify(x)+'\n')
const log = console.error
console.log = console.info = console.debug = log
async function main() {
  const {files, entry, testId, symbol, args} = JSON.parse(fs.readFileSync(0,'utf8'))
  const root = '/work/project'
  fs.mkdirSync(root)
  process.chdir(root)
  for (const [name, text] of files) {
    fs.mkdirSync(path.dirname(name),{recursive:true})
    fs.writeFileSync(name,text,{flag:'wx',mode:0o400})
  }
  if (testId) {
    // A native runner is useful diagnostic evidence, not a trusted oracle.
    const result = require('node:child_process').spawnSync(process.execPath,
      ['--random-seed=42','--test','--test-reporter=tap','--test-concurrency=1','./'+testId],
      {encoding:'utf8',maxBuffer:24576})
    if (result.error || ![0,1].includes(result.status)) throw Error('Test process did not complete.')
    log(result.stdout, result.stderr)
    const counters = {}
    for (const key of ['tests','pass','fail','skipped','todo','cancelled']) {
      const match = result.stdout.match(new RegExp('^# '+key+' (\\d+)$','gm'))
      if (!match || match.length !== 1) throw Error('Missing test summary.')
      counters[key] = Number(match[0].split(' ').at(-1))
    }
    send({kind:'suite',total:counters.tests,failed:counters.fail,errors:counters.cancelled,
      skipped:counters.skipped+counters.todo,ok:result.status===0})
    return
  }
  const mod = await import(pathToFileURL(path.resolve(entry)).href)
  const fn = Object.hasOwn(mod,symbol) ? mod[symbol]
    : mod.default && Object.hasOwn(mod.default,symbol) ? mod.default[symbol] : null
  if (typeof fn !== 'function') { send({kind:'unavailable'}); return }
  const value = await fn(...args)
  // Reject values JSON would silently coerce (NaN, undefined, functions, etc.).
  JSON.stringify(value,(_,v)=>{
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol' ||
        typeof v === 'number' && !Number.isFinite(v)) throw Error('Expected a JSON return value.')
    return v
  })
  send({kind:'return',value})
}
main().catch(error=>{
  log(String(error?.stack || error).slice(0,4000))
  process.exitCode = ['MODULE_NOT_FOUND','ERR_MODULE_NOT_FOUND'].includes(error?.code) ? 42 : 1
})
`

const python = String.raw`
import sys, json, os, importlib, inspect, asyncio, contextlib, traceback, unittest, random
def invoke():
    request = json.load(sys.stdin)
    root = '/work/project'
    os.mkdir(root)
    os.chdir(root)
    for name, text in request['files']:
        os.makedirs(os.path.dirname(name) or '.', exist_ok=True)
        with open(name,'x',encoding='utf-8',newline='') as f:
            f.write(text)
        os.chmod(name,0o400)
    sys.path.insert(0,root)
    random.seed(42)
    test = request.get('testId')
    filename = test or request['entry']
    module_name = filename[:-3].replace('/','.')
    if module_name.endswith('.__init__'):
        module_name = module_name[:-9]
    module = importlib.import_module(module_name)
    if os.path.realpath(getattr(module,'__file__','') or '') != os.path.realpath(filename):
        return {'kind':'unavailable'}
    if test:
        suite = unittest.defaultTestLoader.loadTestsFromModule(module)
        result = unittest.TextTestRunner(stream=sys.stderr,verbosity=2).run(suite)
        return {'kind':'suite','total':result.testsRun,
            'failed':len(result.failures)+len(result.unexpectedSuccesses),
            'errors':len(result.errors),'skipped':len(result.skipped)+len(result.expectedFailures),
            'ok':result.wasSuccessful()}
    fn = vars(module).get(request['symbol'])
    if not callable(fn):
        return {'kind':'unavailable'}
    value = fn(*request['args'])
    if inspect.isawaitable(value):
        value = asyncio.run(value)
    return {'kind':'return','value':value}
try:
    with contextlib.redirect_stdout(sys.stderr):
        observation = invoke()
    print(json.dumps(observation,allow_nan=False,separators=(',',':')))
except Exception as exc:
    traceback.print_exc(limit=8)
    sys.exit(42 if isinstance(exc,ImportError) else 1)
`

export const programs = Object.freeze({node,python})
export const commands = Object.freeze({
  node:['/usr/local/bin/node','--max-old-space-size=96','--random-seed=42','-e',node],
  python:['/usr/local/bin/python','-IBS','-c',python]
})
