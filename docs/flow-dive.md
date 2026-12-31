# Flow Dive on Windows

Flow Dive turns a signed instruction into a tool request using OpenAI GPT-5.4. The model chooses the action and invents the pen strokes for each drawing. Windows handles the camera, finds real controls, checks permissions and performs approved actions. A missing model, a lost connection or an invalid action leaves the desktop unchanged.

## Try it

In the Windows editor, **Flow Dive** opens beside **Dictation** and **Support form** as a tab. Finish signing or close your preview before switching. Select the previous tab to get back to your draft or form. Opening the tab alone leaves the camera off. The shortcuts below are defaults. Change them in **Settings & privacy → Shortcuts**.

1. Open SignFlow and finish the tour. Click Nova, the floating butterfly, or use **Ctrl + Alt + Space**. You can also select **Flow Dive → Sign a command** in the editor. The app needs live signing and camera shortcuts enabled.
2. Wait for **Sign now**, then sign. Click Nova again, use ✓ or repeat the shortcut to finish. The camera stops. Escape cancels. A submitted model request can still count toward the allowance.
3. Read the caption beside Nova. A simple app launch can happen immediately. For a click, search, uncertain translation or follow-up using recent context, review the proposed action in the bar. Choose **Run** or cancel. Editing the instruction requires a new model request and a fresh review.
4. Drag Nova wherever you like. On Windows, choose **×** to close Nova and cancel a pending command. The Flow Dive shortcut brings Nova back. Right-click to hide Nova between commands. Restore idle display in **Settings & privacy → Flow Dive → Show Nova on the desktop**. Change the shortcut in **Settings & privacy → Shortcuts**. The idle butterfly uses no camera or model calls. **Double Caps Lock** starts ordinary dictation when no bar is active. Dictating an instruction never runs it.

| Try signing | Expected behavior |
| --- | --- |
| “Go to Chrome, open Gmail.” | Open the Gmail inbox in installed Chrome, using the browser’s existing profile. The website may ask you to sign in. |
| “Open Calendar there.” | The model can refer to the previous site and browser for one minute. Check the resolved browser before running. |
| “Find beginning ASL lessons on YouTube.” | Review the search before any words go to YouTube. Alternatively choose **Flow Dive → Search**, select a service and sign just the query. |
| “Circle the Close button in this window.” | Draw a red circle or arrow around a unique, visible control in the foreground window. If the model asks which app you mean, try the exact button label. The window stays open. |
| “Click Settings.” | Show the matching button first. Choose **Run** or press **Ctrl + Alt + Enter** when shown. SignFlow rechecks the same window, process, control, location and visibility. Invoke the button once if those checks pass. |
| “Draw an engine.” | Animate the model’s original line segments on a click-through surface. Escape dismisses the overlay. Illustrations can contain mistakes. |
| “What does a carburetor do?” | Display the model’s short answer beside the mascot. |

The examples illustrate intentions. They are not stored phrase mappings. Sign-Speak can misunderstand a sign, and OpenAI can misinterpret an accurate translation. Check the result before taking further action.

