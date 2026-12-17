# Traceboard: three-minute demo

**The pitch:** Point at the code you want to change, see what depends on it, and leave a walkthrough another engineer can replay against the exact source.

## Run locally

From the project root on Windows PowerShell with Node 22.14+:

```powershell
$env:TRACEBOARD_HOSTED = '0'
$env:TRACEBOARD_BEDROCK = '0'
$env:AWS_EC2_METADATA_DISABLED = 'true'
$env:PORT = '4140'
npm.cmd ci       # First setup only; skip if dependencies are installed.
npm.cmd test     # Synthesizes the CDK template locally, then runs tests.
npm.cmd run build
npm.cmd start
```

Open http://127.0.0.1:4140. The starting board is Traceboard's own source. The tests cover Traceboard itself, not imported projects. Nothing here deploys a stack or invokes live Bedrock.

### Prepare the demo project before recording

In a second PowerShell terminal, create four small files. The printed path is the folder to select in the app. Do not run it.

```powershell
$demo = Join-Path $env:TEMP ('traceboard-order-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$demo\src","$demo\tests" -Force | Out-Null
'Check totals before placing a test order.' | Set-Content -Encoding utf8 "$demo\README.md"
@'
import {sum} from './math'
export function place(x:number,y:number){
  return sum(x,y)
}
'@ | Set-Content -Encoding utf8 "$demo\src\order.ts"
@'
export function sum(x:number,y:number){
  return x+y
}
'@ | Set-Content -Encoding utf8 "$demo\src\math.ts"
@'
import {place} from '../src/order'
// Exercise both negative and zero amounts.
'@ | Set-Content -Encoding utf8 "$demo\tests\order.test.ts"
$demo
```

## Judge walkthrough

| Time | Show |
| --- | --- |
| 0:00–0:30 | **Open repo → Choose folder → Map selected files.** Select the demo project. Follow the `order.ts → math.ts` edge to the import line. The map connects callers, dependencies and a candidate test, without running the code. |
| 0:30–1:05 | **Source → Investigate.** Traceboard links the import, possible call and declaration, and points to `tests/order.test.ts`. Point out **static** vs **hypothesis**, and that these are not runtime observations. |
| 1:05–1:50 | **Plan a change.** Choose **Insert an intermediate step** before `math.ts`; use “Guard negative amounts.” Add a negative-input scenario and rollback. Point out the proposed link over the unchanged map and the suggested test, labeled **not run**. **Edit copy** and add `if (x < 0 || y < 0) throw Error('Negative amount')` before the return. Show the diff; nothing is applied. |
| 1:50–3:00 | **Plan → Note → Add chapter → Capture board.** Open **Share**, preview and export JSON. A patch is excluded unless you check **Include patch text**. Import the file on the same snapshot and **Play** the tour; pause on the source line. Show the pinned identity, inspect evidence and fork if time allows. Replay makes no model call. |

The folder demo pins the selected contents, not a Git commit. For the GitHub version, open the [verified Spoon-Knife commit](https://github.com/octocat/Spoon-Knife/commit/d0dd1f61b33d64e29d8bc1372a94ef6a2fee76a9) and show the commit before exporting. This is a separate smoke check, not a substitute for the order-change walkthrough.

## What was verified

- **Working locally:** Selected-source import, dependency map and drawing tools, source-linked static investigation, change plan and read-only diff, attributed decision notes, snapshot-bound handoff replay/fork. External trace comparison checks compatible run settings and flags gaps and unmatched events; it does not certify test results.
- **Real GitHub smoke:** The backend imported all three selected files at the Spoon-Knife commit above and traced `index.html:7 → styles.css`. Simulated failure/retry and a different commit with identical file contents were checked separately in the browser.
- **AWS code tested locally:** CDK synthesis, mocked private save/restore, and mocked Bedrock paths for Ergo text/patch, Nova sketch and Nova Sonic voice. **Not deployed.** Live AWS use requires a verified account and permitted service/model/region path, plus approval for billable calls. Mocks do not establish that access or a live result.
- **Separate checks:** The [restricted fixture runner](EXPERIMENTS.md), [reviewed Strands turns](STRANDS.md) and [shared boards](ROADMAP.md) have additional setup and verification requirements. This walkthrough leaves execution and paid calls disabled.
