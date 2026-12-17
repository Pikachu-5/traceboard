# Review and compare a change

Traceboard never updates the original repository. **Plan** shows the source anchor, affected paths, assumptions, candidate tests and rollback. **Patch** edits a copy of one indexed file. A proposed model edit is optional, separately reviewed, and never itself authorizes execution. You can export a forward diff, a verified reverse diff, or both.

## What can run

There are two **independent, default-off** adapters. Neither runs during import, investigation, patch generation, review, replay, sharing or restore. The first is a constrained integer interpreter, available offline or on a separately qualified hosted worker. The second is the existing **local-only native Docker** adapter for trusted projects. No hosted mode may run a repository as JavaScript, Python, a build, a shell script or a test suite. Where neither adapter fits, export the reviewed plan and patch, or use **Handoff → external trace**. Imported evidence is not an approved measurement.

A review token is bound to the actor, snapshot, revision, file hashes, diff, complete fixture, invariant, runtime policy, harness and limits. It expires after five minutes and is consumed before dispatch. Changing anything requires a new approval. One pair runs per app process. The controller, not the input program, owns the expectation and compares observed values. A worker failure, timeout, missing receipt or unpaired run is not a pass. Save evidence before changing modes.

## Restricted integer fixtures

Choose **Patch → Compare in isolation → Execution mode**. Both versions must be a single ASCII file, at most 4 KiB, defining one named `export function` (.js or .mjs syntax) or Python `def`. One return statement, on one line. Supply up to 16 safe integer arguments as a JSON array and one safe integer expectation. For example:

```js
export function cost(n, limit) { return n > limit ? n * 2 : n }
```

```python
def cost(n, limit):
    return n * 2 if n > limit else n
```

The grammar accepts named parameters, decimal integer literals, unary minus, parentheses, addition, subtraction, multiplication and one optional `<`, `<=`, `>` or `>=` conditional. At most 128 expression tokens. Unsupported syntax, comments, other statements, imports, calls, property access and dependencies block approval. An unsafe arithmetic intermediate is an error, not a rounded answer. This is **not** a JavaScript or Python runtime, compiler, integration test or proof of native behavior. It consumes the entire file as data, never evaluates a native source string, and never invokes a repository tool.

### Try without AWS or Docker

Use Node 22.14+ and the normal local install. Set these variables **for the local app process only**; no AWS credentials are needed:

```powershell
$env:TRACEBOARD_HOSTED = '0'
$env:TRACEBOARD_BEDROCK = '0'
$env:TRACEBOARD_RUNNER = '0'
$env:TRACEBOARD_FIXTURE_RUNNER = '1'
npm.cmd run build
npm.cmd start
```

1. Import the example as `cost.mjs` or `cost.py`. Change `>` to `>=` in a proposed copy. Enter function `cost`, arguments `[3,3]` and expectation `6`.
2. Choose **Fixture faults**, 20 attempts, 40/s, skip every fifth attempt. Review the proposed change, explicit limits and input list before approving. Each side has four intentional skips. The original returns 3 via the else branch and the candidate returns 6 via the then branch. The expectation concerns completed return values, **not** fault recovery.
3. Save evidence. Change to **Fixture delay** to inject a bounded wait for each evaluation, **Fixture load** for repeated measurements without injection, or **Integer fixture · one check** to remove the simulation. Every switch clears review and results. No source, server, repository or shared state is modified by the fixture. The process exits after each side.
4. A request above 200 attempts/s must be rejected by the server before dispatch. Set `TRACEBOARD_FIXTURE_RUNNER=0` and restart to turn off this adapter.

