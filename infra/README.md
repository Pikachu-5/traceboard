# Private demo deployment notes

The demo uses Node HTTP and WebSockets with a CloudFront VPC origin, an internal ALB and one ECS Fargate task. One origin serves the UI, API and voice. AWS documents [WebSocket support for CloudFront VPC origins](https://aws.amazon.com/about-aws/whats-new/2026/05/amazon-cloudfront-websockets-vpc-origins/).

### Isolated Sydney release

For an account without shared CDK infrastructure, the optional `TRACEBOARD_RELEASE_ASSETS=1` mode uses a dedicated private file bucket and the local CLI identity for publishing. Keep the generated files and all release inputs out of Git. Inspect [the execution role and asset bucket](release-assets.mjs) before provisioning. This mode requires a separate CloudFormation stack named `TraceboardRelease` in Sydney. Its named role trusts CloudFormation for the `TraceboardDemo` stack in that account. The app task never assumes this role.

1. Run the offline gate below, then build, smoke-test and push a private ECR image. Record its registry digest. Resolve the origin-facing prefix list and approved owner. Set the deadline once for the full deployment window, including retries.
2. Generate the support template with `node infra/release-assets.mjs > output/release-assets.json` in PowerShell 7. Review the named IAM capability and provision the support stack. Set `TRACEBOARD_RELEASE_ASSETS=1` and `CDK_OUTDIR=cdk.out/release`, then synthesize, preflight and diff this isolated assembly.
3. Publish the assembly with `npx cdk-assets -p cdk.out/release/TraceboardDemo.assets.json publish`. Use the manifest's template object URL for the CloudFormation change set. Pass the dedicated `TraceboardRelease-Execution` role, the inputs below and `EnableBedrock=0`. Inspect the change set before execution. For a model-only update use the previous template and parameters, changing only `EnableBedrock`. Keep rollback enabled.
4. Verify the scheduler target matches the exact stack ID and deadline. The schedule removes the application stack only. After deletion completes, confirm the bucket and registry have no unrelated content, remove this release's assets, image and empty repository, then delete `TraceboardRelease`. Removing the role prematurely can prevent application teardown. Check for residual demo logs.

The rest of this guide describes the default shared-bootstrap path. Use only one release path per stack.

Run npm run synth to generate cdk.out/TraceboardDemo.template.json. This does not create AWS resources. Hosting, ECR, Cognito and storage default to Sydney (ap-southeast-2). Set TRACEBOARD_HOST_REGION to us-east-1 only for an account that permits hosting there. Confirm the [AWS project region](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html) before publishing the image. Approved Bedrock requests use us-east-1 and the US inference profiles regardless of hosting region. Never use a real email in source or commit deployment artifacts.

## Offline release gate

Run from the repository root with Node 22.14+ and the lockfile dependencies
installed. These commands do not need credentials or an AWS connection.

```powershell
$env:TRACEBOARD_HOST_REGION = 'ap-southeast-2'
npm.cmd run synth
if ($LASTEXITCODE) { throw 'Synthesis failed' }
node infra/preflight.mjs
if ($LASTEXITCODE) { throw 'Offline template checks failed' }
node --test tests/infra.test.js
```

The preflight inspects the synthesized CloudFormation template, including its
dependency graph, rather than trusting a source-code checklist. It rejects
unscoped model access, public signup, unsafe defaults, missing expiry and
unexpected ingress. Passing does **not** verify a live AWS account, costs,
image contents, service quotas, Docker, or the deployed network.

## Manual release only

Do not run the following live steps until you have reviewed the cost and
account. They are **not** part of the offline gate. Required: a recent AWS CLI
and CDK CLI, Docker Linux engine, an approved account and region, a dedicated
private `traceboard-demo` ECR repository, and a CDK bootstrap with permissions
to create and delete this stack. An AWS plugin session is not a local CLI login.
The stack itself does not create ECR or the shared bootstrap assets.

1. Confirm permission for the services in this template, including the
   CloudFront VPC origin, budget notifications, Cognito invitation email,
   scheduler and S3 cleanup Lambda. Review the CloudFormation execution role.
   Check that the alert/invitation recipient is correct. Deployment sends an
   invitation and provisions resources that may be billed.
2. Build the Linux/amd64 image from the project root, inspect its contents,
   and verify the service starts as UID 1000 with a read-only root filesystem,
   `TRACEBOARD_HOSTED=0` and `TRACEBOARD_BEDROCK=0`. Test the local
   `/health` endpoint **inside** the container: local mode binds loopback,
   so a published host port cannot reach it. Run the offline browser tests
   separately on the host. Do not put credentials in the image. Push
   the reviewed image to the dedicated private repository, then get its
   registry digest, not a mutable image tag or the local image ID.
   Example local smoke (after starting Docker and approving the base-image
   and package downloads). The smoke container never opens a host port or
   receives credentials. Stop on any failed command.

```powershell
docker build --platform linux/amd64 -t traceboard-demo:review .
if ($LASTEXITCODE) { throw 'Container build failed' }
docker run --rm --network none --read-only --user 1000:1000 -e TRACEBOARD_HOSTED=0 -e TRACEBOARD_BEDROCK=0 -e TRACEBOARD_RUNNER=0 traceboard-demo:review node --input-type=module -e "import {createTraceboardServer} from './server/index.js'; const app=createTraceboardServer(); app.listen(0,'127.0.0.1',async()=>{try{const r=await fetch('http://127.0.0.1:'+app.address().port+'/health'); if(!r.ok||await r.text()!=='ok') throw Error('Health check failed'); console.log('Container health OK')} finally{app.close()}})"
if ($LASTEXITCODE) { throw 'Container smoke failed' }
```

3. Resolve the IPv4 [CloudFront origin-facing prefix list](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)
   in the **hosting** region. Allow sufficient security-group rule quota.
   Do not supply a VPC CIDR, a custom list or an IPv6 list. Run these read-only
   checks against the intended AWS profile, inspect the account and region,
   then enter only the reviewed image URI and approved recipient:

```powershell
$env:TRACEBOARD_ACCOUNT = aws sts get-caller-identity --query Account --output text
if ($LASTEXITCODE) { throw 'Cannot verify identity' }
$env:TRACEBOARD_CF_PREFIX = aws ec2 describe-managed-prefix-lists --region $env:TRACEBOARD_HOST_REGION --filters 'Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing' 'Name=owner-id,Values=AWS' --query 'PrefixLists[].PrefixListId' --output text
if ($LASTEXITCODE) { throw 'Cannot verify CloudFront prefix list' }
$env:TRACEBOARD_IMAGE = Read-Host 'Reviewed ECR URI ending @sha256:<digest>'
$env:TRACEBOARD_OWNER = Read-Host 'Approved private invitation and budget email'
```

4. **New stack only:** verify there is no existing TraceboardDemo stack.
   Record the generated UTC timestamp. The 72 hours count from this step,
   not from a later successful deployment. This helper never calls AWS.

```powershell
$expiry = node infra/preflight.mjs --new
if ($LASTEXITCODE) { throw 'Invalid release inputs' }
$env:TRACEBOARD_DELETE_AT = $expiry
```

   **Existing stack:** skip `--new`. Always retrieve and reuse its original
   DeleteAtUTC value, including when enabling models or updating an image.
   The offline helper cannot detect an existing remote stack; do not reset
   the clock or run a new deployment over an expired stack.

```powershell
$env:TRACEBOARD_DELETE_AT = aws cloudformation describe-stacks --region $env:TRACEBOARD_HOST_REGION --stack-name TraceboardDemo --query "Stacks[0].Parameters[?ParameterKey=='DeleteAtUTC'].ParameterValue | [0]" --output text
if ($LASTEXITCODE) { throw 'Cannot recover original expiry' }
node infra/preflight.mjs --update
if ($LASTEXITCODE) { throw 'Invalid or expired release inputs' }
```

5. Review the currently synthesized assembly, IAM changes and the proposed
   [CDK deployment parameters](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-deploy.html).
   A raw template upload will miss the S3 auto-delete helper asset. Use
   `cdk --app cdk.out diff TraceboardDemo` to review the change before using
   the command below. Start with `EnableBedrock=0`; the app and task role
   stay disabled together. Reuse the original expiry when deliberately
   changing this to `1` for authorized, billable model testing. Do not use
   hotswap, skip review or disable rollback.

```powershell
node infra/preflight.mjs --update
if ($LASTEXITCODE) { throw 'Release inputs failed final review' }
$parameters = @(
  '--parameters', "TraceboardDemo:OwnerEmail=$env:TRACEBOARD_OWNER",
  '--parameters', "TraceboardDemo:Image=$env:TRACEBOARD_IMAGE",
  '--parameters', "TraceboardDemo:CloudFrontPrefixListId=$env:TRACEBOARD_CF_PREFIX",
  '--parameters', "TraceboardDemo:DeleteAtUTC=$env:TRACEBOARD_DELETE_AT",
  '--parameters', 'TraceboardDemo:EnableBedrock=0'
)
cdk --app cdk.out deploy TraceboardDemo --require-approval any-change @parameters
```

6. Verify the `DemoUrl`, `OwnerPoolId` and `ExpiresAt` outputs. The hosted
   server accepts only its exact `TRACEBOARD_PUBLIC_HOST` from CloudFront.
   The private load balancer expects port 80 from the managed CloudFront
   list; the app accepts port 4140 only from the load balancer. The task's
   public address is for outbound HTTPS, not direct app access. Verify private
   access, bad-origin rejection, second-user isolation, storage/restore and
   voice via the [manual acceptance checklist](../docs/LIVE-AWS-CHECKLIST.md).

## Expiry and spending

The USD 15 **account-wide monthly** alert notifies at 50%, 80% and 100% of
actual cost. Alerts can lag, are not a hard cap and can include unrelated
activity. The app separately reserves up to USD 5 in estimated code/vision
spend per process and limits voice to 18 sessions per process, 3 per hour,
one at a time, up to 180 seconds each. Process replacement resets local
counters. These are not a guarantee of total cost. The container disables
imported-code execution. Hosted experiments require a separately qualified
runner, not the application task or its credentials.

The reviewed Bedrock profile condition restricts [US inference](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-prereq.html)
to the two selected profiles. Sonic is a separate direct model. Confirm
availability from the deployed task role rather than inferring it from the
console. No explicit secret is passed to the task.

The [scheduler trust](https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html)
is scoped to this account and schedule group. Its only action requests
deletion of this stack. At expiry the app rejects new traffic except its
health check and closes active hosted voice; cleanup is **not guaranteed**.
Verify the schedule actually exists after deployment, check for
`DELETE_COMPLETE`, and review stack events if deletion fails. Confirm private
bucket cleanup, task and load-balancer removal and log-group cleanup. Verify
and remove only the dedicated demo ECR digest and demo-only residual assets
when no longer in use. Never delete a shared bootstrap bucket, role or image.

## Pricing assumptions

Sydney baseline from the AWS Price List API on December 17, 2026 is USD 4.31 for 72 hours. Each hour includes 0.5 vCPU at USD 0.04856 per vCPU-hour, 1 GiB at USD 0.00532, an internal ALB at USD 0.0252 and one public task IPv4 address at USD 0.005. ALB capacity costs USD 0.008 per LCU-hour. Model usage, cross-region transfer, build assets, storage and logs are additional.

The planning range of USD 7-12 for 72 hours assumes low traffic, one Linux x86 task at 0.5 vCPU and 1 GiB, one internal ALB, one task IPv4 address, 100 short US Ergo calls, 20 Nova 2 Lite sketches and 50,000 input plus 50,000 output speech tokens. Unused credits, taxes and other account charges are excluded. Reprice if usage or duration changes.

Sources include [Fargate](https://aws.amazon.com/fargate/pricing/), [ELB](https://aws.amazon.com/elasticloadbalancing/pricing/), [IPv4](https://aws.amazon.com/vpc/pricing/), [Ergo](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html) and [Bedrock](https://aws.amazon.com/bedrock/pricing/). Sonic speech rates from the AWS Price List API at the time of planning were USD 0.003 per 1,000 input tokens and USD 0.012 per 1,000 output tokens.

When enabled, the stack uses the task role for model access, without long-lived credentials. [Converse](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) and [bidirectional speech](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_InvokeModelWithBidirectionalStream.html) require `bedrock:InvokeModel` on the specific models/profiles. Snapshot bytes are gzip-compressed in private S3. Only metadata is passed through Step Functions and SQS. The worker indexes private snapshots in DynamoDB. This workflow handles explicitly saved, actor-scoped snapshots and optional validated v2 notebooks only. Raw transcripts and patch bodies are not published. Opted-in reviewed summaries and canvas plans may be saved. Temporary walkthrough grants require an invited account and an independently imported matching source. S3 lifecycle expiration (four days) and DynamoDB TTL are cleanup backstops, not real-time expiry guarantees. Reopening a save verifies the stored object digest and re-indexes the source rather than trusting a serialized graph.

## Built-in workspace

The hosted server indexes its own read-only source tree once at startup. Each authenticated request for the built-in example gets a separate copy and a fresh, user-scoped snapshot handle. The prepared index contains no uploads, remote projects, account data or saved work. If preparation fails, the server indexes the example on request. Local mode always rereads the checkout so re-indexing picks up edits.

## Local verification

Use Node 22.14 or newer. With `TRACEBOARD_HOSTED` and `TRACEBOARD_BEDROCK` unset, `npm test` synthesizes the template locally and exercises the HTTP server, pinned ZIP imports, disabled-provider behavior and isolated SDK mocks. It does not deploy infrastructure or require AWS credentials. The server uses a single-process, actor-scoped LRU cache (up to six snapshots per user, 64 MiB total serialized data, 30 minutes idle). A process restart invalidates handles. For multiple service tasks, replace this cache with shared encrypted storage or enable session affinity first.

In local mode, `TRACEBOARD_BEDROCK=1` enables individually reviewed paid requests only; it does not enable hosted storage. The model descriptions are [Ergo 1.0](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html), [Nova 2 Lite](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html) and [Nova 2.5 Sonic](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-5-sonic.html). A configured provider is not proof of live access. A voice session sends its reviewed excerpt and live microphone audio until stopped, disconnected or capped at three minutes. The static investigator never invokes Bedrock. The hosted fixture runner stays off by default and does not execute imported project code. See [experiments](../docs/EXPERIMENTS.md) and [roadmap configuration](../docs/ROADMAP.md).
