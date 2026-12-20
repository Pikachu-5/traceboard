# Judge access

The public CloudFront judge portal creates a personal, single-use demo link in
one click. There is no sign-up or shared code. An unclaimed public link expires
after one hour or at the event cutoff, whichever is earlier. Use the same browser
to return after claiming it. The owner's local dashboard marks links issued by
the portal and shows anonymous activity; it does not identify a visitor by name.

## Private fallback

Open the private invitation and choose **Open workspace**, or select **Copy code**
and paste it on the judge sign-in page. Opening the link alone leaves it unused.
The first successful claim starts a session in that browser. Return to the site
in the same browser to continue. Signing out or clearing cookies ends that access.
Anyone with the link or code can claim it first, so deliver it privately.

The app clears the invitation fragment from the address bar and sends the code
only in same-origin POST bodies. The judge claim page does not issue credentials by itself.
The old shared code no longer admits new guests. Earlier sessions retain their
limits and can be stopped separately.

Guests can explore the actual bundled Traceboard repository, inspect source
and investigate, mark the canvas, and use approved Bedrock turns (including
cited handoffs, sketches and read-only patch suggestions). They do not receive
Cognito credentials or access to an owner's workspace, saved data, private
imports, sharing, code execution, live voice or Polly. The HTTP guest allowlist
is closed by default. WebSockets continue to use only the existing Cognito
principal. Disabled, expired, unknown and governed deployments do not admit
judges. Normal account sign-in is unchanged.

## Operator setup

Use the intended stack's existing DynamoDB workspace table. No separate ledger
or expanded application task role is required. Explicitly seed exactly one item at
`pk=judge-access#v1`, `sk=pass`. The application will never create this item.
Use a conditional create (`attribute_not_exists(pk)`) and never unconditionally
overwrite a live control row. Retain the legacy `codeHash` field as a write
condition. On a new installation use a random 64-character hex string.
Never log an invitation, its raw code or a browser cookie.

| Attribute | DynamoDB type | Initial value |
| --- | --- | --- |
| codeHash | S | Legacy write guard |
| invites | L | Empty list, also the default if absent |
| expires | N | Absolute Unix epoch seconds, no later than app expiry |
| version, used | N | 0, 0 |
| usageDay | S | Today's date in India, YYYY-MM-DD |
| seatLimit | N | 24 total browser seats (or a smaller explicit limit) |
| callLimit | N | 50 per IST calendar day (or a smaller explicit limit) |
| perSeatLimit | N | 15 over the whole seat lifetime (or a smaller explicit limit) |
| seats | L | Empty list |

The private owner console creates a fresh 32-byte random code and encodes it
as unpadded base64url. Each invitation stores a UUID, the SHA-256 digest of
the encoded code, creation and expiry times, open count and last open time.
It expires after seven days or at event close, whichever comes first. Claiming
removes the digest and adds the claim time and session ID in the same conditional
write that allocates the seat. Every edit checks and increments `version`.

**Pause links** sets `paused` to block public issuance and new claims. **Resume links** removes
that field. **Stop** removes the invitation digest and revokes its linked
seat. Active sessions can outlast their invitation's claim window. Setting
`disabled=true` and incrementing `version` blocks the entire judge ledger.
The app independently enforces expiry even before DynamoDB removes an item.
Revocation cannot cancel an already submitted provider call. Non-metered reads
can use an authorization cache for up to 1.5 seconds; each admission and model
reservation uses a fresh, strongly consistent read and conditional write.

The hosted site counts successful page loads with a random three-day browser
cookie. CloudWatch retains pseudonymous events for 72 hours. Counts can include
bots and repeat visitors. The invitation ledger tracks opens separately until
event expiry. It contains no names, IP addresses, prompts or repository contents.

The daily allowance resets at midnight IST (18:30 UTC), while seat counts
never reset at midnight or logout. A lost browser cookie or manual logout
requires another unused seat to re-enter. Distinct browsers cannot access
each other's source handles. All judge model calls reserve **before** the SDK
send; the Bedrock client is single-attempt, with no retries. Validation errors
and idempotent result reuse do not reserve a call. Failed sends, timeouts and
ambiguous responses may consume an allowance. This is a bound on admitted
Bedrock calls, not a dollar cap or a statement about AWS billing dates.
If the store is unavailable, no new seat or metered call is granted.
