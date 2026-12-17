# Map insights, revision review and folder scale

Use **Insights** on the canvas. Choose one evidence type at a time. Closing the drawer keeps a populated layer visible; the adjacent × removes it. The SVG bar scales to the largest visible total, and the badge is the actual count. Folder totals combine exact member paths. A missing bar means no positive count in this selection, not proof of inactivity. The ranked list also works without color. Heat marks do not intercept drawing, change node positions, become model input or enter board exports.

## Declarations

Owners checks the first **indexed** declaration file in this order: .github/CODEOWNERS, CODEOWNERS, docs/CODEOWNERS. These are the only new declaration paths admitted; selecting a subfolder or omitting a higher-priority file may change what is visible. The folder picker flags selected declarations and lets you exclude them before any upload. **The original declaration file is ordinary source.** The drawer withholds email labels but cannot redact the source itself.

This is an intentionally conservative subset, not provider authorization. It supports comments, case-sensitive paths, a leading slash, directory suffixes, segment wildcards (* and ?), recursive ** segments, @user, @organization/team, email declarations and explicit clears. Later matches override earlier ones. Escapes, character classes, negation and complex syntax are unsupported. An unparsed later rule suppresses potentially stale matches; inspect its original line. The parser caps 512 effective rules, 4,096 characters per declaration, 300 characters and 48 segments per pattern, 24 declared identities per line and four million matching steps. An exceeded budget is shown as incomplete. Usernames, membership, organization access and policy enforcement are not verified.

Click a rule to inspect its source line. Filter by a declared owner to highlight only their files. A declaration never implies who committed a change.

## Churn and contributor aliases

Choose **Churn → Get template** on the intended snapshot. Fill in the approved metadata offline. **Load history** reads the JSON into this workspace's memory, not a Git log, network service, board export or model prompt. It never requests a token, reads hooks, runs repository code or fetches personal attributes.

Example shape only; use the exact identity fields already in the downloaded template, not these example placeholders:

    {
      "type": "history",
      "version": 1,
      "name": "org/example",
      "revision": "<snapshot revision>",
      "digest": "<64 lowercase hexadecimal characters>",
      "commit": null,
      "origin": "Reviewed project export",
      "from": "2026-12-01T00:00:00.000Z",
      "until": "2026-12-07T23:59:59.999Z",
      "totalCommits": 2,
      "commits": [{
        "sha": "abcdef0123456789abcdef0123456789abcdef01",
        "at": "2026-12-04T08:12:00.000Z",
        "contributor": "c01",
        "files": [{"id":"src/entry.js","added":12,"removed":3}]
      }]
    }

- Preserve the exact repository, selected-source digest, revision and commit. Null is for a source without a commit. Each supplied commit requires a unique full 40- or 64-character lowercase hexadecimal hash and an inclusive ISO UTC timestamp with milliseconds.
- Give totalCommits for the entire stated interval. Supply 1–500 commits, at most 10,000 file records and a maximum of 1 MiB. Each file must occur once per commit, with nonnegative integer counts. Use anonymous contributor codes (letters, numbers, underscore or hyphen) or null. Do not include messages, emails, personal data or secrets.
- Churn is added + removed lines, not net growth, an ownership score, or a diff against today's source. Filtering by an alias changes only the selected sample. Historical paths match the current snapshot literally; unmatched records are counted but not rebound or retained. Missing commits and unknown contributors are shown separately. Per-file drilldown preserves the reported commit hash, time and counts. Totals, ancestry, historical file identity and attribution are not independently verified.

## Run events and static links

Load one or two authorized runs in **Handoff → Traces → Import trace**, then select **Insights → Run events**. These are the existing revision-validated traces; removing a run removes it from the overlay. Filter by event kind. Counts represent mapped events in a single named run, not wall-clock latency or all calls. The drawer distinguishes external, instrumented, simulated and predicted reports. It shows the origin, scenario, patch, sequence gaps for the entire run, selected unmapped events, missing digest and timed-event coverage. Worker offset ranges are not a global clock. Each mapped event jumps to its explicit source line; no source line is inferred for unmapped events.

**Static links** counts included incoming references per file. Inferred edges are excluded and recorded unresolved references are reported. This count does not measure use, impact probability or runtime traffic.

## Revisions

Re-index local files or open another pinned commit of the same public repository and scope in this tab. **Revisions** compares up to three earlier loaded local snapshots to the current selection. The dropdown changes the baseline. Inspect a row and switch **Before** / **Now** to read either version without rewriting the board. Include unchanged files to inspect other paths. Only the current version can open a current source anchor.

A move is a unique identical-content match between a disappeared and a newly selected path, not confirmation of a Git rename. Duplicate copies get a review warning; edited moves remain additions and removals. Selection changes can also explain differences. Same-named local folders and archives are user-selected inputs, not proof of a common repository. No old note or event is silently translated to a different line.

The shelf keeps source in memory only, with no auth handles. It resets on project, connector or scope changes, access reset and page reload. Hosted and installation-backed sources are excluded; use authorized hosted snapshot restoration instead. This is a since-last-load comparison within one tab, not cross-device history.

## Scale and manual checks

- The local folder picker reviews up to 100,000 metadata entries in 512-path batches, cooperatively merges sorted pages and can cancel before any file content is read. Review 200 rows per page. Selection buttons apply across matching pages; filtering alone does not narrow the selected files. The existing 1,500 selected files, 8 MB total and 180 KB per-file limits still apply. This does **not** raise the server archive limits.
- Quick local boundaries: node --test tests/insights.test.js
- Manual synthetic inventory gate: node tests/bench-inventory.mjs (50,000 synthetic paths by default; optional --paths=1024 through --paths=100000). It asserts sorted paging, reconciled counts, cancellation before the last path, and zero content reads. The JSON report covers metadata timings in Node only, not browser paint, network, indexing or provider throughput. No benchmark result is implied.
- Manual walkthrough: select a small folder containing declarations; follow a rule; load a reviewed history and compare two contributor filters; load a trace with one gap and one unmapped event; open one actual event line; remove that run; re-index after a rename and an edit; compare both versions and confirm old notes did not move. No cloud action is needed for this local walkthrough.
