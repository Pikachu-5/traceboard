<p align="center">
  <img src="docs/traceboard-cover.svg" alt="Traceboard: map the code, sketch a change, leave a handoff" width="960">
</p>

<p align="center">
  <a href="#quick-start"><strong>Run locally</strong></a> ·
  <a href="#try-one-handoff">Try one handoff</a> ·
  <a href="#where-aws-fits">AWS architecture</a> ·
  <a href="docs/DEMO.md">Demo walkthrough</a>
</p>

# Traceboard

**Open an unfamiliar repo, find the code that matters, and leave a change someone else can review.** Traceboard turns source into an interactive whiteboard. Follow a dependency to the line that supports it, sketch a proposed change, then send a replayable handoff tied to the source snapshot.

Imagine picking up your first open-source issue over winter break. The maintainer is offline. Instead of leaving a chat transcript and a loose screenshot, leave a walkthrough that shows exactly what you found, what you would change, and what still needs testing.

![Traceboard’s canvas groups a Python model project into training, inference, tokenization, model and attention components.](docs/traceboard.png)

*Dashed links in this [browser-test example](tests/browser/repoViews.mjs) are inferred imports. Select a link to see its evidence.*

## Try one handoff

| Step | What to do | What you get |
| :--- | :--- | :--- |
| **01 · Find** | Open a repo, search for a file in **Explorer**, and follow a link to source. | A specific file and line, not just a generated summary. |
| **02 · Sketch** | Use **Plan** to insert a step, then **Compare**. Use **Edit copy** to draft a patch. | The proposal beside the original; original files stay untouched. |
| **03 · Hand off** | Save a decision, capture the board, and preview the share or export. Reopen it against the same snapshot and press **Play**. | A replayable review with source, rationale, and next steps. No model call needed for replay. |

On the starter board, ask **“Trace the path from `server/index.js` to `server/investigate.js`”** in **Investigate**. Switch from **Flow** to **Impact** to see what depends on the selected file. For a GitHub import, a handoff can pin the commit; folder and ZIP imports pin their selected contents instead.

## Quick start

**Node.js 22.14+ and npm. No AWS credentials needed for this walkthrough.** Run from the repository root in PowerShell:

