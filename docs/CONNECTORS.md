# Source connectors and branch updates

The default server needs no provider credentials. Traceboard resolves the requested ref once and indexes an immutable commit, not the moving branch. The resulting source, selected scope, connector and snapshot handle belong to the authenticated actor's bounded cache (or the single local actor). A repository cannot configure a connector, supply an API hostname or register a webhook.

## Import and review

Open the repository menu and paste one of these URL shapes. Keep access tokens and credentials out of the URL.

| Source | Accepted examples | How it is read |
| --- | --- | --- |
| Public GitHub | `owner/project`, `https://github.com/owner/project/tree/main`, `/commit/<sha>`, `/issues/7`, `/pull/7` | GitHub API, then a SHA-pinned codeload ZIP. Oversize scoped imports can fall back to the fixed GitHub tree/raw hosts and verify Git blob IDs. |
| Public GitLab.com | `https://gitlab.com/group/subgroup/project`, `/-/tree/main`, `/-/commit/<sha>` | Verify public project namespace and ID, resolve the commit, request its ZIP without LFS blobs. If unavailable or over the archive budget, use the pinned tree and verify eligible bytes against Git blob IDs (up to 24 tree pages and 80 blob reads). |
| Public Bitbucket Cloud | `https://bitbucket.org/workspace/project`, `/src/main`, `/commits/<sha>` | Verify public identity, resolve commit, read the pinned API tree. Stops after 24 pages or 96 supported files and labels partial inventory; follow only bounded opaque cursors on the same HTTPS API host and exact pinned directory; no arbitrary next links or object-store redirects. |
| Folder or ZIP | Choose folder for file-level review, or Choose ZIP for a single archive | ZIP uploads **the entire archive**, even excluded files. Remove secrets first. Limit 10 MB compressed. ZIP comments do not set a commit. Flat archives and a single outer wrapper are supported. No extraction to disk. |

Append the example suffix to the appropriate project URL. For ambiguous slash-containing refs use a commit URL and a separate repository-relative subfolder. Public Git hosts are fixed, HTTPS-only; no enterprise hostnames, URL credentials, query strings, custom ports or provider redirects. An unavailable provider, rate limit or required redirect may require importing a local folder instead. Source snapshots do not execute package scripts, source code or Git hooks.

Text budget: 1,500 files, 8 MB total, 180 KB per file. Remote archives are limited to 25 MB and 25,000 ZIP entries. Generated, hidden, binary and link files are excluded; the ownership-file exception is limited to `.github/CODEOWNERS`, `CODEOWNERS` and `docs/CODEOWNERS`. This filtering is **not** secret detection. Inspect the source and coverage notices before granting model or export consent.

## Hosted integrations (both disabled by default)

No integration below is provisioned or registered by an import. An operator must first approve the external integration and configure its own account. Hosted setup uses pre-existing same-region Secrets Manager secret ARNs, not secret values in stack parameters. The parameters default to `off`. Never commit secrets, print them in logs or send them in browser requests. Keep each JSON **field** a string, including a serialized JSON array for the mapping field. Replace the examples with authorized IDs; account identity is the authenticated Cognito `sub`, not an email address.

### Private GitHub App

1. A repository administrator installs a GitHub App with repository contents **read-only**, restricted to the selected private repository. Record its client ID, installation ID and numeric repository ID.
2. Supply `GitHubAppSecretArn` with fields `clientId`, `privateKey` (actual PEM with newlines) and `repositories`. The latter is an encoded array whose decoded form is:

   ```json
   [{"actor":"<cognito-sub>","name":"owner/project","repositoryId":123,"installationId":456}]
   ```

   They populate `TRACEBOARD_GITHUB_APP_CLIENT_ID`, `TRACEBOARD_GITHUB_APP_PRIVATE_KEY` and `TRACEBOARD_GITHUB_APP_REPOS`. Recreate the service task after secret rotation. Use the exact case of the full GitHub repository name.
