# Owner usage dashboard

The hosted app writes one structured `traceboard_activity_v1` line to the existing application log for each supported successful HTTP feature request. The separate owner dashboard reads those lines. The local app does not emit them, and this does not add a public reporting endpoint.

- An event has exactly four fields: schema tag (`metric`), allowlisted feature (`event`), verified Cognito subject or pseudonymous judge-session ID (`actor`), and UTC timestamp (`at`). It contains no email, IP address, token, repository name, code, prompt, answer, or model output.
- Cognito account creation or confirmation is separate from `account_signed_in`, which requires successful token verification and login. Judge sessions do not identify named judges. A private invite can move between people; browser or session counts are not a headcount.
- Successful workspace opens, repo imports, answered questions, generated handoffs, explained sketches, suggested patches, processed narration requests and accepted snapshot saves are counted. Reopens, retries that succeed, or cached feature responses can count again. A save means the app accepted publication, not that its asynchronous indexing has finished.
- Rejected, unavailable or interrupted responses, client-only gestures and live voice activity are not counted. These counters are neither AWS invocation counts nor billing or credit balances. Data starts when instrumentation is deployed and is limited to available log retention.