Nova’s wings move together in a nod to the [ASL sign for butterfly](https://www.lifeprint.com/asl101/pages-signs/b/butterfly.htm). Captions and status indicators stay visible with reduced motion or sound turned off.

## Capabilities and limits

- The model can request up to three destinations. The Windows adapter resolves five browsers, five local apps and common web destinations. See [the tool catalog](../apps/desktop/dive.cjs). No model text goes to a shell, executable path or arbitrary URL. A receipt confirms the handoff to Windows. It cannot confirm page load or account state.
- The model can locate a named control. Windows UI Automation must expose an unambiguous accessible name and bounds. Hidden, custom-drawn, differently localized or duplicate controls may fail. Keep the intended app in front. Coordinates are local, and the overlay does not intercept clicks.
- Invocations are limited to ordinary visible buttons named Help, Settings, Preferences, Back, Forward, Next page, Previous page, Zoom in, Zoom out, View, Menu or More options. Labels alone do not establish what a third-party app will do. Check the highlighted target. No blind mouse injection, file operations, message sending or unattended workflows.
- Sketches use arrays of bounded points on a 600 × 400 canvas. The renderer creates the paths. It never runs model-provided JavaScript, HTML or SVG markup.
- The mascot shares the signing bar’s dismissal time for receipts and errors. A decision requiring your input remains available. The app respects reduced motion. Disabling camera shortcuts also hides the mascot.
- Flow Dive never reads the contents of the screen into a model. It does not continuously observe apps or operate them in an open-ended loop. It cannot answer questions about unseen page contents, infer a recipient from an inbox, or reproduce Skydive’s complete video-editing workflow.

## Who receives what

Sign-Speak receives signing video under the same terms as dictation. Only in Flow Dive, the desktop sends the final, typed or edited text, command/search mode and optional recent site/browser names through the shared Cloudflare service to OpenAI. The model request uses `store: false`. Provider retention policies still apply. This feature does not send microphone audio, screenshots, local control names found by Windows or accessibility trees. An approved web search shares the visible query with the selected site.

The [owner updater](shared-signing.md#connect-flow-dive) enables the model once for connected installations. The shared endpoint is anonymous. Server-side quotas constrain use. No desktop installer contains either provider key.

## Lessons from Skydive

In *Introducing Skydive*, the presenters switch takes in the editor (0:09–0:34), show a selection tool with an arrow (0:54–0:58), then ask for Photo Booth and captions while signing (1:12–1:45). The final sequence directs a rough cut and adds names in the editor (1:58–2:35). The signing segment is a captioning demonstration. It does not establish general ASL command accuracy.

In *Meet Skydive in ChatGPT*, a calendar request becomes a rescheduling task (0:07–0:18). The user follows an email link, inspects a hiking route and refers back to its elevation chart when composing a reply (0:47–1:31). Later he changes a shader iteratively and requests a two-by-two layout (1:34–1:58). This motivated visible progress, short follow-ups, cancellation and a separate consent step for actions that affect another app.

**What OpenAI describes.** [Meet Skydive](https://openai.com/index/meet-skydive/) describes continuous desktop video during actions, streaming audio tokens, text and drawing overlays and user interruption. Its reaction-time benchmark measures seeing a change and clicking. It cannot predict ASL transcription time. The [system card, sections 10.1 and 10.4](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive) identifies GPT-6.1 Terra and describes synchronous checks, with fast probes escalating flagged actions to a reasoning system. The [user guide](https://developers.openai.com/codex/features/skydive/) documents controls and stopping behavior.

**Independent reporting.** [MacStories](https://www.macstories.net/stories/openais-skydive-redefines-computer-use-again/) describes a demonstration with the team and the foreground cursor. [TechCrunch](https://techcrunch.com/2026/12/14/openais-skydive-offers-high-speed-voice-controlled-computer-use/) reports the engineering work across model, network and client. [Platformer](https://www.platformer.news/openais-skydive-feels-like-the-future/) describes overlays and variation in perceived speed.

**Technical hypotheses.** [Folkbench study 08](https://folkbench.com/en/research/openai-skydive-realtime-cua-architecture) reports macOS client evidence of WebRTC/H.264, capture timestamps, display changes and incremental accessibility-tree updates. These observations do not establish how the server uses those updates, what inference hardware runs it, or how the model encodes video. [DeskDive](https://github.com/lymvista/DeskDive/blob/main/docs/architecture.md) and [Opensky](https://github.com/saadkamal/opensky/blob/main/docs/commands.md) are independent designs. Their separation of model requests, local capabilities and visible controls informed this implementation.

**SignFlow’s design.** Only the final signed instruction after an explicit finish reaches the model. Waiting avoids acting on a partial translation that could still change meaning. The main process validates a structured proposal and issues a single-use ID scoped to that bar. A new instruction supersedes the last one. Escape invalidates pending work. Control activation rechecks the local snapshot. A new session never inherits a pending command. No second offline interpreter takes over if the model fails.

## Verification

Run `npm run check` and `npm run test:packaged-camera` for isolated checks. Hosted Windows tests separately verify the native locator, foreground invocation, the actual mascot and a Chrome launch in an isolated profile. Normal builds use simulated model responses. Private live evaluations are separate, capped runs. Tests of typed instructions establish model behavior only. Tests of genuine signed queries check the ASL pipeline. Neither guarantees that every person signing every example will receive the same interpretation.