**Measurement boundary:** serial, one input, 2–128 attempts, target 1–200 attempts/s, scheduled duration at most four seconds and at least 500 ms inside the selected 3/8/15-second cap. The configured target paces attempts, not completions. Delay: 1–50 ms. Fault: skip each Nth evaluation (2 ≤ N ≤ attempts). Each clock is monotonic. Attempt rate counts all scheduled completions over actual elapsed fixture time including pacing. Return rate counts only successful evaluations over that time. Per-evaluation p95 uses nearest rank, includes deliberate delay and calculation errors, and excludes skipped samples and pacing. Process startup, transport and disposal are included in the separate controller duration, not fixture throughput. The event list records order, offset, duration, fault, range error, or selected branch. No external traffic, target host, real service throughput or capacity claim. Scheduling overhead and cold starts can vary. Arithmetic and skips use no random generator.

**Isolation boundary:** a trusted supervisor launches a new copy of one fixed interpreter per side. Only the one file, function, arguments, time limit and profile go to the child over stdin. No inherited environment, user-controlled command, network operation, imports, dependency downloads, scratch files or persisted output. The child has a 32 MiB old-generation heap limit, 16 KiB output limit and a supervisor timeout. Node permissions are defense-in-depth, **not a sandbox for arbitrary code**. The capability-free grammar is the security boundary. A local process is not a VM. Never add a fallback to native execution. The supervisor waits for child exit, including cancellation and limit kills.

### Hosted qualification and cost controls

No deployment or live test is implicit in these steps. Use only a reviewed, invitation-only stack from [the deployment runbook](../infra/README.md), its original expiration time and an explicitly approved budget. Keep `TRACEBOARD_RUNNER=0` on the application task. Both the worker and its invocation policy are CloudFormation-conditional.

1. **Off (default)**: `FixtureMode=off`. No fixture function, network, execution role or task invocation grant. CDK stages the reviewed two-file worker asset, not project source. The stack outputs `FixtureHarnessDigest` so a reviewer can compare the exact program bytes against the app. Build the app and synthesize from identical bytes, including line endings. A changed harness requires requalification.
2. **Provision for manual qualification only**: after cost and resource approval, use `FixtureMode=qualify` with the normal stack parameters. Keep `FixtureApproverSub` and `QualifiedFixtureDigest` empty. The web task has **no invocation grant**. Review the separate DNS-disabled unpeered VPC, isolated subnet with no gateways, useful egress or ingress, and one versioned 256 MiB Lambda with a 20-second ceiling and reserved concurrency one. Confirm region quotas for VPCs, ENIs and reserved concurrency first. No public URL or event source. The Lambda role only permits service-managed ENI work; in-function AWS API calls are denied, including log writes. The trusted supervisor has a Lambda runtime; the interpreter child receives no role credentials. Do not attach application secrets or layers.
3. **Manual test**: compare `FixtureVersionArn` and the reviewed harness digest. Run `node infra/fixture-challenge.mjs 7` locally, replacing 7 with that published numeric version. This only prints a synthetic JSON event on stdout and the expected request hash on stderr. If authorized for a billed test, manually invoke that exact published version, not an alias or `$LATEST`, with the event. Check the echoed challenge, harness, version, request hash, value 5 and four outcomes (return, fault, return, fault). Verify private networking, IAM denials, limits, cancellation and cleanup in the actual environment before enabling. This synthetic check alone does **not** establish isolation.
4. **Enable for one designated approver only**: once qualified, set `FixtureMode=approved`, `QualifiedFixtureDigest=<exact reviewed FixtureHarnessDigest>` and `FixtureApproverSub=<authorized Cognito user sub UUID>`. An empty approver, wrong digest, unqualified target, stale deployment, disabled setting or wrong actor cannot authorize. Test that a different signed-in actor cannot approve. The task receives only the numeric version invocation grant and a quota counter update permission; posted client data cannot supply a worker address. Every pair still needs human review and consent.
5. **Budget**: before either invocation an atomic DynamoDB reservation consumes one of **96 total pairs per stack table**, not per browser or process, on the non-board key `budget#fixture-v1 / pairs`. No refund on timeout, cancellation, ambiguous provider response or failed dispatch. No worker retries. This bounds application dispatch to 192 invocations, at most 960 GB-seconds of handler time at configured ceilings; it is **not** an invoice or account-wide spend limit. Initialization, storage, transfer, other services and administrator tests can add charges. Account budget alerts alone do not stop spending.
6. **Evidence and shutdown**: synchronous, authenticated regional Lambda responses only. The controller checks the executed version, unique challenge, hash of the full request, harness and typed observation, including event order, pace, counters and result shape. The expected value, actor identity, review token, file paths and unrelated files are never sent to the worker. Exported hashes aid comparison; downloaded JSON is not a signed certificate. Cancel stops waiting and prevents starting another side, but a previously dispatched invocation may finish and be billed. Switch back to `FixtureMode=off` with empty digest and approver, retain the original stack expiry, and verify deletion of worker resources and network interfaces. Keep the feature off if any prerequisite is unverified.

