![Traceboard: a hand-drawn trail connects import.js to analyze.js, with the source line marked on a winter field map.](docs/traceboard-cover.svg)

# Traceboard

**A shared whiteboard for your first day in an unfamiliar codebase.** Point at a file, ask how it works, and let the AI draw an explanation beside the code. Follow a citation to check it. When someone takes over, give them a handoff that points to the same lines.

[Open the hosted workspace](https://d4i3q6neejv3w.cloudfront.net/demo) · [Run locally without AWS](#run-locally-without-aws) · [How AWS fits](#how-aws-fits)

## Where does this repo turn files into a map?

It’s winter break, the maintainer is away, and you’ve picked up your first issue. The repo you’ll explore in the hosted demo is **Traceboard itself**. Here’s a question you can answer before reading the whole server:

1. Choose **Show me where to start**. In Chat, ask: **“Where does Traceboard turn files into a map?”**
2. Open [`server/import.js`](server/import.js#L67-L72) from the map or file picker. The line `const repo = analyze(name,files)` is the handoff from collected files to the graph builder. Circle that node and ask: **“Show me what calls this when the workspace opens.”** You can check the answer against [the local file walk](server/import.js#L77-L91) and [the hosted startup path](server/index.js#L247-L253).
3. Follow a citation to read the source. The AI can trace an edge, draw a concept, or handwrite a note on the board. Redirect it mid-walkthrough; undoing its last canvas turn leaves your own ink in place.
4. Open **Handoff** and review the excerpts. Bedrock writes a private draft for the next engineer. Open a citation before downloading it; nothing gets posted or committed for you.

![Traceboard’s winter workspace: server/index.js is selected, with importing files on the left, its dependencies on the right and the chat composer below.](docs/traceboard.png)

*The map is a reading aid, not a runtime trace. Its edges come from indexed source; a concept sketched by the AI is an explanation, not a new file or deployed service.*

**Judges:** use the private invitation supplied separately, or choose **If you’re a judge, click here** on the [workspace sign-in page](https://d4i3q6neejv3w.cloudfront.net/demo). A judge pass opens the real board without an account. It includes cited answers, sketches and handoffs on the bundled source, not other people’s repos or saves. When the AI allowance runs out, you can still explore the code. The hosted event workspace is scheduled to close **December 30, 2026, at 13:50 UTC**; the local version below remains available.

## Which view should I use?

| View | Question it helps answer |
| --- | --- |
| **Architecture** | Where should I start? See files grouped by their likely role or location. |
| **Flow** | Where does this request go next? Follow a path of source references from the selected file. |
| **Dependencies** | What does this file rely on, and what references it? Inspect imports, references, and callers. Dashed links are inferred. |
| **Sequence** | In what order should I read these files? Step through a chain of source references one link at a time. |
| **Impact** | What might be affected if I change this file? See potential dependents within two hops. |
| **Compare** | How would this proposal change the current design? Put the proposal next to the existing source without applying it. |

Flow and Sequence show relationships inferred from the index, not a recorded execution order. Impact can miss dynamic references.

## Run locally without AWS

From the repository root, with **Node.js 22.14+** and npm:

```sh
npm ci
npm run build
npm start
```

Open **[127.0.0.1:4140](http://127.0.0.1:4140)**. In a fresh shell with no Traceboard feature flags set, the server listens on loopback and opens its own source. The file map, source lookup, drawings and indexed investigation work without AWS credentials. A local index answer is labeled as such: it isn’t a model response, and it won’t generate a substitute AI handoff. On Windows, use `npm.cmd` if PowerShell blocks the npm script.

To try another codebase, open a folder, ZIP or supported public repository in the regular workspace. Importing code **doesn’t execute it**. Remove secrets before import: uploading a ZIP sends the archive to the server before unsupported files are filtered. See [supported imports and limits](docs/CONNECTORS.md).

## How AWS fits

| Part of the walkthrough | What runs on AWS |
| --- | --- |
| **Ask, draw, explain** | **Amazon Bedrock** runs Ergo for text and canvas actions, and Nova 2 Lite for reviewed sketches. The **Strands Agents SDK** coordinates a bounded investigation: one model turn, then local checks against the selected revision. [Model calls](server/bedrock.js) · [Strands graph](docs/STRANDS.md) |
| **Speak or listen** | **Bedrock Nova 2.5 Sonic** streams a signed-in user’s microphone conversation and handles interruptions. **Amazon Polly** reads a selected explanation aloud. Neither feature is available on a judge pass. [Voice and narration](docs/VOICE.md) |
| **Open a workspace** | **CloudFront** routes HTTPS through a private **Application Load Balancer** to **ECS on Fargate**, running an image from **ECR**. **Cognito** handles invited accounts. **DynamoDB** holds the separate judge sessions and request limits. [Hosting stack](infra/stack.mjs) · [Judge access](docs/JUDGE-ACCESS.md) |
| **Save a revision** | **S3** stores the private snapshot. **Step Functions** puts its metadata on **SQS**; a worker indexes it in **DynamoDB**. Asking a question does not publish a snapshot. [Save and worker](server/cloud.js) |
| **Operate the event site** | **CloudWatch** receives service logs and **AWS Budgets** sends cost alerts. At expiry, **EventBridge Scheduler** triggers **CloudFormation** stack deletion. Budget alerts are not a spending cap. [Deployment guide](infra/README.md) |

## Evidence and boundaries

- **Grounding:** citations and canvas actions must resolve against the indexed revision. Changes are reviewable suggestions, not edits to the original repo. [First-hour workflow and memory](docs/FIRST-HOUR.md)
- **Private by default:** hosted memory is opt-in. A sketch or draft doesn’t silently send more source. Confirm the reviewed context before a paid turn. [Sharing, retention and permissions](docs/GOVERNANCE.md)
- **Verification:** `npm test` checks the application and synthesizes the infrastructure locally. Browser tests exercise [native model turns](tests/browser/native-model-turns.mjs), [cited handoffs](tests/browser/intern-handoff.mjs) and [judge entry and limits](tests/browser/judge-entry.mjs). They use simulated model transport, not an AWS quality or billing benchmark. For a live deployment use the [AWS verification checklist](docs/LIVE-AWS-CHECKLIST.md).
