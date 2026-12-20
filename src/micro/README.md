# React Bits in Traceboard

The [public React Bits registry](https://reactbits.dev/r/registry.json) had 241 JavaScript and CSS entries at review time, including 51 in [Micro](https://www.reactbits.dev/c/micro). Traceboard uses 21 of those components and interaction patterns. Each supports a repository task or the winter artwork. The controls are adapted for this app, with local SVGs, CSS and Web Animations where the original uses animation libraries.

## Explore a repository

| Component | Where to try it |
| --- | --- |
| [Chapter Rail](https://www.reactbits.dev/micro/chapter-rail) | Open **Help**. Click or drag across the three chapters. Each chapter is also a keyboard button. |
| [Blur Text](https://www.reactbits.dev/text-animations/blur-text) | The welcome and sign-in headings enter word by word. Assistive technology reads the whole heading. |
| [Tilted Card](https://www.reactbits.dev/components/tilted-card) | Move over the illustrated tour card, import options or source preview with a mouse. Click the cable car to advance. |
| [Folder Float](https://www.reactbits.dev/micro/folder-float) | Open the repository picker and hover or focus **Choose folder** or **Choose ZIP**. |
| [Spring Check](https://www.reactbits.dev/micro/spring-check) | Include or exclude files before mapping a folder, or review excerpts in Handoff. Space toggles a focused checkbox. |
| [Glide Select](https://www.reactbits.dev/micro/glide-select) | Choose a search mode in Files, change the map view on narrow screens or pick a narration voice when available. Use arrows, Home, End and Enter. |
| [Swipe Row](https://www.reactbits.dev/micro/swipe-row) | Swipe a file left for **Ask** and **Copy path**. The chevron or left arrow key opens the same actions. Escape closes them. |
| [Warm Tooltip](https://www.reactbits.dev/micro/warm-tooltip) | Hover across the drawing and zoom tools or focus them with Tab. The label follows the current tool. |
| [Scrub Field](https://www.reactbits.dev/micro/scrub-field) | In a source file, drag the line number horizontally. Shift takes larger steps and Alt gives fine control. Release to jump, or type a number and press Enter. |

## Ask and review

| Component | Where to try it |
| --- | --- |
| [Agent Relay](https://www.reactbits.dev/micro/agent-relay) | Hover or focus the paths above Chat. **Show me where to start** runs a grounded walkthrough. Trace and Impact fill an editable draft. |
| [Prompt Bar](https://www.reactbits.dev/micro/prompt-bar) | Type `/` in Chat to choose a starting question. Shift+Enter inserts a new line. |
| [Mention Deck](https://www.reactbits.dev/micro/mention-deck) | Type `@` or click the mention button. Enter or Tab inserts a file from the current index. Quoted paths work for names with spaces. |
| [Fold Send](https://www.reactbits.dev/micro/fold-send) | The send icon folds during a request and flies on success. |
| [Status Mark](https://www.reactbits.dev/micro/status-mark) | Import and chat display the actual request state. Completed, stopped and failed responses have distinct marks and accessible labels. |
| [Source Stack](https://www.reactbits.dev/micro/source-stack) | Choose **Preview sources** under an answer. Page through cited lines and click a filename to open that location. |
| [Rewrite Diff](https://www.reactbits.dev/micro/rewrite-diff) | Open a file, select **Edit a copy**, make changes and choose **Review individual edits**. Accept, reject or undo each decision. Only **Update working copy** changes the draft. The repository stays untouched. |
| [Context Meter](https://www.reactbits.dev/micro/context-meter) | After exploring code, open **Handoff**. The dial measures selected source excerpts as UTF-8 JSON bytes against the app’s 15,500-byte source limit. Each file has its own segment. Report generation requires Bedrock. |
| [Signal Orb](https://www.reactbits.dev/micro/signal-orb) | Start a live voice session on a voice-enabled board. Session state drives an illustrative waveform. Mute pauses it. The orb makes no microphone requests of its own. |

## Adjust the workspace

| Component | Where to try it |
| --- | --- |
| [Pixel Snow](https://www.reactbits.dev/backgrounds/pixel-snow) | Snow drifts behind the map in five depth layers. It stops when the page is hidden. |
| [Wake Slider](https://www.reactbits.dev/micro/wake-slider) | Open the snowflake in the header. Drag or use arrow keys to adjust snowfall and the maximum height of the chat history. |
| [Squish Switch](https://www.reactbits.dev/micro/squish-switch) | Click or drag **Snowfall**, or press Space to toggle the effect. Display preferences stay on the device. |

The app follows the operating system’s reduced-motion preference. Fonts, artwork and UI components load locally. The design excludes glowing effects, blinking indicators and purely decorative interactions over the code.

See the [React Bits license](LICENSE.md), [DM Sans license](../art/DM-Sans-LICENSE.txt), [Manrope license](../art/Manrope-LICENSE.txt) and the [winter panorama prompt](../art/prompt.md). The panorama was made with the built-in image generator and encoded as WebP. The folded T mark, view icons and cable car scene are local SVG artwork.
