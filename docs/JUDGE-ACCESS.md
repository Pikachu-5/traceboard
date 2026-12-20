# Private judge access

The public judge button is not a credential. The private judge link contains a
random, single-event pass in its URL fragment. Redeeming the pass authorizes a
new independent browser seat. Reopening that link in the same browser reuses
the active seat. A seat is not a verified name or email. Treat the link as a
password and share it only with judges, never in a public README or video.

Guests can explore the actual bundled Traceboard repository, inspect source
and investigate, mark the canvas, and use approved Bedrock turns (including
cited handoffs, sketches and read-only patch suggestions). They do not receive
Cognito credentials or access to an owner's workspace, saved data, private
imports, sharing, code execution, live voice or Polly. The HTTP guest allowlist
is closed by default. WebSockets continue to use only the existing Cognito
principal. Disabled, expired, unknown and governed deployments do not admit
judges. Normal account sign-in is unchanged.

## Operator setup

Use the intended stack's existing DynamoDB workspace table. No new AWS service
or expanded task role is required. Explicitly seed exactly one item at
`pk=judge-access#v1`, `sk=pass`. The application will never create this item.
Use a conditional create (`attribute_not_exists(pk)`) and never unconditionally
overwrite a live control row. Generate 32 cryptographically random bytes
offline, encode as unpadded base64url (43 characters) and store the lowercase
SHA-256 hex digest of that **encoded ASCII string**, not the raw bytes.
Do not log the pass, the link or the opaque per-browser cookie.

| Attribute | DynamoDB type | Initial value |
| --- | --- | --- |
| codeHash | S | 64-character digest |
| expires | N | Absolute Unix epoch seconds, no later than app expiry |
| version, used | N | 0, 0 |
| usageDay | S | Today's date in India, YYYY-MM-DD |
| seatLimit | N | 24 total browser seats (or a smaller explicit limit) |
| callLimit | N | 50 per IST calendar day (or a smaller explicit limit) |
| perSeatLimit | N | 15 over the whole seat lifetime (or a smaller explicit limit) |
| seats | L | Empty list |

The app stores only pseudonymous seat identifiers, hashes of random session
cookies, revocation bits and aggregate counters here. It does not store questions,
repo content, model answers, names, IPs or emails in the ledger. The existing
table TTL is cleanup only; the application independently enforces expiry. Set
`disabled=true` and increment `version` atomically to revoke the event pass.
Revocation cannot cancel an already submitted provider call. Non-metered reads
can use an authorization cache for up to 1.5 seconds; each admission and model
reservation uses a fresh, strongly consistent read and conditional write.

The daily allowance resets at midnight IST (18:30 UTC), while seat counts
never reset at midnight or logout. A lost browser cookie or manual logout
requires another unused seat to re-enter. Distinct browsers cannot access
each other's source handles. All judge model calls reserve **before** the SDK
send; the Bedrock client is single-attempt, with no retries. Validation errors
and idempotent result reuse do not reserve a call. Failed sends, timeouts and
ambiguous responses may consume an allowance. This is a bound on admitted
Bedrock calls, not a dollar cap or a statement about AWS billing dates.
If the store is unavailable, no new seat or metered call is granted.
