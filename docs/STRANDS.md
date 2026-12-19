# Reviewed investigations with Strands

The paid `POST /api/ask` handler runs the [official Strands TypeScript Graph](https://strandsagents.com/docs/api/typescript/Graph/index) in-process. No separate credentials or hosted agent are needed. Keep `TRACEBOARD_BEDROCK` unset to use the local index only. When set to `1`, it allows the server to accept a paid request; it does not grant user consent or prove AWS access.

## What runs in one turn

1. Before opening a graph, the server checks explicit consent, the pinned snapshot and exact reviewed excerpts. Only explicitly approved links and decision fields are eligible for the prompt.
2. **Plan:** one metered Bedrock Converse request to Ergo, limited to 16,384 generated tokens. Chat includes up to six excerpts and their indexed links. Conversation recall can include two recent turns and up to five coding style preferences. Tool results stay local.
3. **Ground:** validate every citation, action and requested tool before proceeding. Unknown tools, duplicate tool/evidence pairs, unreviewed IDs, stale source or a malformed plan fail the turn. Nothing is automatically retried.
4. **Index:** compute a local investigation from the cited and requested anchors.
5. **Read:** Strands schedules only the requested branches, at most six with concurrency two. A branch may read the index, identify related checks or request human review. It cannot execute a test, run shell commands, fetch a URL, modify a file or start another model request. Tool results return directly to the UI, in request order.

A completed turn reports `provenance.orchestration = "strands-graph"` and `budget.graphSteps` (3–9). This is a bounded graph, not an autonomous model loop. More context, another paid turn, a patch or an experiment each need a separate user action. A fresh graph uses private per-request closures: graph inputs and results contain fixed stage names/status, not user data. No Strands session store, external tools or telemetry exporter are configured.

The SDK has a 45-second timeout inside the 48-second graph deadline. For a token cutoff or timeout the browser offers an indexed walkthrough automatically, labelled separately from model answers. No partial output is executed or read aloud and no second model call is made. Filtered responses are never retried. The model gate coalesces identical in-flight requests per user and snapshot. Disconnecting the last listener cancels the work. Already-submitted usage may still be billable. Existing rate and spending limits are process-local, not account-wide guarantees.

## Scope and checks

Chat and voice-to-Ergo plans share this path. Audio itself still uses Bedrock's bidirectional Sonic stream: [Strands Bidi is Python-only](https://strandsagents.com/docs/user-guide/sdk/bidi/models/). Sketch and patch calls retain their dedicated reviewed handlers. Local investigation and replay do not import or run the graph.

Use Node 22 with the locked dependencies and run:

```sh
node --test server/tests/strands.test.js server/tests/agent.test.js server/tests/models.test.js
```

These tests exercise the real Strands runtime with mocked Bedrock sends. They do not test live AWS credentials, quotas, pricing, latency or model quality.