```powershell
$env:TRACEBOARD_HOSTED = '0'
$env:TRACEBOARD_BEDROCK = '0'
$env:TRACEBOARD_RUNNER = '0'
$env:TRACEBOARD_FIXTURE_RUNNER = '0'
$env:AWS_EC2_METADATA_DISABLED = 'true'
$env:PORT = '4140'
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open **[localhost:4140](http://127.0.0.1:4140)**. The first board maps Traceboard itself. **? Help** replays the [first-run guide](docs/ONBOARDING.md). The local map, indexed investigation, patch preview and replay work with cloud features off.

## A whiteboard you can verify

- **See the repo from different angles.** Architecture groups related files; Flow and Dependencies show links; Sequence suggests a reading order; Impact surfaces dependents; Compare separates proposed steps from the current map.
- **Keep control of the walkthrough.** The agent can focus nodes, open source, trace links and annotate the board. Pause to explore, or use **Undo AI turn** without losing your own ink and pins.
- **Point at the thing you mean.** Draw a box around a node or circle its center and ask **“What does this do?”** With Bedrock enabled, the selection anchors the question. **Trace in source** takes the indexed path without a model call.
- **Read or listen.** Use **Narrate** for spoken walkthroughs. **Device voice** works locally; when configured, **Lesson voice** offers Amazon Polly voices. The board waits for each spoken cue before moving on. This is separate from the live microphone conversation.

> **Static evidence is not a runtime trace.** The map explains why a relationship was drawn. Proposed changes and tests remain proposals until you run them.

## Where AWS fits

| Job | AWS component | What it does |
| :--- | :--- | :--- |
| Guide an investigation | **Amazon Bedrock · Ergo 1.0 + Strands Agents SDK** | Uses reviewed excerpts; validates source citations and canvas actions. Patch proposals require separate review. |
| Disambiguate a sketch | **Amazon Bedrock · Nova 2 Lite** | Interprets reviewed ink and candidate boxes. You can correct the target before tracing it. |
| Have a live conversation | **Amazon Bedrock · Nova 2.5 Sonic** | Streams microphone audio and returns captions that can guide the canvas. Review source and paid-turn options before connecting. |
| Read lessons aloud | **Amazon Polly** | Synthesizes the current explanation text; it does not receive microphone audio. |
| Host and preserve a handoff | **CloudFront · ECS Fargate · Cognito · DynamoDB · S3** | The hosted design serves the app and WebSocket from one origin, signs users in, and stores private board state and artifacts. |

Hosted infrastructure and offline release checks live in [the deployment guide](infra/README.md). Bedrock is optional: set `TRACEBOARD_BEDROCK=1` only with authorized server-side AWS credentials. Review what leaves the app using **Review for AI**; **Revoke AI access** returns to per-question approval. Live services may incur charges. See [Strands turns](docs/STRANDS.md), [voice setup](docs/VOICE.md) and [permissions and retention](docs/GOVERNANCE.md).

## Verification

| Check | Evidence |
| :--- | :--- |
| **Local workflow** | Acceptance tests exercise import, repository views, patch previews, collaboration and handoff replay. |
| **AWS integration** | Local tests exercise infrastructure synthesis and simulated service responses. Direct model calls were checked separately; that does not verify the full hosted app. Use the [live AWS checklist](docs/LIVE-AWS-CHECKLIST.md) to verify sign-in, models, microphone and private save/share end to end. |
| **Runtime experiments** | Restricted fixture comparisons are opt-in. The separate local Docker adapter needs a working engine and a trusted project. Importing code never starts a build or test. |

```powershell
npm.cmd test
npm.cmd run build
Get-ChildItem tests/browser -Filter '*.mjs' | ForEach-Object {
  node $_.FullName
  if ($LASTEXITCODE) { throw "Failed $($_.Name)" }
}
```

The browser checks use installed Edge by default; set `TRACEBOARD_BROWSER=chrome` to use Chrome. See [acceptance scenarios](docs/ACCEPTANCE.md), [performance measurements](docs/PERFORMANCE.md), [code review](docs/CODE-REVIEW.md), and the [human review protocol](docs/HUMAN-REVIEW.md).

<details>
<summary><strong>Import limits, privacy, and trace format</strong></summary>

- Import a folder, ZIP, or public GitHub, GitLab.com or Bitbucket Cloud project. GitHub also accepts issues, pull requests, trees and commits. See [connectors and private GitHub setup](docs/CONNECTORS.md).
- Remove secrets before importing. ZIP uploads send the whole archive to the server, including files later skipped. ZIPs are limited to 10 MB compressed; the index accepts up to 1,500 selected files, 8 MB of text and 180,000 bytes per file.
- JavaScript and TypeScript use syntax trees; other adapters can miss dynamic relationships. Large views can omit nodes and links. Indexed files remain available in Explorer. See [repository signals](src/repositoryProfile.js) and [revision insights](docs/INSIGHTS.md).
- Review saved handoffs and SVGs before sharing. Access to a board does not grant access to its source; revoking a share does not recall downloaded files. See [governance](docs/GOVERNANCE.md).
- Both runners are disabled by default and neither installs project dependencies. See [experiment controls](docs/EXPERIMENTS.md) and [feature boundaries](docs/ROADMAP.md).

**Trace JSON v1.** Use the selected content digest for `revision` and real producer settings for the manifest. This is a format example, not a test result:

```json
{
  "version": 1, "type": "trace", "revision": "<digest>",
  "origin": "external harness", "runId": "run-1", "scenario": "query",
  "patchHash": "none", "harnessHash": "h1", "imageDigest": "i1",
  "fixtureDigest": "f1", "adapter": "external-v1", "limits": "10s", "seed": "42",
  "events": [{"eventId":"e1","worker":"main","sequence":1,"kind":"write","request":"A","symbol":"render","id":"src/main.js","line":5,"summary":"Result displayed"}]
}
```

Import one or two trace files in **Handoff**. Compare compatible runs only. Missing anchors and sequence gaps remain visible; an external result is never marked as a verified pass.

</details>
