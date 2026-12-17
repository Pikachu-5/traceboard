# Traceboard voice and sketch

## Local verification (no AWS)

Run `node --test tests/voice-sketch.test.js server/tests/models.test.js`, then
`node tests/browser/voice.mjs`. On Windows the browser test uses headless Edge
by default; set `TRACEBOARD_BROWSER=chrome` to use Chrome. It builds into a
temporary directory, uses a two-file fixture, supplies a silent synthetic mic
and intercepts all Bedrock client sends. A pass checks the browser worklet,
local WebSocket, captions, interruption, release, opted-in model plan and
sketch correction. It does **not** verify microphone quality, measured user
latency, AWS permissions, pricing or response quality.

## Typed lessons

Draw around a node, check the selected file and enter a question. The first
review shows the exact source excerpts. Choose the single send button for
one request or **Enable AI & ask** to authorize future typed questions for
the open repository. Each can send up to six fresh excerpts and their links
to US Bedrock. Decision notes still require individual selection. Review
again to exclude excerpts from one turn. Revoke access to restore the prompt.

Choose a **Lesson voice** and toggle **Narrate** before submitting a
question. Olivia is the default when Polly is enabled. Change voices during
playback to restart the current cue. Only the spoken caption goes to Amazon
Polly in Sydney. It can include filenames and short code fragments. The
browser caches up to 12 clips in memory for the board. **Device voice**
uses an installed speech voice and makes no Polly request. If speech fails,
the captions remain visible.

For a local server, enable both TRACEBOARD_BEDROCK=1 and TRACEBOARD_POLLY=1
with an identity allowed to synthesize speech in Sydney. The server accepts
only captions from an authenticated user's own pinned lesson for up to 30
minutes and reserves up to 20,000 characters per process, including failed
attempts. A restart resets this allowance. The lesson voice setting does
not affect live microphone conversations. Starting the mic stops the typed tour. Voice, interpretation
of ink images and patches have their own send controls.

## How to use the connected version

1. Use HTTPS or localhost. In a Bedrock-enabled workspace, select a file
   and open **Trace → Talk through this excerpt**, or use the mic shortcut.
   The shortcut opens review; it does not grant mic access. Only add other
   excerpts if needed. Verify file names and contents before starting.
2. Start voice and confirm the paid data transfer. Ask “Show me how this
   request flows.” Sonic receives audio and the reviewed source; it answers
   from this context, not from arbitrary files that happen to be open later.
   The review preselects up to three paid Ergo
   plans if available. Uncheck the option for indexed tracing. Review the
   selected files before starting. When typed AI is enabled, nearby excerpts
   are preselected too. Start with the circled file and say “What does this
   do?” Name another file if you change focus during the session. After
   three paid plans, navigation uses the
   source index. Model output never starts a new model call on its own.
3. Speak over a response, press **Interrupt**, or pause the canvas. Queued
   audio and stale work are discarded. **Resume trace** reissues the saved
   question against the indexed anchor, without a paid model call. The
   first validated plan waits for the first playable speech packet for that
   turn, or 1.2 seconds for text fallback. This is turn-level synchronization,
   not word alignment. The spoken answer and visual plan are independent
   interpretations; check their source evidence.
4. Selecting new files redirects the local trace. Stop and review again to
   send new content to Sonic. Mute suppresses the input but does not stop
   billing or playback. Closing Trace, hiding the page or pressing **Stop
   voice** releases the mic. No automatic reconnect. The last complete
   user/assistant caption pair can optionally be reviewed and sent when
   restarting. Traceboard does not store raw mic audio. Recent captions
   remain in memory; a caption can be explicitly reviewed as a note.
   As with typed traces, the current investigation can enter a saved handoff.
5. Draw around a file or arrow. **Interpret ink** previews the latest
   gesture and nearby numbered boxes; names and other ink are optional.
   Review the preview before sending to Nova 2 Lite. Correct the suggested
   target and interpretation, then **Trace selection**. A manual correction
   can run on the index without the paid sketch call. No automatic focus
   or edits follow an ambiguous response.

## Boundaries and manual AWS checks

The server verifies the WebSocket origin and user, then checks the snapshot,
revision and exact reviewed text before opening a stream. Each server allows
one concurrent stream, three starts per hour, and by default 18 starts over
its lifetime (`TRACEBOARD_VOICE_SESSIONS=0` refuses starts). A session ends at
180 seconds, the PCM byte limit, or a reported 48,000 total tokens. Closing
may take two more seconds to drain. Limits are per process, reset on restart,
and are not an AWS billing cap. Provider-reported totals include speech and
text tokens; use the applicable pricing for each, not a single text rate.

For live sign-off, check the deployed HTTPS origin and /voice WebSocket
through CloudFront, billing guardrails, denied microphone, an actual
barge-in, a focus change, a revoked login on reconnect, and a stale snapshot.
Use a synthetic fixture, not private source. Confirm 16 kHz mono input,
24 kHz playback and role-attributed final captions from the deployed task
role. See the [AWS checklist](LIVE-AWS-CHECKLIST.md).

Protocol references: [Sonic input](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-input-events.html),
[output](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-output-events.html),
[barge-in](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-barge-in.html)
and [Nova 2.5 Sonic availability](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-5-sonic.html).
