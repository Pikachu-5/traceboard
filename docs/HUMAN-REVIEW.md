# Traceboard human acceptance packet

The SRS calls for five unfamiliar developers, with four independent completions,
and separate two-reviewer adjudication of 100 factual claims. Automated tests
cannot substitute for either requirement. Nobody was recruited or contacted
during the local acceptance run. The templates below are blank on purpose.

## Five-developer proof

Use two small unfamiliar **synthetic** repositories with equivalent complexity
(two upstream files, one policy/helper, one targeted test). Keep repo choice,
time limit, available docs and support the same for both methods. No real
credentials, private employee data or customer code.

- **A: checkout.** Find the line that chooses the fallback tax rate in the
  checkout path. Name its caller and the test you would run after changing it.
- **B: reservations.** Find the line that chooses the fallback seat limit in
  the reservation path. Name its caller and the test to run after changing it.

Prepare the answer key before participants see the tasks. Give half Traceboard
first and half an ordinary local editor first (with five participants, split
3/2). Alternate which task each tool gets so the second run cannot simply
reuse the first answer. Each person uses both methods. Record actual time,
location, explanation, unsupported claims and any hints. Stop after the same
limit for both methods. Store anonymized IDs, not names or recordings.

| Reviewer | Tool order | First task | Traceboard time | Correct path:line | Correct caller/test | Unsupported claims | Hint needed | Completed independently |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | Traceboard, editor | A | | | | | | |
| P2 | Editor, Traceboard | A | | | | | | |
| P3 | Traceboard, editor | B | | | | | | |
| P4 | Editor, Traceboard | B | | | | | | |
| P5 | Traceboard, editor | A | | | | | | |

Report the raw number of independent completions out of five, not a broad
productivity or user-experience claim.

## Two-reviewer evidence check

Take 100 deterministic claims from real walkthroughs on the two synthetic
repositories, avoiding duplicates. Record the pinned digest/commit, claim,
cited path/line and whether it is factual, inferred, predicted or externally
reported. Two people label independently: supported, unsupported or unclear.
Reconcile disagreements; preserve both initial judgments. The SRS calls for at
least 95% supported factual claims and no invented observations. Merely
resolving an existing line number is not evidence that a claim about it is true.

| Claim ID | Revision | Claim and evidence label | Source path:line | Reviewer 1 | Reviewer 2 | Resolution |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

The non-AWS suite checks deterministic source anchors separately. Run the
human protocol later if using the SRS Full release gate.
