# Traceboard local acceptance ledger

Scope: the laptop checkout and synthetic test data. Official public demo
repositories were read as text only. No deployment, paid inference, live AWS
sign-in, authenticated provider calls or real user records were used. A loopback
app backed by fake Cognito/storage is not proof that the deployed system works.

The final acceptance build passed 168 Node checks, all 11 browser suites, and the offline CDK preflight. This is the baseline before the [separate mutual code review](CODE-REVIEW.md).

## Acceptance scenarios

| SRS | Local evidence | Boundary |
| --- | --- | --- |
| T01 | Local, issue, PR base/head and branch-moved fixtures pass. Live read-only [GitHub demo](https://github.com/octocat/Spoon-Knife), [GitLab test repository](https://gitlab.com/gitlab-org/gitlab-test), and [Bitbucket tutorial](https://bitbucket.org/atlassian_tutorial/helloworld) returned immutable IDs, 3/21/7 indexed files and usable citations. | No clone was added as an app dependency and no imported source was run. Issue/PR race tests use mocks. |
| T02 | Mixed archive inventory reconciles selected, excluded, unreadable, and pending; submodules are labeled and never fetched. Empty and binary-only imports fail explicitly. GitLab pinned fallback observed three submodules on its public test project. | Indexed language features differ by parser; unsupported files remain evidence gaps. |
| T03 | Unrelated pinned repos cannot reuse each other’s history/citations; moving and renaming a module rebuilds real file/line anchors. Same input reordered gives the same digest and edges. | Test inputs were synthetic; no generic source-intent claim. |
| T04 | Tree/map navigation, unresolved paths, trace-gated timeline, filters and stable pins exercised in the browser. | Timeline shows imported/observed trace evidence, not inferred runtime activity. |
| T05 | Reviewed Ergo path, provenance, tool limits, duplicate suppression, cancellation, unreviewed content limits and invalid action/citation rejection passed with mocked SDK. Static grounding additionally checks all fixture edges and 100 citations. | Mocked provider does not establish semantic model accuracy. Use [human review](HUMAN-REVIEW.md) for independent judgment. |
| T06 | Ambiguous nearby edges require a choice; box/arrow and navigation have keyboard paths. Pan, zoom, pin and undo preserve personal ink in local tests. | Representative paths, not every accessibility setting. |
| T07 | Real local worklet/WebSocket, synthetic mic, stubbed Sonic: captions, barge-in, resume, permission denial, mute and stopped tracks. | Deployed mic, network, model responsiveness and quality still manual. |
| T08 | Real loopback and browser: patch preview, reversible diff, changed hash after approval rejected, unsupported dependency blocked with exportable plan and no pass badge. | No upstream edits. Actual Docker engine was unavailable; the approval gate refused it. |
| T09 | External synthetic search produces B then A completion. Base shows A and fails; guarded candidate retains B and passes. Actual Traceboard changed-write navigation opens the matching source line; mismatched seeds cannot compare. | External simulator, not native guest execution. |
| T10 | External synthetic shuttle traces test FIFO under reversed arrivals; removal of promotion fails. Sequence gaps, absent parent and unmatched source remain visible in actual trace views. | External simulator; no special shuttle behavior in the product. |
| T11 | Local cold reload, confirmed recall, cited-source change warnings and old/new snapshot comparison. Current facts use a full deterministic rebuild, not an incremental index. | Superseded notes retain historical attribution but are not active assumptions. |
| T12 | Two fake hosted accounts: design and patch handoff, replay without inference, isolated forks, grants revoked, no browser persistence of hosted private data. | Already exported files cannot be recalled. Live identity/storage remains manual. |
| T13 | Out-of-order signed-push handling exercised with provider/storage mocks. Revision comparison, labeled map evidence, and local quiet mode are covered. | No webhook registration or real GitHub App credentials used. |
| T14 | Mocked access/expiry, source revocation, private deletion and audit receipts; tests cover model consent, network fallback, duplicate/cancel handling. | No real account token, AWS record or cloud data was invalidated/deleted. |
| T15 | Two browser contexts drafted competing offline moves and recovered both positions. Real restricted local interpreter rejects over-cap load, measures attempts/returns, records deliberate faults separately, and releases cancelled workers. | One service process for live presence. Fixture throughput is not service capacity. |
| T16 | Local responsiveness, bounded synthetic load, reference-budget test, restoration and stream/throttling failure paths exercised. | Real costs, service p95 and release human validation remain open. |

## Quality evidence and remaining checks

- Q01-Q04: see [local performance](PERFORMANCE.md). In the 60 Hz reference,
  fresh/repeat usable maps p95 were 336/82 ms (30 each), a static cited answer
  was 43.5 ms (30), synthetic audio interruption was 14.9 ms (50), and selection
  paint was 15.65 ms (200; UI proxy 16.2 ms). Ink measured **16.06 ms p95 against the 16 ms target** in
  the Chromium paint trace (200 events; 11 over 16 ms; zero skipped 60 Hz
  slots). The conservative UI proxy was 16.7 ms p95. Neither strict number is
  recorded as a pass. Remote model latency, physical microphones and deployed
  load targets are open.
- Q05: mechanical source-link and 100 static citation checks passed.
  The SRS also calls for two people to judge factual support, which is open.
- Q06: representative text/background pairs passed 4.5:1 and keyboard,
  captions and reduced-motion paths were exercised. This is not a formal
  accessibility audit of every view, OS or assistive technology.
- Q07: repeated and interrupted writes, offline edits and mock private restore
  covered. Real hosted backup recovery remains open.
- Q08: `node tests/budget-estimate.mjs` computes the recorded low-traffic
  scenario at **$11.1536 estimated gross** with planning reserves. It reports
  pause/stop in over-target/over-ceiling fixtures. This is not pricing
  verification, live monitoring, accrued spend or an AWS hard spending cap.

## Reproduce the local pass

From the checkout root, disable live AWS and run `npm.cmd test`, then
`npm.cmd run build` and `node infra/preflight.mjs`. The browser scenarios
are in `tests/browser/`; in particular `acceptance.mjs`, `hosted.mjs`,
`voice.mjs` and `fixture-acceptance.mjs` exercise the added gates with
fixtures, synthetic audio, or intercepted services. For the scale and paint
benchmarks use the commands and scope limits in [PERFORMANCE.md](PERFORMANCE.md).

## Manual checks deliberately left open

1. [Deployed AWS acceptance](LIVE-AWS-CHECKLIST.md): private auth, all three
   deployed model routes, real mic/WebSocket, storage/service quotas, residency,
   billing, hosted runner qualification and 72-hour cleanup.
2. Real Docker Linux isolation and local native experiments: the engine was not
   available during this pass. Restricted local fixtures do not prove it.
3. Real private GitHub installation and externally delivered hosted webhooks,
   on approved synthetic repositories only.
4. [Human validation and semantic grounding](HUMAN-REVIEW.md): five unfamiliar
   developers and two reviewers. No participants contacted. No claim of
   human completion or 95% semantic accuracy.
