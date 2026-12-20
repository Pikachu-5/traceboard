<p align="center">
  <img src="docs/traceboard-cover.svg" alt="Traceboard: map the code, sketch a change, leave a handoff" width="960">
</p>

<p align="center">
  <a href="#quick-start"><strong>Run locally</strong></a> ·
  <a href="#work-on-the-canvas">Work on the canvas</a> ·
  <a href="#where-aws-fits">AWS architecture</a> ·
  <a href="docs/DEMO.md">Demo walkthrough</a>
</p>

# Traceboard

**Get your bearings on day one in an unfamiliar repository.** Traceboard gives you and the assistant one canvas for exploring a repository. Ask a question, point at a file, or draw on the map. The assistant can answer with citations or trace the path right on the board. You can redirect it without starting over.

**Try it without an account:** open `/demo` on the running site. The bundled Station Log example lets you follow two questions, watch the mentor draw, inspect the cited lines and open an example handoff. It's a guided replay, not live inference. The regular workspace at `/` still requires an invitation on hosted deployments.

Imagine picking up your first open-source issue over winter break. The maintainer is offline. Start by asking where to begin, follow the citations on the map, and leave a handoff that shows what you learned and where to pick up.

![Traceboard’s winter workspace with incoming and outgoing imports around server/index.js and a collapsible chat below the map.](docs/traceboard.png)

*The local workspace opens on Traceboard’s own server. Select a link to see the source, or turn on **Cross-links** to reveal references between neighboring files.*

## Work on the canvas

Start with **“Where does checkout get its total?”** on a small repository. Pick a node or draw around it, then ask **“What changes if we move the calculation here?”** The current selection is visible so you know what the next question points to.

An AI turn may answer, ask you to clarify, or show a possible change. The model is not required to produce a plan. A proposed change is reviewable, not applied to the repository. Source lines and canvas actions must resolve to the indexed revision. Traceboard can remember compact, cited findings about the current revision. Open **Handoff** when you want Bedrock to turn the session into a readable report. It is a private draft with source links, not a form or an automatic message.

When Bedrock is off, the local index still helps you locate source; AI-written reports are unavailable. Model requests use reviewed source and session context. See [the first-hour flow](docs/FIRST-HOUR.md).

### Workspace controls

- Choose **Show me where to start** for a walkthrough below the map. Collapse **Chat** to keep just the message box, or use **Enlarge canvas** to hide it.
- Type `@` to mention a file or `/` for suggested questions. Open **Files** with Ctrl+K, then swipe a file left or click its chevron to ask about it or copy its path.
- From a citation, drag the line number to move through the source. **Edit a copy** opens a draft. Choose **Review individual edits** to accept or reject changes before updating that draft.
- Use the snowflake in the header to adjust snowfall and the maximum height of chat history. Display preferences stay on this device. The [interaction guide](src/micro/README.md) covers the keyboard controls and React Bits adaptations.

### Teach and review together

- Choose a narration voice beside the message box. Polly reads approved responses using AWS. Device voice uses a local voice when available.
- **Chat** uses the current selection automatically. Sending a question to Bedrock includes up to six source excerpts, their links, two recent turns and your stated style preferences. **Memory** lets you forget preferences, turn off conversation recall or use the source index only.
- Switch among **Architecture**, **Flow**, **Dependencies**, **Sequence**, **Impact** and **Compare** above the map. Click a selected filename or a chat citation to inspect code. Review suggested changes from Chat.
- Ask for a concrete edit. Inspect the proposed diff and suggested checks before exporting. Traceboard leaves the original files untouched. Text, patch and handoff requests allow up to 16,384 output tokens. A timeout or cutoff in chat falls back to indexed evidence.
- On a hosted board, both members open the same revision. In **Live board**, the guest copies their member ID. The owner chooses **Share with one member**, grants access and privately shares the code. Both join using that code.
- Use **Shared overview** to align layouts, then **Present** and **Follow** to move together. Pan to break away. **Send location** offers a jump to the selected file and line. Use **Shared pen** for joint markup. Personal drawings and conversations stay separate. Leave and reopen **Live board → Manage access** to revoke a grant.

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
- **Keep control of the walkthrough.** The agent can focus nodes, open source, trace links and annotate the board. Pause to explore, or use **Undo canvas turn** without losing your own ink and pins.
- **Point at the thing you mean.** Draw a box around a node or circle its center and ask **“What does this do?”** With Bedrock enabled, the selection anchors the question. **Trace in source** takes the indexed path without a model call.
- **Read or listen.** Use **Narrate** for spoken walkthroughs. **Device voice** works locally; when configured, **Lesson voice** offers Amazon Polly voices. The board waits for each spoken cue before moving on. This is separate from the live microphone conversation.

