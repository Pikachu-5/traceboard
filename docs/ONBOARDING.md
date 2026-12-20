# First-visit guide

The welcome card opens below the loaded map and names the current repository. **Explore this repository** dismisses the guide and puts keyboard focus on the first Chat action when available. It does not send a message, call a model or reimport the repository.

**Take the tour**, the chapter rail and the cable car open the optional three-step walkthrough. From its last step, return to the current board or choose **Open a repo** for the picker. Opening the picker does not upload source, start voice, or call a model.

People can skip or press Escape from any automatic step. The **Help: quick
tour** button in the toolbar always replays it without resetting or claiming
the first-visit marker. Reduced-motion users get the same static illustrations
and controls. Tab stays inside the dialog, and closing returns focus.

## Once-only scope

- Local/anonymous: one automatic display per browser profile and app origin.
  An ordinary reload, Skip, Escape or manual replay does not show it again.
  Clearing browser data or entering a fresh profile/origin can show it again.
  If storage is blocked, the automatic prompt stays off and Help still works.
- Hosted: one automatic display per authenticated account within the backed
  deployment, including across tabs/devices. A conditional write stores only
  an actor-scoped marker with the stack’s normal expiry, not interaction
  history or analytics. Deleting the deployment/table also removes its marker.
  If the write cannot be confirmed, Traceboard suppresses automatic display;
  Help is independent of the store. This short request never blocks the app.
- `TRACEBOARD_GUIDE=0` suppresses the automatic offer (including claims), but
  Help continues to work. It is used in the returning-user regression suites.

## Local verification

Run `npm.cmd run build`, `node --test server/tests/welcome.test.js`, then
`node tests/browser/welcome-guide.mjs` and
`node tests/browser/welcome-guide.mjs --hosted`. The second browser case uses
production UI and the real route backed by in-memory Cognito and DynamoDB
mocks. No real account, cloud write, inference or deployment was exercised.

Design and state references: [Apple onboarding guidance](https://developer.apple.com/design/human-interface-guidelines/onboarding), [W3C modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), and [DynamoDB conditional writes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html).
