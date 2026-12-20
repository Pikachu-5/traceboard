---
version: alpha
name: "Traceboard"
description: "A winter field notebook for finding your bearings in an unfamiliar codebase."
colors:
  background: "#191422"
  surface: "#261F32"
  body-text: "#FFF5E8"
  muted-text: "#CABECA"
  primary: "#FFB37B"
  focus: "#FFBD86"
  source-background: "#1E1E1E"
  source-highlight: "#273342"
typography:
  sans:
    fontFamily: "DM Sans, system-ui, sans-serif"
  display:
    fontFamily: "Manrope, DM Sans, sans-serif"
  mono:
    fontFamily: "Cascadia Mono, Consolas, monospace"
rounded:
  control: "7px"
  tool-shelf: "10px"
components:
  button: {}
  dialog: {}
  source-peek: {}
  prompt: {}
---

# Traceboard design

## Direction

Think of an annotated map on a desk at dusk. The work, not the scenery, is the subject: a newcomer opens a repository, follows a real path, asks a question, and leaves a cited handoff. The winter setting belongs in the artwork. The app should not resemble a generic chat, GitHub analytics dashboard, or a catalogue of feature cards.

The signed-out entry can introduce the product. Once a repository is open, use the product register: one clear next action, plain language, and tools present where they are needed. A helper must not pretend the user has progress to resume or that Bedrock is active when it is not.

## Color, type and surfaces

Runtime CSS is canonical. The frontmatter mirrors stable roles, not a generated theme: `src/style.css` owns the shared sheet, paper, text, focus, action and type tokens. `src/source-editor.css` owns the neutral VS Code-style code palette. Entry and workspace style sheets compose those roles. Check contrast on the actual layered surface, not just on a color token alone.

Use warm text on the plum surfaces, and reserve the amber fill for the next action. Keep selected lines and focus identifiable by a gutter, outline, or label as well as color. Use Manrope for titles, DM Sans for controls and prose, and monospace for paths, line numbers and code. A clear label or whitespace beats decorative bullets and repeated metadata.

## Layout, overlays and motion

On desktop, let the whiteboard remain in view as the user reads source or asks a question. On phones, let the primary task stack rather than squeezing desktop columns together. Contain long source lines inside the code pane and keep the numbered gutter pinned. Keep ordinary controls visible at narrow widths and test with the keyboard; Escape and focus return should follow the existing overlay conventions.

Soften artwork with tonal layering and fade; do not blur the diagram, source, ink, labels or controls. Use opaque-enough reading surfaces rather than stacking expensive backdrop filters. Motion should describe a transition, not run while someone reads. Honor reduced motion and keep static controls equivalent.

## Component decisions

- Entry: Keep the judge-code link immediately below Sign in. Signed-out editorial text can use a short, readable reveal; only a decorative desktop file trace tilts. Keep the form static and do not change private access behavior for presentation.
- Whiteboard and prompt: present a natural first question and keep source-backed context discoverable. Do not repeat the same path in the header, panel and placeholder. Preserve status, error recovery and direct access to actual citations. Keep asking, opening files and drawing easy to find. Put occasional actions behind a named disclosure with keyboard access and a reliable focus return; do not rely on icon recognition or typed commands alone. Use one view picker for mutually exclusive map modes. Separate the masthead from the board with a thin rule; avoid a persistent scope badge on the canvas.
- Source peek: one file heading, at most eight real lines, one current-line indicator, and an explicit full-file action. Keep broader tools in the full view.
- Handoff: present included evidence and review actions clearly. A generated report remains a draft, not a message sent to someone or an edit to the repo.

See [the first-hour workflow](docs/FIRST-HOUR.md), [the guide contract](docs/ONBOARDING.md), and [judge access](docs/JUDGE-ACCESS.md) for behavior and permission boundaries.
