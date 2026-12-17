# Traceboard local code review

Scope: the changes in the laptop checkout, with no live AWS, deployment,
authenticated provider calls, physical mic or Docker startup. The two fresh
GPT-6.3 Astra Persistent reviewers worked independently first, then swapped
patches. See [acceptance evidence](ACCEPTANCE.md) for the separate release gate.

## First-pass improvements

| Reviewer | Fixes and cleanup | Targeted evidence |
| --- | --- | --- |
| Client | Kept edits made during re-indexing; rejected stale investigations after selection changes. Avoided Compare graph remounts when editing prose and repeated trace comparisons/empty searches. Preserved camera on undo/redo, closed empty sketch reviews, restored filters when a selected run is gone, and rejected uncited imported investigations. Removed unused tour callbacks, sketch props and voice state. | Six synthetic Edge regressions reproduced or exercised the paths; 43 targeted Node checks, plus editor-focus, canvas, acceptance, voice and agent browser suites. |
| Server | Bounded GitLab fallback to four concurrent blob reads while preserving commit checks, input order, byte limits and cancellation. Partial GitHub inventory now stays marked partial across save/reopen. Fixed local JS/TS resolution and EOL anchor handling without altering bytes or hashes; removed redundant inventory and line work. | Seven pre-fix failures reproduced; 24 connector/import tests and 123 broader offline checks passed. Concurrency is measured with synthetic responses, not live provider latency. |

The assembled first-pass code passed **174/174** Node checks, the local
production build and Git whitespace checks.

## Mutual review

| Direction | Findings and follow-up fixes | Independent evidence |
| --- | --- | --- |
| Client reviewer checked the backend patch | Fixed indexed CommonJS directory resolution so a valid literal in-directory package main wins over index after direct files. Kept exact JavaScript paths when source and build artifacts coexist; this is not a full compiler resolver. Fixed cumulative byte accounting for failed streamed responses, with a terminal budget error rather than another fallback. Confirmed partial snapshots stay partial. | 53 offline targeted checks and 125 mixed-EOL cases preserving original bytes, SHA-256 and valid viewer line citations. No live provider latency claim. |
| Backend reviewer checked the client patch | Fixed old private-save receipts clearing the unsaved warning for newer notes. Fixed checkpoint restoration so loading the saved source cursor does not overwrite the saved map layer and zoom. Ordinary source navigation still expands the map. | All eight client regressions passed independently in Edge, plus the existing 13-action canvas walkthrough. The save scenario used synthetic hosted endpoints and did not delete or lose project data. |

Both reviewers completed mutual review. No AWS, live providers, hardware
microphone, Docker startup, deployment, Git commit or push was used for the
review. The last measured ink gate and other open verification checks are
tracked in [ACCEPTANCE.md](ACCEPTANCE.md).


After both peer fixes, the integrated checkout passed **176/176** Node tests,
the production build, and the `client-regressions`, `canvas`, and `acceptance`
Edge suites. The client suite independently covers all eight review scenarios.
Git whitespace checks also passed. No live deployment was attempted.