> **Static evidence is not a runtime trace.** The map explains why a relationship was drawn. Proposed changes and tests remain proposals until you run them.

## Where AWS fits

| Job | AWS component | What it does |
| :--- | :--- | :--- |
| Guide an investigation | **Amazon Bedrock · Ergo 1.0 + Strands Agents SDK** | Uses reviewed excerpts; validates source citations and canvas actions. Patch proposals require separate review. |
| Disambiguate a sketch | **Amazon Bedrock · Nova 2 Lite** | Interprets reviewed ink and candidate boxes. You can correct the target before tracing it. |
| Have a live conversation | **Amazon Bedrock · Nova 2.5 Sonic** | Streams microphone audio and returns captions that can guide the canvas. Click the mic to start with the current source context. |
| Read lessons aloud | **Amazon Polly** | Synthesizes the current explanation text; it does not receive microphone audio. |
| Host and preserve a handoff | **CloudFront · ECS Fargate · Cognito · DynamoDB · S3** | The hosted design serves the app and WebSocket from one origin, signs users in, and stores private board state and artifacts. |

Hosted infrastructure and offline release checks live in [the deployment guide](infra/README.md). Bedrock is optional: set `TRACEBOARD_BEDROCK=1` only with authorized server-side AWS credentials. Use **Memory → Use source index only** to keep typed questions out of Bedrock. Live services may incur charges. See [Strands turns](docs/STRANDS.md), [voice setup](docs/VOICE.md) and [permissions and retention](docs/GOVERNANCE.md).

## Verification

| Check | Evidence |
| :--- | :--- |
| **Local workflow** | Acceptance tests exercise import, repository views, patch previews, collaboration and handoff replay. |
| **AWS integration** | Local tests exercise infrastructure synthesis and simulated service responses. Direct model calls were checked separately; that does not verify the full hosted app. Use the [live AWS checklist](docs/LIVE-AWS-CHECKLIST.md) to verify sign-in, models, microphone and private save/share end to end. |
| **Runtime experiments** | Restricted fixture comparisons are opt-in. The separate local Docker adapter needs a working engine and a trusted project. Importing code never starts a build or test. |

```powershell
npm.cmd test
npm.cmd run build
node --test --test-concurrency=2 tests/browser/change-review.mjs tests/browser/native-canvas-local.mjs tests/browser/native-model-turns.mjs tests/browser/intern-handoff.mjs tests/browser/signin.mjs tests/browser/welcome-guide.mjs tests/browser/shared-canvas.mjs tests/browser/winter-ui.mjs
node tests/browser/welcome-guide.mjs --hosted
node tests/browser/voice.mjs
node tests/browser/repoViews.mjs
```

The browser checks above cover the current workspace. Older browser fixtures for the retired handwritten notebook describe the pre-redesign interface. The browser checks use installed Edge by default; set `TRACEBOARD_BROWSER=chrome` to use Chrome. See [acceptance scenarios](docs/ACCEPTANCE.md), [performance measurements](docs/PERFORMANCE.md), [code review](docs/CODE-REVIEW.md), and the [human review protocol](docs/HUMAN-REVIEW.md).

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
