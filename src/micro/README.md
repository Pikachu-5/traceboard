# React Bits in Traceboard

Traceboard reuses interaction patterns from the [React Bits Micro catalog](https://www.reactbits.dev/c/micro) and other [public React Bits components](https://www.reactbits.dev/). Each supports a repository task or the winter artwork. The controls are adapted for this app, with local SVGs, CSS and Web Animations where the original uses animation libraries.

## Sign in

| Component | Where to try it |
| --- | --- |
| [Blur Text](https://www.reactbits.dev/text-animations/blur-text) | The sign-in artwork's question comes into focus once. It starts visible and is static with reduced motion. |
| [Tilted Card](https://www.reactbits.dev/components/tilted-card) | A desktop-only, decorative file trace reacts gently to mouse movement. The form and judge link never tilt. |

## Explore a repository

| Component | Where to try it |
| --- | --- |
| [Chapter Rail](https://www.reactbits.dev/micro/chapter-rail) | Open **Tools → Quick tour**. Click or drag across the three chapters. Each chapter is also a keyboard button. |
| [Tilted Card](https://www.reactbits.dev/components/tilted-card) | Move over the illustrated tour card, import options or source preview with a mouse. Click the cable car to advance. |
| [Folder Float](https://www.reactbits.dev/micro/folder-float) | Open the repository picker and hover or focus **Choose folder** or **Choose ZIP**. |
| [Spring Check](https://www.reactbits.dev/micro/spring-check) | Include or exclude files before mapping a folder, or review excerpts in Handoff. Space toggles a focused checkbox. |
| [Glide Select](https://www.reactbits.dev/micro/glide-select) | Change the canvas view on desktop or phone, choose a search mode in Files, or pick a narration voice when available. Use arrows, Home, End and Enter. |
| [Swipe Row](https://www.reactbits.dev/micro/swipe-row) | Swipe a file left for **Ask** and **Copy path**. The chevron or left arrow key opens the same actions. Escape closes them. |
| [Warm Tooltip](https://www.reactbits.dev/micro/warm-tooltip) | Hover across Select, Draw, and Fit diagram or focus them with Tab. The label follows the current tool. |
| [Scrub Field](https://www.reactbits.dev/micro/scrub-field) | In a source file, drag the line number horizontally. Shift takes larger steps and Alt gives fine control. Release to jump, or type a number and press Enter. |

## Ask and review

| Component | Where to try it |
| --- | --- |
| [Agent Relay](https://www.reactbits.dev/micro/agent-relay) | **Show me where to start** runs a grounded walkthrough. Optional suggestions fill an editable draft without sending it. |
| [Prompt Bar](https://www.reactbits.dev/micro/prompt-bar) | Type `/` in Chat to choose a starting question. Shift+Enter inserts a new line. |
| [Mention Deck](https://www.reactbits.dev/micro/mention-deck) | Type `@` or click the mention button. Enter or Tab inserts a file from the current index. Quoted paths work for names with spaces. |
| [Fold Send](https://www.reactbits.dev/micro/fold-send) | The send icon folds during a request and flies on success. |
| [Status Mark](https://www.reactbits.dev/micro/status-mark) | Import and chat display the actual request state. Completed, stopped and failed responses have distinct marks and accessible labels. |
| [Source Stack](https://www.reactbits.dev/micro/source-stack) | Open the first citation directly. Use **View all sources** when additional citations are available; page through the previews or open the exact file and line. |
| [Rewrite Diff](https://www.reactbits.dev/micro/rewrite-diff) | Open a file, select **Edit a copy**, make changes and choose **Review individual edits**. Accept, reject or undo each decision. Only **Update working copy** changes the draft. The repository stays untouched. |
| [Context Meter](https://www.reactbits.dev/micro/context-meter) | After exploring code, open **Handoff**. The bar measures selected excerpts as UTF-8 JSON bytes against the 15,500-byte limit. Expand a file to review or exclude it. Report generation requires Bedrock. |
| [Signal Orb](https://www.reactbits.dev/micro/signal-orb) | Start a live voice session on a voice-enabled board. Session state drives an illustrative waveform. Mute pauses it. The orb makes no microphone requests of its own. |

## Adjust the workspace

| Component | Where to try it |
| --- | --- |
| [Pixel Snow](https://www.reactbits.dev/backgrounds/pixel-snow) | Snow drifts behind the map in five depth layers. It stops when the page is hidden. |
| [Wake Slider](https://www.reactbits.dev/micro/wake-slider) | Open display settings from the workspace tools. Drag or use arrow keys to adjust snowfall and the maximum height of the chat history. |
| [Squish Switch](https://www.reactbits.dev/micro/squish-switch) | Click or drag **Snowfall**, or press Space to toggle the effect. Display preferences stay on the device. |

The app follows the operating system’s reduced-motion preference. Fonts, artwork and UI components load locally. The design excludes glowing effects, blinking indicators and purely decorative interactions over the code.

See the [React Bits license](LICENSE.md), [DM Sans license](../art/DM-Sans-LICENSE.txt), [Manrope license](../art/Manrope-LICENSE.txt) and the [winter panorama prompt](../art/prompt.md). The panorama was made with the built-in image generator and encoded as WebP. The folded T mark, view icons and cable car scene are local SVG artwork.
