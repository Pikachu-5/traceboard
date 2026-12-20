# Judge portal delivery

This is a separate, read-only HTTPS CloudFront distribution in the existing
`TraceboardDemo` stack. It shares the existing private VPC origin and Fargate
task, not the owner's laptop or analytics dashboard. No new S3 bucket, IAM role,
state machine, scheduler, domain purchase, or long-running compute is needed.
Do not set another CloudFront distribution as the origin: [stacked distributions
return 403](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/http-403-permission-denied.html).
AWS [supports sharing one VPC origin](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html).

Only GET/HEAD for the four bundled assets (including `/` and `/index.html` for
the same document) are served on the portal host. All other paths terminate
there, never in the app. The browser sends its credential-free issuance request
to the main app with a specific allowed Origin. Browsing the portal alone does
not mint a link or invoke a model. The same stack expiry governs both hosts,
with a server-side fail-closed expiry as backup.

For a new stack, `infra/stack.mjs` synthesizes both distributions. During an
existing deployment, export the **current live template** and preserve its
parameters, stack service role, outputs, and release-only settings. Apply
`node judge-portal/infra/template.mjs live-template.json proposed-template.json`
to a new file, then use the established release process and reviewed image.
The transform adds one distribution, one ECS container environment variable,
and the `JudgePortalOrigin` output. Do not replace the running stack using an
unrelated synthesized template. The expected change set is the new distribution,
the image/environment task definition replacement, and an in-place ECS rollout.
Stop on other changes. No separate cleanup job is necessary. Incremental
traffic incurs standard CloudFront request/data-transfer charges; issuance also
uses the existing app and database. No model usage is included in a GET.

Run `node --test judge-portal/infra/portal.test.mjs` from repository root.
After deployment, verify both hosts and the actual personal-link flow, and read
the live portal URL from the stack output. The base portal URL is safe to
publish; a generated personal link is not.