Operator references: [Lambda VPC permissions and source function conditions](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html), [version ARNs](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-lambda-version.html), [synchronous invocation](https://docs.aws.amazon.com/lambda/latest/api/API_Invoke.html), [DynamoDB partition conditions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/specifying-conditions.html), [Node permission limits](https://nodejs.org/docs/latest-v22.x/api/permissions.html).

## Native local Docker only

Use reviewed, trusted projects and images on a trusted machine. Docker containers share the daemon host's Linux kernel and do not provide VM isolation against hostile code. Do not enable this for public uploads or unidentified third-party projects. The local web app is not a multi-user execution service.

- **Function:** one exported JavaScript function or Python module function. Supply its positional arguments as a JSON array, and one expected JSON return value. Async functions are supported. The expected value stays outside both guests. The controller compares the returned JSON to the approved expectation. A match says nothing about other inputs, branches or side effects.
- **Existing test file:** select one indexed Node test or Python `unittest` file. The guest reports suite counters and logs. A suite cannot award itself a verified pass. Missing imports, unsupported dependencies, timeouts, no completed tests and malformed output remain visible. No `npm install`, `pip install`, package scripts, arbitrary shell commands, TypeScript compilation, browser, or external services are provided.
- Small snapshots only: at most 100 eligible files, 1 MiB of source, safe paths, and one changed implementation file. Node copies `.js`, `.cjs`, `.mjs` and `package.json`; Python copies `.py` files. Only the selected test is included among recognized test files. Other data files are omitted. Select a narrower folder for a focused fixture. Review every input and exported artifact for sensitive data: heuristic screening is not a guarantee.

### Enable native Docker locally, deliberately

Use an updated Linux Docker Engine with cgroup CPU, memory, swap and PID controls and the default seccomp profile. Windows uses Docker Desktop's local Linux engine pipe; Linux uses `/var/run/docker.sock`. No remote contexts or client credentials are forwarded. The CLI path is fixed in `server/isolated-docker.js`.

The operator must first obtain and inspect a trusted Debian-based image for each language they need. It must contain `/usr/bin/timeout` and either `/usr/local/bin/node` (Node 22) or `/usr/local/bin/python` (Python 3.12). The app never pulls, builds or installs images. Below, the tags are examples of **already installed and reviewed** images. Verify that the returned image ID is the expected one. Only a full `sha256:…` local image ID is accepted, never a mutable tag. Set only the languages you use.

```powershell
docker image inspect --format '{{.Id}}' node:22-bookworm-slim
docker image inspect --format '{{.Id}}' python:3.12-slim-bookworm
$env:TRACEBOARD_NODE_IMAGE = (docker image inspect --format '{{.Id}}' node:22-bookworm-slim)
$env:TRACEBOARD_PYTHON_IMAGE = (docker image inspect --format '{{.Id}}' python:3.12-slim-bookworm)
$env:TRACEBOARD_RUNNER = '1'
$env:TRACEBOARD_HOSTED = '0'
$env:TRACEBOARD_BEDROCK = '0'
npm.cmd run build
npm.cmd start
```

To disable, stop the app, set `$env:TRACEBOARD_RUNNER = '0'` and restart. Configuration alone does not prove engine availability. Review checks the daemon and pinned image without executing source. Every material change requires a fresh review. The review token is actor- and snapshot-bound, single-use, and expires in five minutes. Only one pair runs at a time per server. Node's Math.random and Python's random module start with seed 42. Wall clocks, system randomness and concurrent scheduling remain uncontrolled.

Each copy uses a newly created, inspected, non-root container with no capabilities, no new privileges, no external network, no host volumes, no credential injection, a read-only root filesystem and a 16 MiB no-exec workspace in memory. Input is transferred through stdin only after the policy check. The limit is 0.5 CPU, 256 MiB with no additional swap, 32 processes, 3/8/15 seconds per copy and 32 KiB combined output. A separate watchdog and forced cleanup backstop the guest timeout and Docker auto-removal. Cancel uses request cancellation; if cleanup cannot be verified, check the local Docker engine for the corresponding `traceboard-` container before retrying. Never share a Docker socket with a guest.

### Two-minute native Docker check

1. Put a single file `arithmetic.mjs` in an empty folder: `export function add(a, b) { return a - b }`. Import just that folder. For Python use `arithmetic.py` containing `def add(a, b): return a - b`.
2. Select the file, choose **Patch**, and replace the minus with a plus in the copy. Confirm the forward and reverse diffs. Choose **Compare in isolation**.
3. Select the function check, enter `add`, arguments `[2, 3]` and expected result `5`. Review the experiment. Changing the time limit must invalidate that review. Review again, inspect the file list, then check the confirmation and choose **Approve and run both**.
4. On a working guest, expect an original value of `-1` (fails) and a proposed value of `5` (matches). Save the evidence or add a note to Handoff. No diff is applied. If the guest is disabled or a policy check fails, stop at the blocker; a plan or mocked result is not a successful run.
5. Repeat with the local runner off to verify that no approval is issued. The test-plan export contains controls, user input, checks and hashes, not source bodies or an authorization token. Keep it with the reviewed patch and original revision for reproduction.

## Offline verification

```powershell
node --test server/tests/experiments.test.js server/tests/fixtures.test.js tests/evidence.test.js tests/trace-fixtures.test.js
npm.cmd run synth
node --test tests/fixture-infra.test.js
npm.cmd run build
node tests/browser/experiments.mjs
node tests/browser/fixture-acceptance.mjs
```

The two browser scripts use a loopback server and a synthetic project. Use Edge on Windows or set `TRACEBOARD_BROWSER=chrome`. To run against an isolated build, set `TRACEBOARD_EXPERIMENT_TEST_ROOT` to a directory containing the built `dist` folder.

- `experiments.mjs` uses a **mock Docker transport** to exercise the native-check UI. It does not certify an image or run a container.
- `fixture-acceptance.mjs` exercises the **real local restricted child**. T08 changes the source hash after explicit approval, checks both patch directions and verifies that an unsupported import produces only a plan and a blocker. The experiment portion of T15 rejects 201 attempts/s, distinguishes achieved rates from the target, checks injected skips and calculation errors, then cancels an active pair and resets to one check. It does not test two-editor reconciliation.
- For T09 and T10, `tests/trace-fixtures.js` runs two fixed **external simulations**. The browser imports the resulting versioned JSON and checks mismatched seeds, changed-write navigation, FIFO under reversed arrivals, missing events and unmapped source. Both requests finish in the search case. A guard keeps the newer result visible. The shuttle's first waiter changes when arrivals reverse; removing promotion fails both cases. Only test functions run; imported source is data. These are not instrumented guest runs or proof of behavior in any real repository.
- The controller tests exercise real offline load, delay and fault profiles plus mocked Lambda and DynamoDB responses. The infrastructure tests inspect the synthesized template and run the synthetic challenge through the local handler. No live AWS access, deployed isolation, quota or billing behavior is verified.

Operator references: [Docker container creation](https://docs.docker.com/reference/cli/docker/container/create/), [isolated networking](https://docs.docker.com/engine/network/drivers/none/), [tmpfs mounts](https://docs.docker.com/engine/storage/tmpfs/), [seccomp profiles](https://docs.docker.com/engine/security/seccomp/).
