# Traceboard

**Explore a codebase on a whiteboard that can walk you through the source.** Open a repository, follow a dependency to its exact line, sketch a change and save a walkthrough another developer can replay against the same revision.

[Quick start](#quick-start) · [Three-minute demo](docs/DEMO.md) · [Agentic canvas](#agentic-canvas) · [Verification](#verification)

![Traceboard groups a five-file Python example into training, inference, tokenization, model and attention components](docs/traceboard.png)

*The model-lab example from the [browser tests](tests/browser/repoViews.mjs). Dashed arrows show inferred imports. Select an arrow to inspect the evidence.*

## Quick start

Use Node.js 22.14+ and npm. The local map, indexed investigation, patch preview and replay work without cloud credentials. Run these commands from the repository root in PowerShell.

```powershell
$env:TRACEBOARD_HOSTED = '0'
$env:TRACEBOARD_BEDROCK = '0'
$env:TRACEBOARD_RUNNER = '0'
$env:TRACEBOARD_FIXTURE_RUNNER = '0'
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [localhost on port 4140](http://127.0.0.1:4140). The first board maps Traceboard itself. Use **Help** to reopen the [quick tour](docs/ONBOARDING.md).

### Try a walkthrough

1. **Find a path.** In **Explorer**, search for `server/index.js`. Ask “Trace the path from server/index.js to server/investigate.js” and select **Investigate**. Naming a file helps when a broad question also matches tests or examples.
2. **Check the evidence.** Follow an arrow to its import line. Switch from **Flow** to **Impact** to inspect dependents. For grouped arrows, Traceboard opens a representative source location.
3. **Propose a change.** Use **Plan** to insert a step, then **Compare** to see the proposal beside the current path. **Edit copy** lets you export a reversible diff without changing the original files.
4. **Leave a handoff.** Save a decision and capture the board. Review the export, reopen it against the same snapshot and play the tour without a model call.

## Agentic canvas

An investigation produces a sequence of checked actions. The canvas can focus, highlight, dim, expand, collapse, trace, annotate, circle, connect, open source, switch views, compare and restore. Pause the tour, explore independently or use **Undo AI turn** to remove the assistant’s changes while keeping your ink and pins.

| View | Question it helps answer |
| --- | --- |
| Architecture | Which parts belong together? |
| Flow | Which source links connect these files? |
| Dependencies | What does this file import and what references it? |
| Sequence | In what order should I read the relevant source? |
| Impact | Which dependents might this change affect? |
| Compare | How would a proposed component change the design? |

The index groups files using [repository signals](src/repositoryProfile.js). It can fall back to folders or pick an example as the starting point. Select a file to redirect the tour. Static links and reading order do not establish runtime behavior.

### Teach from the board

With Bedrock enabled, draw a box around a file or circle its center. Ask **“What does this do?”** and press Enter. The selection anchors the question. A detected shape needs no image upload.

- **Enable AI & ask** authorizes typed questions for the open repository session. Future questions can send different excerpts and links. Use **Review for AI** for a preview or **Revoke AI access** to return to per-question approval.
- **Narrate** reads each explanation. Pick a **Lesson voice** from eight Amazon Polly voices on the Sydney demo or use **Device voice** for local playback. The board waits for each spoken cue before moving on. Stop, replay, or undo the walkthrough from the map.
- **Trace in source** follows indexed references without making a model call. Use this to check the path independently.

### Optional model assistance

With an authorized server-side AWS SDK session, set `TRACEBOARD_BEDROCK=1` before starting the server. Model calls cost money. Review the selected data before sending it to US Bedrock. Keep credentials out of the repository and browser.

| Model | Input and behavior |
| --- | --- |
| Amazon Polly Generative | Only the current explanation text is synthesized in Sydney. The microphone uses Sonic independently. |
| Amazon Ergo 1.0 | A question and reviewed excerpts. One [Strands graph](docs/STRANDS.md) turn validates citations and canvas actions and can schedule up to six local reads. Patch proposals require separate review. |
| Nova 2 Lite | A preview of selected ink and numbered boxes. You can correct the suggested target before tracing it. |
| Nova 2.5 Sonic | Microphone audio and reviewed source. Final captions can guide the map. The microphone review lets you disable the first three paid Ergo plans before starting. See [voice controls](docs/VOICE.md). |

Direct model calls have been tested separately. The local browser suites simulate provider replies and microphone input. A live conversation with synchronized canvas actions still needs end-to-end verification.

## Sources, privacy and limits

- **Import** a folder, ZIP, public GitHub, GitLab.com or Bitbucket Cloud project. GitHub also accepts issues, pull requests, trees and commits. See [connectors and private GitHub configuration](docs/CONNECTORS.md).
- **Review files before import.** ZIP upload sends the whole archive to the server, including files later skipped. Remove secrets first. The ZIP upload limit is 10 MB compressed. The index accepts up to 1,500 selected files, 8 MB of text and 180,000 bytes per file. Provider and archive limits also apply.
- **Check coverage.** JavaScript and TypeScript use syntax trees. Other adapters can miss dynamic relationships. Large views omit some nodes and links. Explorer keeps indexed files accessible. Refresh rebuilds the selected snapshot.
- **Review exports.** SVGs and handoffs can contain project information. Shared boards require separate access to the source. Revocation cannot recall exported files. See [permissions and retention](docs/GOVERNANCE.md) and [revision insights](docs/INSIGHTS.md).

## Experiments and traces

Importing code never starts a build or test. Both execution options are disabled by default. Restricted integer fixtures support paired comparisons, timing and injected faults. The separate local Docker adapter is for trusted, small Node.js or Python projects. It requires a working engine and an approved environment. Neither adapter installs project dependencies. See [experiment controls](docs/EXPERIMENTS.md).

## Trace JSON v1

Use the selected content digest for revision. Set the other manifest fields to the real producer settings. The following is a format example only.

```json
{
  "version": 1, "type": "trace", "revision": "<digest>",
  "origin": "external harness", "runId": "run-1", "scenario": "query",
  "patchHash": "none", "harnessHash": "h1", "imageDigest": "i1",
  "fixtureDigest": "f1", "adapter": "external-v1", "limits": "10s", "seed": "42",
  "events": [{"eventId":"e1","worker":"main","sequence":1,"kind":"write","request":"A","symbol":"render","id":"src/main.js","line":5,"summary":"Result displayed"}]
}
```

Import one or two trace files in Handoff. Compare only compatible runs. Missing anchors and sequence gaps remain visible. No external result is awarded a verified pass.

## Verification

Run the Node checks and production build, then use installed Edge or set `TRACEBOARD_BROWSER=chrome` for the browser suites.

```powershell
npm.cmd test
npm.cmd run build
Get-ChildItem tests/browser -Filter '*.mjs' | ForEach-Object {
  node $_.FullName
  if ($LASTEXITCODE) { throw "Failed $($_.Name)" }
}
```

The local verification pass covered **179 Node tests and 13 browser suites**. These exercise synthetic repositories, local HTTP and WebSockets, simulated provider responses and collaboration between browser contexts. Native Docker execution, physical microphone quality and hosted behavior need separate verification.

- [Acceptance scenarios](docs/ACCEPTANCE.md) · [Performance measurements](docs/PERFORMANCE.md) · [Human review protocol](docs/HUMAN-REVIEW.md)
- [Code review](docs/CODE-REVIEW.md) · [Feature boundaries](docs/ROADMAP.md) · [Infrastructure notes](infra/README.md) · [Live checklist](docs/LIVE-AWS-CHECKLIST.md)
