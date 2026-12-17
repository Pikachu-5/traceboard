# Traceboard remaining-roadmap handoff

Implementation notes, not a live verification report. AWS, the deployed mic,
signed webhooks, real provider access for the new connectors, and hosted
multi-user behavior still require your manual acceptance pass. Do not enable
a paid or externally reachable feature without reviewing its scope.

| Area | Implemented | Boundary |
| --- | --- | --- |
| Reasoning | Reviewed Ergo turns use the official Strands Graph for approval-bound planning and local reads. | One existing metered inference per approved turn. Sonic uses the Bedrock audio stream directly. |
| Experiments | Restricted integer-fixture worker, time/load/fault modes and before/after evidence; local Docker path still available. | Hosted worker is default off and separately qualified. No native guest code or dependency installation. |
| Collaboration | Named cursors, separate shared ink, revocable grants, versioned writes, and manual board sync. | Requires independently authorized identical source. Two participants on one active service task for cursor presence; shared ink is versioned and private to a single grant. The board protocol does not send source files. |
| Sources and sync | Pinned public connectors, bounded ZIP intake, actor-mapped private GitHub App, signed public GitHub push hints. | Watch leases are opt-in, in memory, and at most 30 minutes; duplicate receipts persist briefly for replay protection. No registration, queueing or replacement of an active workspace without a deliberate user action. |
| Insights | Declared owners, supplied churn and trace-derived hot paths, and a scoped revision shelf. | No automatic people inference or fabricated runtime samples. The local shelf is in memory, not a hosted history service. See [insights](INSIGHTS.md). |
| Controls and continuity | Actor-scoped audit/retention, scoped roles, deletion receipts, optional change cues and recall from reviewed notes. | New cues are quiet by default; no automatic model requests. Previously exported files cannot be revoked. |

## Optional deployment inputs

Start with the [local acceptance ledger](ACCEPTANCE.md), the [existing private stack](../infra/README.md), and the [live AWS checklist](LIVE-AWS-CHECKLIST.md).
Optional capabilities are staged with safe defaults:

- **Hosted fixtures:** [qualification and digest controls](EXPERIMENTS.md). Never
  turn on the worker just to claim the general-purpose runner has passed.
- **Governance:** `EnableGovernance=0` by default. For a controlled trial,
  confirm the actual Cognito subjects and use a compact `WorkspaceRoles`
  JSON map; unlisted users receive `WorkspaceFallbackRole` (viewer by default
  when enabled). Keep `AllowGovernedRuns=0` until reviewing who can approve
  an experiment, and verify both retention and a deletion receipt. See [governance controls](GOVERNANCE.md).
- **GitHub App and webhook:** `GitHubAppSecretArn` and
  `GitHubWebhookSecretArn` default to `off`. They take complete optional
  same-region Secrets Manager ARNs, never raw PEM, tokens or webhook secrets.
  Use separate JSON secrets. App keys: `clientId`, `privateKey`,
  `repositories`; webhook keys: `key`, `routes`. Each value is a
  string, including the JSON-encoded mapping arrays. `repositories` maps an
  exact Cognito subject `actor`, `name` (owner/repo), numeric
  `repositoryId` and numeric `installationId`. Webhook `routes` also
  include `branch`; only configured public push routes are accepted.
  See [connector setup and verification](CONNECTORS.md). Use the [ECS Secrets Manager injection format](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html).
  Configure only after reviewing permissions and the sender; never commit
  these values. A webhook receipt uses the underlying scoped DynamoDB
  item-write permissions described in [AWS's transaction IAM guide](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html).

## Manual acceptance order

1. Run the local build and lightweight preflight. Leave metered features off.
2. Validate two invited accounts on one synthetic fixture. Verify private reads,
   redacted sharing, named co-editing, stale retries, disconnect and revocation.
3. Independently check ZIP/connector revision pinning, an allowed public
   webhook event and a declined event. Keep old boards intact.
4. Qualify the default-off restricted worker on synthetic, no-secret fixtures.
   Compare returned values and measured fixture timings; do not report the
   numbers as production capacity.
5. Verify all three models from the deployed task role, including the physical
   mic and interruption. Then run `node tests/bench-scale.mjs` locally if
   useful. This loopback benchmark does not measure deployed/AWS performance.
6. Verify exact-actor audit visibility, retention, deletion and the existing
   72-hour stack teardown. Nothing here replaces review of live costs or limits.
