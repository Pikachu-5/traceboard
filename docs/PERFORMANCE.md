# Traceboard local performance evidence

17 December 2026. These are **local engineering checks**, not deployed-service measurements or a claim of full SRS acceptance. No AWS, repository provider, paid model, actual microphone, external source or fixture execution is involved.

## Reproduce

From the repository root, with dependencies and Playwright's browser installed:

```sh
node tests/bench-browser.mjs --software-60hz --strict
node tests/bench-browser.mjs --input-only --software-60hz --trace-paint --strict
node tests/bench-browser.mjs --input-only
node tests/bench-local.mjs 96 30
node tests/bench-scale.mjs 480 4 10
node tests/bench-inventory.mjs --paths=50000
```

The browser harness builds production assets in memory (does not touch `dist`), blocks non-loopback page requests, disables hosted/inference/runner modes, and presents generated files instead of opening the developer's repository. The default Windows browser is Edge; set `TRACEBOARD_BROWSER=chrome` for Chrome. Use `--smoke` for a short wiring check, not a performance claim. `--software-60hz` requests Chromium's software renderer; **check the measured frame interval** rather than assuming a refresh rate. The optional `--strict` flag returns failure on a missed p95 budget. Without it, a completed measurement can still contain missed budgets.

## Browser run

Windows, Node v22.14.0, headless Edge 160.0.4443.21, 1440×900. 22 available logical processors, 15.5 GiB reported RAM, no CPU throttling; **not** a four-core reference computer. Base commit `88d2e7fb81b80c3caa08b1fcf6b28ae111903252` plus uncommitted changes. Run at 11:32:48 UTC. Entry HTML SHA-256 prefixes: application `91a7fc5e085b8110`, test-only grid `655a73f507d9c808`. Network: IPv4 loopback only. Model/region: none.

All timings in milliseconds, nearest-rank percentiles. Missing samples count as misses, not fast responses. The HTTP rows are browser Resource Timing (including request routing, processing and transfer), not a pure network RTT or a second measurement to add to the UI time.

| Measurement | n | p50 | p95 | max | Misses / limit |
|---|---:|---:|---:|---:|---:|
| Fresh map | 30 | 234.7 | 336 | 350.8 | 0 / 15000 |
| Fresh import HTTP | 30 | 5.8 | 11.5 | 28.7 | n/a |
| Repeat map | 30 | 66.8 | 82 | 88.6 | 0 / 15000 |
| Repeat import HTTP | 30 | 6.1 | 8 | 10.5 | n/a |
| Simple cited answer | 30 | 38 | 43.5 | 46.9 | 0 / 5000 |
| Cited answer HTTP | 30 | 8.1 | 11.5 | 19.2 | n/a |
| Progress under delay | 1 | 13.8 | 13.8 | 13.8 | 0 / 1000 |
| Answer under delay | 1 | 1131.6 | 1131.6 | 1131.6 | n/a |
| Local interrupt to silent graph | 50 | 13.1 | 14.9 | 15.8 | 0 / 150 |
| Ink | 200 | 15.1 | 16.7 | 17.8 | 32 / 16 |
| Ink dispatch | 200 | 13.8 | 15.4 | 15.9 | n/a |
| Selection | 200 | 14.5 | 16.2 | 17.3 | 0 / 50 |
| Selection dispatch | 200 | 1.6 | 2.5 | 4.6 | n/a |

**p95 misses:** ink. Ink: 421 rAF intervals, 16.7 ms median, 0 intervals >25 ms, 0 estimated skipped 60 Hz slots. Selection: 200 rAF intervals, 16.7 ms median, 0 intervals >25 ms, 0 estimated skipped 60 Hz slots.

