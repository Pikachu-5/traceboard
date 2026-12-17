// Generate a single synthetic qualification payload offline. No AWS SDK,
// credentials, source imports, deployment, or network calls. The operator
// separately authorizes any live test on the numeric function version.
import {randomUUID} from 'node:crypto'
import worker from '../server/runner/index.cjs'

const {protocol,harnessHash,hash}=worker
const version=process.argv[2]
if (!/^[1-9]\d{0,9}$/.test(version)||process.argv.length!==3) {
  console.error('Usage: node infra/fixture-challenge.mjs <published numeric version>')
  process.exitCode=1
} else {
  const source='export function sum(a,b){return a+b}'
  const request={protocol,version,challenge:randomUUID(),manifestHash:hash('qualification-fixture-v1'),
    side:'base',sourceHash:hash(source),harnessHash,
    input:{source,language:'node',symbol:'sum',args:[2,3],fixture:{kind:'fault',samples:4,targetRps:40,every:2},seconds:8}}
  console.error('Expected requestHash: '+hash(JSON.stringify(request)))
  console.error('Expected: value 5, outcomes return/fault/return/fault; no AWS request has been made.')
  console.log(JSON.stringify(request,null,2))
}
