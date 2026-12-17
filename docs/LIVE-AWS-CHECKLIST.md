# Traceboard live AWS acceptance checklist

Record results separately for each deployment. A local smoke test alone cannot establish hosted access.
Use a disposable synthetic repository with no real keys, customer data or private code.
See [local acceptance results](ACCEPTANCE.md) and the separate [human-review packet](HUMAN-REVIEW.md).

## Optional local browser integration

After building the app, run `node tests/live-bedrock.mjs --approve-synthetic-turn` with authorized local SDK credentials and Edge installed. This opt-in check sends a single paid US Ergo turn using two temporary synthetic files, verifies a Strands plan reaches the browser and exercises Undo. It does not use the open repository as input. The offline suites never run it.

## Before going live

- Run `npm test`, the production build and the browser workflow. Verify Bedrock
  and hosted mode default to off locally.
- Follow the [private deployment notes](../infra/README.md) for the pinned ECR
  image, CDK assets, project region and cloud resources. Do not substitute a
  floating image tag or upload the synthesized template alone.
- Review the $15 account-wide budget alerts, the UTC teardown time at +72 hours,
  and the deletion role. A budget alert is not a spending cap. Stop if an
  account gate blocks a service; do not change plans to get past it.
- Deploy with Bedrock disabled first. Verify private API denial, invited login
  and no self-registration. Then enable Bedrock deliberately and check models
  with the **deployed task role**; console access is not task-role access.
- Keep experiments disabled in hosted mode unless a separate runner passes
  isolation review. Never run imported code in the app container or expose
  deployment credentials to it.

## Synthetic end-to-end run

1. Import a public fixture by commit or a small local folder. Ask for a request
   walkthrough. Review excerpts before sending them to Ergo. Verify output
   citations and actions refer to real files and lines; denial or an ungrounded
   answer is not a pass.
2. Follow a path, switch views and compare an alternative. Draw and pin
   something before running an AI plan. Stop it, undo its actions, and confirm
   your edits remain.
3. Approve a synthetic sketch sent to Nova Lite, then correct its selection.
   Start the mic, ask Nova Sonic a question and interrupt with a new one. Verify
   captions and mic release after closing the panel or losing the network.
   Test through deployed HTTPS and WebSocket, not only localhost.
4. Draft a fixture patch, inspect the diff, tests and rollback. Confirm hosted
   mode cannot claim a verified run without a qualified runner. A local
   experiment is a separate opt-in.
5. Save and reopen, then replay without a model request. Check with two invited
   accounts: private saves cannot cross users; require an explicitly granted
   identity for shared replay. Test wrong revision and revocation. An exported
   copy is not revocable.
6. Check CloudWatch without dumping request bodies, monitor usage, expire the
   service, and verify cleanup of stack, its ECR demo artifact and demo-only
   assets. Do not delete shared bootstrap resources.

Record pass, fail or blocked for each step. Measure before making any latency
claims. Targets: useful map ≤15 s p95; drawing ≤16 ms p95; selection ≤50 ms p95;
interruption ≤150 ms p95; meaningful voice ≤2 s p95; grounded answer ≤5 s p95.
