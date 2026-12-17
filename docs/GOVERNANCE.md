# Private workspace controls

**Scope.** This is an optional hosted feature for the single-task demo. It is off by default. Local use and the original hosted mode do not require a policy service. The workspace is the authenticated Cognito subject's own partition, not a shared tenant or a repository ACL. No administrator can browse another person's saves through these controls.

## Enable deliberately

- The stack parameter `EnableGovernance=1` enables the endpoint, the retention worker and its conditional IAM policy. The stack grants S3 DeleteObject on the private snapshot bucket and DynamoDB DeleteItem only on the `governance-due` partition. Snapshot metadata is tombstoned with conditional PutItem, never deleted by that permission.
- `WorkspaceRoles` is a compact JSON object mapping exact Cognito **subject UUIDs**, not usernames, to `owner`, `editor`, `approver` or `viewer`. Assign the intended owner explicitly. `WorkspaceFallbackRole` defaults to **viewer**. Empty mappings with the default fallback leave everyone read-only. Invalid policy configuration does not grant extra rights. Never put credentials in this map.
- `AllowGovernedRuns=0` is the default. Only the literal runtime value `1` enables this option; an omitted or invalid value stays off. Setting it to 1 only permits an owner or approver to request execution. The separately configured restricted runner, its source rules and per-run approval still apply. It does not enable arbitrary code execution.
- Runtime equivalents: `TRACEBOARD_GOVERNANCE`, `TRACEBOARD_WORKSPACE_ROLES`, `TRACEBOARD_WORKSPACE_ROLE`, `TRACEBOARD_RUN_APPROVER`. IAM changes accompany the stack flag; changing an environment variable alone does not provision access.

| Role | Hosted capabilities, subject to the current policy |
| --- | --- |
| Viewer | Explore independently accessible source, inspect own saves and audit activity, view a valid shared walkthrough. |
| Editor | Viewer plus private saves, model requests, file exports, sync, permitted forks and collaborative editing. |
| Approver | Editor plus approving a specific reviewed run if allowed by the deployment. |
| Owner | Approver plus sharing, changing personal policy, exporting audit pages and private source archives, deleting own saves. |

Roles are set by the operator, not in browser requests. Controls cannot widen a deployment grant. A sharing pause blocks existing grants while paused; use **Handoff → Share** for permanent per-grant revocation. Sign-out, unsubscribe and revocation are not blocked by audit outages or restrictive policy. Source-provider restrictions and explicit model consent remain independent. An editor of one workspace cannot thereby open another workspace's storage.

## Use

Open **Open repository → Private snapshots → Workspace controls**.

- **Access & retention:** owners can narrow model/voice, sharing, sync, experiment and artifact-export permissions. Applying a change disconnects current voice/live sessions and resets the sync subscription. Reconnect as needed. The policy version prevents simultaneous editors silently replacing each other's settings.
- **My saves:** browse 20 records per page. Open a specific revision, explicitly approve a source archive, or select a save and type its displayed eight-character confirmation before permanent deletion. The archive contains indexed files and any saved handoff, not service credentials or runtime handles. Treat the downloaded data as private; the archive is not a one-click restore format.
- **Activity:** inspect the current actor's events or export a page after approval. Event data is restricted to fixed categories, states, timestamps, random receipts and optional own save IDs. No paths, prompts, source, transcripts, recipient IDs, model output or browser file names are added to the audit log. “Approved” means approval was submitted, not that the operation succeeded. “Prepared” cannot certify a browser completed a download. A finished experiment is not proof a test passed. Client-side export controls guard the app's download actions, not copying content already rendered to an authorized browser.

## Retention and failure semantics

New governed saves default to **24 hours**. Available windows are 1, 6, 24, 48 or 72 hours, never beyond the demo deadline. A changed setting does not migrate or shorten older saves. The expiry of a newly saved object is indexed before upload, so a failed publication still has a cleanup path. Listing and restoring check the access deadline without waiting for DynamoDB TTL. Restored cache handles cannot slide past that deadline. Legacy saves retain their demo deadline unless individually deleted.

The worker reads at most eight due tickets per pass, approximately once per minute, advancing past failed tickets before retrying. A manual request also attempts deletion immediately. A durable **queued** request may not yet have blocked access. **Pending** means the private save was tombstoned, access is blocked and physical deletion or the final receipt still needs confirmation. **Completed** means the private unversioned S3 object delete returned successfully and the completion marker was written. A replayed publication cannot overwrite a tombstone. A failed final audit append does not turn an already-committed action into a retry request; refresh the actual save status. A disabled or stopped worker cannot promise a cleanup time. Leave the worker enabled while tickets are outstanding.

Snapshots and receipts are different: minimal tombstones, audit events and policy metadata expire with the demo table. The deadline blocks hosted access; stack teardown and lifecycle cleanup are separate infrastructure operations. This is not proof of physical erasure of backups, service logs or other copies. Deleting one save does not remove independently imported source, another save, files already downloaded, open browser state, or separate walkthroughs. Revoke grants separately. This implementation assumes the demo's single process and unversioned private bucket; multiple replicas would require shared session invalidation.

## Verification boundary

Offline: `node --test server/tests/governance.test.js server/tests/hosted.test.js server/tests/hostedAcceptance.test.js server/tests/collaboration.test.js tests/liveClient.test.js` uses synthetic subjects, generated source and mock SDK transports. It includes two interrupted publications, recovery of the same notebook, actor isolation, revoke, retention and deletion receipts. No account or real object is needed.

For the production UI, run `npm run build` and then `node tests/browser/hosted.mjs`. This uses two isolated browser contexts, a reserved test origin, real loopback HTTP/WebSocket handlers and only in-memory data. It does not test Cognito, an AWS deployment or a real backup restore.

**Offline collaboration:** after a transport loss an editor can draft one move against visible ink for at most 30 seconds from the last successful access check. The layer then hides. A pending move stays only in the current tab until denied, discarded, the grant expires or the board closes. Reconnecting checks access and version before you can retry. If another editor already moved the mark, choose **Add mine separately** or **Keep server version**. Nothing is replayed automatically. Switching to ink-only sync keeps names and cursors off through reconnects; leave and explicitly rejoin to share a cursor again.

For the owner's later live check, use disposable invited accounts and a synthetic fixture. Confirm the viewer cannot save or run, the owner can narrow model access, and neither can read the other's saved data. Verify a short-window save becomes unavailable and shows its cleanup receipt. Only if intentionally approved, delete a disposable save in the UI, check that restore is denied and compare its receipt with the private bucket. Do not use real project data for this test.
