import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {commands} from './experiment-harness.js'
import {ApiError,requireValue} from './errors.js'

// Local only. Do not route requests to a Docker context, remote host, helper
// or registry from the user's environment. No SDK credentials reach this CLI.
const windows = process.platform === 'win32'
const docker = windows ? 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe' : '/usr/bin/docker'
const socket = windows ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'
const digest = /^sha256:[0-9a-f]{64}$/
const unavailable = () => new ApiError('The local Linux Docker engine or pinned image is unavailable. Start the engine and check the configured image ID. No host fallback.',503,'RUNNER_UNAVAILABLE',true)
const unsafe = () => new ApiError('Isolation checks failed. No project code was sent to this guest.',503,'ISOLATION_REQUIRED')
const tmpfs = 'rw,noexec,nosuid,nodev,size=16m,mode=1777'
const guestUser = '65534:65534'
const safeEnv = /^(PATH|LANG|HOME|NODE_VERSION|YARN_VERSION|GPG_KEY|PYTHON_VERSION|PYTHON_SHA256|PYTHON_PIP_VERSION|PYTHON_SETUPTOOLS_VERSION|PYTHON_GET_PIP_URL|PYTHON_GET_PIP_SHA256|TZ)=/
const allowedEnvironment = env => Array.isArray(env) && env.every(x=>safeEnv.test(x))

export const limits = Object.freeze({
  memoryMiB:256,cpus:0.5,pids:32,outputBytes:32768,network:'none',workspaceMiB:16
})

function execute(config,args,{signal,input='',max=128*1024,timeout=5000}={}) {
  signal?.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const env = {HOME:config,USERPROFILE:config,DOCKER_CONFIG:config}
    if (windows) env.SystemRoot = process.env.SystemRoot || 'C:\\Windows'
    const child = spawn(docker,['--host',socket,'--config',config,...args],{
      env,stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false,cwd:config
    })
    let size=0,stop
    const stdout=[],stderr=[]
    function interrupt(reason) {
      if (!stop) { stop=reason; child.kill('SIGKILL') }
    }
    function cancel(){interrupt('cancelled')}
    const timer=setTimeout(()=>interrupt('timed-out'),timeout)
    signal?.addEventListener('abort',cancel,{once:true})
    const collect=parts=>chunk=>{
      if (stop) return
      size+=chunk.length
      if (size > max) return interrupt('output-limit')
      parts.push(chunk)
    }
    child.stdout.on('data',collect(stdout))
    child.stderr.on('data',collect(stderr))
    child.stdin.on('error',()=>{}) // The guest may exit before receiving stdin.
    child.once('error',()=>{stop='spawn-error'})
    child.once('close',code=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      if (stop==='spawn-error') return reject(unavailable())
      resolve({code,stop,stdout:Buffer.concat(stdout).toString(),stderr:Buffer.concat(stderr).toString()})
    })
    child.stdin.end(input)
  })
}

async function withDocker(operation) {
  // An empty CLI config avoids credentials, plugins, and automatic proxy injection.
  const config=await mkdtemp(join(tmpdir(),'traceboard-docker-'))
  try { return await operation((...args)=>execute(config,...args)) }
  finally { await rmdir(config).catch(()=>{}) }
}

async function inspect(call,args,signal) {
  const r=await call(args,{signal})
  if (r.stop || r.code!==0) throw unavailable()
  try { return JSON.parse(r.stdout) } catch { throw unavailable() }
}

export function guestArguments(name,language,image,seconds) {
  requireValue(digest.test(image) && Object.hasOwn(commands,language) &&
    Number.isInteger(seconds) && seconds>=2 && seconds<=15,'Invalid experiment environment.')
  return [
    'create','--name',name,'--rm','--pull=never','--interactive','--network=none',
    '--read-only','--user='+guestUser,'--workdir=/','--tmpfs=/work:'+tmpfs,
    '--cap-drop=ALL','--security-opt=no-new-privileges','--ipc=none','--log-driver=none',
    '--pids-limit='+limits.pids,'--cpus='+limits.cpus,'--memory='+limits.memoryMiB+'m',
    '--memory-swap='+limits.memoryMiB+'m','--ulimit=nofile=128:128','--ulimit=core=0:0',
    '--ulimit=cpu='+seconds+':'+seconds,'--no-healthcheck','--stop-timeout=1',
    '--env=TZ=UTC','--env=HOME=/work','--entrypoint=/usr/bin/timeout',
    image,'-k','1s',seconds+'s',...commands[language]
  ]
}

