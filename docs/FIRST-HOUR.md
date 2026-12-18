# First hour in an unfamiliar repository

Traceboard starts with the question a new contributor can actually ask: **Where do I start?** It selects context from the current index, not from a built-in sample answer. The contributor can ask a different question, point at a file or connection, or mark a part of the board. A grounded model response can direct the view, annotate or draw on the canvas, or ask for clarification. A user can interrupt or leave the suggested path without losing their own ink.

The product distinguishes three things:

- **Source evidence** is a line from this indexed revision.
- **Learned notes** are source-backed summaries, not verified runtime behavior or confirmed engineering decisions. They are private by default and bound to the repository plus its exact revision. Locally they are kept in the same browser and can be cleared or turned off. In a hosted workspace, explicitly enable account memory in the Memory panel before facts are retained. Hosted notes expire in three days or at deployment expiry, whichever comes first. Private GitHub App imports and deployments with governed retention stay session-only.
- **Handoff** is a Bedrock-written report from the discussion and the evidence reviewed for that request. It is a draft, never an automatic message or source edit. The preview stays in the tab; use Download handoff to keep a copy.

The local preview uses the source index when Bedrock is not configured. It does not fabricate an AI report. The browser and runtime tests can exercise model output with a simulated transport without calling AWS. Live configuration, billing, and availability must be verified separately.