3. Sign in as the mapped user. In the repository dialog choose the private installation option, then enter the repository, branch or commit URL. Specify folders separately. A grant for a different account, repository or installation is not substituted.

The server requests a short-lived token restricted to one repository and contents read, verifies the returned permissions, repository ID and name, then fetches SHA-pinned trees and Git blobs only from `api.github.com`. No credential is forwarded to an archive, raw source, browser or model. The token is revoked on completion or cancellation when GitHub is reachable; otherwise its short expiry applies. Up to 160 supported files can be read per import. Narrow large trees. Private App snapshots stay session-only: hosted saves, shared walkthroughs and live participation are blocked. Revoking provider access prevents new imports, not copies already read; sign out to clear the active session.

### Signed public GitHub pushes

1. Supply `GitHubWebhookSecretArn` with `key` (32-256 UTF-8 bytes of high-entropy secret material) and `routes` (a JSON string whose decoded array is shown below). These populate `TRACEBOARD_GITHUB_WEBHOOK_SECRET` and `TRACEBOARD_GITHUB_WEBHOOK_ROUTES`. A repository webhook **omits** `installationId`. A GitHub App webhook **includes** its exact numeric installation ID.

   ```json
   [{"actor":"<cognito-sub>","name":"owner/project","repositoryId":123,"branch":"main"}]
   ```

2. Only after deliberate administrator approval, configure GitHub to deliver push events as `application/json` to `https://<configured-cloudfront-host>/hooks/github` with the same secret and TLS verification. A test ping is acknowledged without importing anything. A local server, unknown host, absent secret, malformed route configuration or unsigned request cannot start sync.
3. Open the public repository on the approved branch, select **Watch [branch] for 30 minutes**, and review the exact branch and scope. One watch per actor is allowed. The Watch action checks the current state immediately. Later pushes only stage an update; use **Open [commit]** to switch. **Check now** reuses the same head-validation path. **Stop watching**, sign-out, expiry or server restart clears the in-memory lease and staged copy. No registration or client-side secret is required to stop watching.

The handler authenticates the original bytes with HMAC-SHA256, checks the signed repository push timestamp (five-minute window, one minute of forward skew), public repository ID, full name, exact branch and optional installation. Limit 512 KiB per push. Delivery-ID and body hashes are claimed together in the hosted table with a ten-minute TTL. Expired records may remain until DynamoDB removes them. No body or source enters that partition. The storage claim fails closed. A 202 acknowledges receipt, not successful indexing.

Push URLs and commit claims are never fetched directly. Traceboard resolves the authorized current branch, imports by SHA and checks the head again before staging. It rechecks the active access policy and head before opening. Out-of-order pushes are hints, not timeline entries. Coalesced checks are limited to three starts per minute per watch. Up to eight watches share a 32 MiB candidate budget. The active board is never evicted by background staging. Watch and candidate state are process-local, not a durable queue; after an outage, re-enroll or use **Check now**. There is no polling of the upstream provider while idle. No auto-narration, publishing, deployment or repository write occurs.

## Verification boundaries

`node --test server/tests/connectors.test.js server/tests/githubSync.test.js server/tests/import.test.js` uses in-memory ZIPs, synthetic signatures, fake clocks, mocked provider responses and simulated storage only. For a later authorized live test, confirm the visible SHA against the provider; inspect provider-specific source links; try an unmapped user; push two changes, redeliver the older event, and verify the newest head is staged without switching boards. Stop the watch, then confirm further pushes do not trigger a read. Basic read-only public imports passed on the demo repositories in [local acceptance](ACCEPTANCE.md); real installation permissions, signed delivery, and hosted secret injection still require a manual check.

Protocol references: [GitLab projects](https://docs.gitlab.com/api/projects/), [commits](https://docs.gitlab.com/api/commits/), [repository archives](https://docs.gitlab.com/api/repositories/), [Bitbucket source listings](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-source/), [GitHub installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app), [webhook verification](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [transaction permissions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html).