// Refuse to start if the daemon changed security settings or introduced mounts.
export function verifyGuest(guest,image,command) {
  const c=guest?.Config, h=guest?.HostConfig
  if (!c || !h || guest.Image!==image || guest.State?.Status!=='created' ||
      c.User!==guestUser || c.WorkingDir!=='/' || c.Entrypoint?.length!==1 ||
      c.Entrypoint[0]!=='/usr/bin/timeout' || JSON.stringify(c.Cmd)!==JSON.stringify(command) ||
      !allowedEnvironment(c.Env) || c.Tty || Object.keys(c.Volumes||{}).length ||
      h.Privileged!==false || h.ReadonlyRootfs!==true || h.AutoRemove!==true ||
      h.NetworkMode!=='none' || h.IpcMode!=='none' || h.PidMode || h.UTSMode ||
      h.LogConfig?.Type!=='none' || h.PublishAllPorts || Object.keys(h.PortBindings||{}).length ||
      h.Binds?.length || h.Mounts?.length || h.Devices?.length || h.DeviceRequests?.length ||
      h.VolumesFrom?.length || h.CapAdd?.length || h.GroupAdd?.length ||
      h.CapDrop?.length!==1 || h.CapDrop[0]!=='ALL' || h.SecurityOpt?.length!==1 ||
      !/^no-new-privileges(?:[:=]true)?$/.test(h.SecurityOpt[0]) ||
      h.PidsLimit!==limits.pids || h.Memory!==limits.memoryMiB*1024*1024 ||
      h.MemorySwap!==h.Memory || h.NanoCpus!==limits.cpus*1e9 ||
      Object.keys(h.Tmpfs||{}).length!==1 || h.Tmpfs['/work']!==tmpfs ||
      (guest.Mounts||[]).some(m=>m.Type!=='tmpfs' || m.Destination!=='/work')) throw unsafe()
}

export function localDocker({session=withDocker}={}) {
  return {
    async check(image,signal) {
      if (!digest.test(image)) throw unavailable()
      return session(async call=>{
        const info=await inspect(call,['info','--format','{{json .}}'],signal)
        if (info.OSType!=='linux' || !info.MemoryLimit || !info.SwapLimit || !info.PidsLimit ||
            !info.CpuCfsQuota || !info.CpuCfsPeriod ||
            !info.SecurityOptions?.some(x=>/^name=seccomp,profile=(builtin|default)$/.test(x))) throw unsafe()
        const [metadata]=await inspect(call,['image','inspect',image],signal)
        if (metadata?.Id!==image || metadata.Os!=='linux' || Object.keys(metadata.Config?.Volumes||{}).length ||
            !allowedEnvironment(metadata.Config?.Env)) throw unsafe()
      })
    },
    async execute({language,image,seconds,payload},signal) {
      return session(async call=>{
        const name='traceboard-'+randomUUID()
        const args=guestArguments(name,language,image,seconds)
        let id
        try {
          const created=await call(args,{signal})
          if (created.stop || created.code!==0 || !/^[a-f0-9]{64}$/.test(created.stdout.trim())) throw unavailable()
          id=created.stdout.trim()
          const [guest]=await inspect(call,['container','inspect',id],signal)
          verifyGuest(guest,image,args.slice(args.indexOf(image)+1))
          signal?.throwIfAborted()
          // A separate watchdog also bounds execution if the browser disconnects.
          const r=await call(['start','--attach','--interactive',id],{
            signal,input:JSON.stringify(payload),max:limits.outputBytes,timeout:seconds*1000+2500
          })
          if (r.code===124 || r.code===137) r.stop ||= r.code===124?'timed-out':'resource-limit'
          return r
        } finally {
          // --rm handles normal exit. Force removal even when attachment failed,
          // stdout exceeded the cap, cancellation fired or pre-start checks failed.
          const cleanup=await call(['rm','--force','--volumes',id||name],{timeout:5000})
          if (cleanup.stop || cleanup.code!==0 && !/No such container/i.test(cleanup.stderr))
            throw new ApiError('Could not confirm guest cleanup. Check local Docker before retrying.',503,'CLEANUP_UNCONFIRMED')
        }
      })
    }
  }
}
