import {readFile} from 'node:fs/promises'

const files=new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ['/index.html', ['index.html','text/html; charset=utf-8']],
  ['/portal.css', ['portal.css','text/css; charset=utf-8']],
  ['/portal.js', ['portal.js','application/javascript; charset=utf-8']],
  ['/mark.svg', ['mark.svg','image/svg+xml']]
])
const distribution=/^d[a-z0-9]+\.cloudfront\.net$/

// Terminal host router: the portal distribution cannot fall through to the app.
export async function serveJudgePortal(req,res,env=process.env) {
  if(env.TRACEBOARD_HOSTED!=='1')return false
  const host=req.headers.host, app=env.TRACEBOARD_PUBLIC_HOST
  if(typeof host!=='string'||!distribution.test(host)||host===app||env.TRACEBOARD_JUDGE_PORTAL_ORIGIN!=='https://'+host)return false
  const csp=["default-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'none'","object-src 'none'",
    "script-src 'self'","style-src 'self'","img-src 'self'","font-src 'self'",distribution.test(app||'')?'connect-src https://'+app:"connect-src 'none'"].join('; ')
  for(const [key,val] of Object.entries({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()','Strict-Transport-Security':'max-age=31536000',
    'Content-Security-Policy':csp}))res.setHeader(key,val)
  const expiry=Date.parse(env.EXPIRES)
  if(!Number.isFinite(expiry)||Date.now()>=expiry){res.writeHead(410).end();return true}
  if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');res.writeHead(405).end();return true}
  const asset=files.get(req.url)
  if(!asset){res.writeHead(404).end();return true}
  try{
    const body=await readFile(new URL('../judge-portal/site/'+asset[0],import.meta.url))
    res.writeHead(200,{'Content-Type':asset[1],'Content-Length':body.length}).end(req.method==='HEAD'?undefined:body)
  }catch{res.writeHead(503).end()}
  return true
}
