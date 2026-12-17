'use strict'

// Trusted supervisor only. The fixed interpreter is the only program started.
// Never log the event, copy source to disk, inherit credentials, load plugins,
// or feed user text into a command line or module loader.
const {spawn}=require('node:child_process')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {createHash}=require('node:crypto')
const {parse,record,validFixture}=require('./program.cjs')

const script=join(__dirname,'program.cjs')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const harnessHash=hash([__filename,script].map(file=>hash(readFileSync(file))).join(':'))
const outputBytes=16384
const heapMiB=32
const protocol='traceboard-integer-v1'
const digest=/^[a-f0-9]{64}$/
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
function valid(job,version) {
  if (!record(job,['protocol','version','challenge','manifestHash','side','sourceHash','harnessHash','input']) ||
      job.protocol!==protocol || job.version!==version || !uuid.test(job.challenge) ||
      !digest.test(job.manifestHash) || !['base','candidate'].includes(job.side) || job.harnessHash!==harnessHash) return false
  const d=job.input
  if (!record(d,['source','language','symbol','args','fixture','seconds']) ||
      typeof d.source!=='string' || d.source.length>4096 || job.sourceHash!==hash(d.source) ||
      !validFixture(d.fixture,d.seconds)) return false
  try { parse(d);return true } catch { return false }
}

async function runWorker(job,version,signal) {
  if (!valid(job,version)) throw Error('Invalid fixture request')
  signal?.throwIfAborted()
  const input=JSON.stringify(job.input)
  if (Buffer.byteLength(input)>12288) throw Error('Invalid fixture size')
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[
      '--permission','--allow-fs-read='+script,'--disallow-code-generation-from-strings',
      '--max-old-space-size='+heapMiB,script
    ],{cwd:__dirname,env:{},stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true})
    let stop,bytes=0,text=''
    function halt(reason) {
      if (stop) return
      stop=reason
      child.kill('SIGKILL')
    }
    const cancel=()=>halt('cancelled')
    const timer=setTimeout(()=>halt('timed-out'),job.input.seconds*1000)
    signal?.addEventListener('abort',cancel,{once:true})
    child.on('error',()=>{stop='error'})
    child.stdin.on('error',()=>halt('error'))
    child.stdout.on('data',chunk=>{
      bytes+=chunk.length
      if(bytes>outputBytes) halt('output-limit')
      else text+=chunk.toString('utf8')
    })
    // Reap on every path. Never let a timed-out child survive a warm invocation.
    child.once('close',code=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      try {
        const observation=stop || code!==0 ? {kind:stop||'error'} : JSON.parse(text)
        resolve({protocol,version,harnessHash,challenge:job.challenge,requestHash:hash(JSON.stringify(job)),observation})
      } catch { reject(Error('Invalid fixture output')) }
    })
    child.stdin.end(input)
  })
}

async function handler(job,context) {
  const version=context?.functionVersion
  if (typeof version!=='string' || !/^[1-9]\d{0,9}$/.test(version) ||
      !valid(job,version) || context.getRemainingTimeInMillis()<job.input.seconds*1000+1000)
    throw Error('Worker refused request')
  return runWorker(job,version)
}

module.exports={handler,runWorker,hash,harnessHash,outputBytes,heapMiB,protocol}