**Q02 remains open.** A separate Chromium trace at 11:35:07 UTC on the same 60 Hz test bundle matched all 200 strokes and 200 selections to native main-thread Paint events. Ink to end of Paint: p50 14.37 ms, **p95 16.06 ms** (11/200 over 16 ms), max 18.17 ms. Selection: p50 14.08 ms, p95 15.65 ms (0/200 over 50 ms), max 16.30 ms. Neither series skipped a measured frame. This diagnostic uses the original event timestamp through the last Paint in the first frame where the expected DOM change was present, not the later posted task. It is not a compositor/display fence. Tracing and concurrent laptop work may affect latency; the diagnostic is not an isolated hardware certification. Neither the 16.06 ms result nor the 16.7 ms proxy should be rounded down to a pass. The strict commands above are expected to exit nonzero on these misses.

- **Q01:** 30 fresh browser contexts and 30 immediate repeats of the same reviewed 96-file, 1,970-byte JavaScript fixture. Start at **Map selected files**, after file choice/review. Automatically open Explorer, require an enabled file and a focusable graph link after a rendering opportunity, then activate both and verify the referenced source line. Fresh means cold browser workspace/layout, not a restarted server or cloud cold start. Repeat still posts to the server; there is no assumed provider cache hit.
- **Q02:** The shipped overview groups larger repositories. An in-memory Vite test projection supplies a fixed 10×10 grid of 100 hit-testable file boxes with no wires; actual Diagram handlers, rendering and source inspector are used. Each sample uses trusted browser input. Ink starts at the timestamp of the first moving event of a new two-point pen stroke; selection starts at the click timestamp. End after the first animation frame with the expected new polyline or source title, using a posted task. This is an observable rendering proxy, **not a physical presentation timestamp**. The dispatch rows isolate the time already spent before the page's capture listener; they are included in end-to-end measurements. The frame monitor includes resets between batches of 20 strokes.
- **Q03:** 50 simulated caption/audio turns, a silent generated mic stream, real AudioWorklet and real Web Audio playback feeding an analyser **before** a zero-gain sink. Time from trusted Interrupt click until the waveform is silent, sampled each animation frame. Checks that late packets for the interrupted turn never start playback. Does not measure speech recognition, end-of-speech to meaningful response, device output buffering, or the cloud provider.
- **Q04:** Source-index-only question to first rendered cited step with an existing nonempty line, no filler. One separate 1,100 ms delayed request checks visibility of progress. Its single timing is not a percentile claim about sustained load. No model or complex-turn service latency was measured.
- **T16 recovery:** Closing the mock voice stream ended the synthetic track. A simulated HTTP 429 displayed the retry message; selecting another local source and submitting a typed investigation still produced a citation.

## Regression and load evidence

Before isolating the active SVG stroke, a 200-stroke input-only run at the browser's default ~10 ms cadence measured p95 **17.5 ms** (117/200 over 16 ms). Isolated preview state alone still missed the next frame. Rendering only moving draft updates synchronously gave **9.0 ms** (0/200 over), and selection was **9.0 ms**. Do not substitute this faster-cadence result for the 60 Hz check above.

| Local workload | Result |
|---|---|
| 96 generated modules, 2 warm-ups, 30 timed rounds | Loopback folder p50/p95 9.20/15.52 ms; source trace 3.35/4.33 ms. |
| 480 files, four concurrent clients × 10 waves | 40/40 complete; folder p95 207.66 ms, source trace p95 53.04 ms, whole turn p50/p95 78.69/261.62 ms. 38.39 successful turns/s over 1.04 s, **not** a sustained capacity claim. |
| 50,000 synthetic path metadata records | 43,357 eligible; 5,094 private/generated and 1,549 unsupported omitted. All eligible entries visited in order across 217 pages. Zero file reads; 211.81 ms review, 171 cooperative yields, longest measured slice 17.16 ms. Separate cancel at path 512 returned in 1.17 ms. Not a 50,000-file parse/render. |

## Remaining evidence

Repeat on the target four-core machine with a real 60 Hz display and capture physical frame presentation. For the owner-run deployed check, record the actual region, model, account budget, network conditions and exact revision. Separate provider import, cache hit, grounded model turn and first meaningful audio timings. Do not promote local proxies to service-level results. Keyboard, visual contrast, collaboration retry, backup restore, reviewer and user-study evidence belong to their own gates.
