# Flow Dive on Windows and Mac

See [Mac shortcuts, permissions and installation](macos.md) for the platform-specific steps. The following examples use Windows shortcuts.

Sign a request or search from the same **Ask Nova** screen. For computer control, Nova takes a screenshot of the active display, asks the model for the next step, performs it with the pointer and keyboard, and looks again. SignFlow supplies the OpenAI connection for screen control, signed follow-ups and the drawing and search overlays.

## A live conversation

With **Keep signing while Nova works** on (the default), signed Flow Dive is one continuous session. A panel shows the camera, the words being recognised and a short You/Nova transcript. Each time you pause, Nova either answers or starts working, then goes back to listening in the same panel. Sign “hi” and it says hello. Ask a general question and it answers without looking at the screen. Ask for something on the PC and it works while the camera stays on, so you can sign to change direction or stop. This is turn-based on Sign-Speak’s recognition: Nova responds when a sentence is finished, not while you are mid-sign. The session closes on Esc or ×, or after 150 seconds with no signing, because live recognition uses Sign-Speak credits. A request that starts with a plain action word such as open, click or type skips the conversation check and goes straight to the screen.

Drag the Nova panel by its title bar to move it, including to another display. The panel keeps that position as the conversation grows, within the available screen space. Moving the pointer while Nova is controlling it interrupts the task, so reposition the panel between requests.

While a task runs, the Windows pointer itself is drawn as Nova. It glides to each target and is the pointer that clicks, so there is one pointer on screen and it stays visible over Start and Search. Your own pointer returns when the task pauses or ends, when SignFlow quits and at the next start. Moving the mouse stops the task. The panel stays where it is and steps aside if Nova needs to click underneath it.

## Computer control and interruptions

1. Open **Flow Dive**. No API key or account setup is required in the app. Screen tasks require the [Nova service update](shared-signing.md#update-nova-on-the-existing-service) by the SignFlow owner.
2. Close private windows before starting a screen task. Click Nova or press **Ctrl + Alt + Space**. Sign a goal such as “Find the Bluetooth switch and show me whether it’s on.” Pause. When translated words stop changing for 1.8 seconds, Nova asks Sign-Speak to finish the sentence and acts on the final translation. You can finish sooner with ✓. Screen tasks automatically share the active display with OpenAI through SignFlow’s Cloudflare service.
3. **Keep signing while Nova works** defaults on under **Settings & privacy → Flow Dive**. During a screen task the camera stays active, including while an action awaits review. Sign naturally. “When you finish, open YouTube in Chrome” queues another goal. “Actually, open Calendar instead” replaces the plan. A request to wait or cancel ends it. The first provisional words alone never halt a task. OpenAI interprets completed requests with the active goal, recent actions and queued requests. Unclear or unrelated input leaves the plan unchanged. There is no required keyword.
4. The same camera connection supports successive requests. Live recognition consumes Sign-Speak credits. Choose **Turn off camera** in a review to stop signing for this task or disable the setting for future tasks. Typed commands and the dedicated Search mode do not use this follow-up listener.
5. Press **Esc** or choose **×** to cancel. Signing takes time to translate and the current task continues while a new request is being interpreted. Use Esc for an urgent stop. Actions already sent to Windows remain in effect.

“Open Settings” is handled like any other goal. Nova typically presses the Windows key, types the name and picks the result it sees. Nothing is launched from a fixed list, so the same path works for any installed app. Start and Search redraw their results while loading, so Nova identifies an unnamed row again right before clicking it.

When Windows refuses a step (no text field has focus, a control is protected, the screen changed) or the model asks for an unavailable key, Nova tells the model why and it tries another way. Three refusals in a row end the task.

Nova observes the display after each group of actions. It can navigate with the pointer and keyboard, select identifiable Windows settings and type in supported fields. Routine clicks, typing, navigation and requested reversible settings changes run automatically. Windows rechecks the target before acting.

Nova checks what an action will do. For example, pressing Enter in a text editor can start a new line, while pressing Enter in a chat can send the message. When Nova identifies a send, deletion, purchase or similar commitment, it asks before proceeding. Choose **Confirm** or use **Ctrl + Alt + Enter** when shown. That decision covers one action. Check the recipient, selected files or total on screen first. Choose **Cancel** or press **Esc** to stop. If Nova cannot establish the effect of an input, it stops. Windows controls and model decisions can be misleading, so supervise the task.

The current limits are four queued goals, 24 planning turns and 40 actions in a task including queued goals. The service answers each screenshot as a continuation of the model’s previous step, so a step is normally one model request. Plainly named controls run without a separate check. Unnamed controls, Start and Search results, and buttons such as OK, Save, Close or Install are checked against a fresh screenshot first. A queued goal begins only when the model reports completion of the preceding goal. Check the outcome yourself. Protected fields, elevated windows, unrecognized controls, unsupported keys and display changes can interrupt a task.

## Try it

In the Windows editor, **Flow Dive** is the tab beside **Dictation**. Finish signing or close your preview before switching. Select **Dictation** to return to your draft. Opening the tab alone leaves the camera off. The shortcuts below are defaults. Change them in **Settings & privacy → Shortcuts**.

1. Open SignFlow and finish the tour. Click Nova, the floating butterfly, or use **Ctrl + Alt + Space**. You can also select **Flow Dive → Sign a request** in the editor. The app needs live signing and camera shortcuts enabled.
2. Wait for **Sign now**, then sign. Pause to finish a command, or click Nova, use ✓ or repeat the shortcut. Escape cancels. A submitted model request can still count toward the allowance.
3. Watch Nova work. Respond to any consequential action with **Confirm** or **Cancel**. Shared service searches have a separate **Run** prompt before sending the query to the selected site.
4. Drag Nova wherever you like. On Windows, choose **×** to close Nova and cancel a pending command. The Flow Dive shortcut brings Nova back. Right-click to hide Nova between commands. Restore idle display in **Settings & privacy → Flow Dive → Show Nova on the desktop**. Change the shortcut in **Settings & privacy → Shortcuts**. The idle butterfly uses no camera or model calls. **Double Caps Lock** starts ordinary dictation when no bar is active. Dictating an instruction never runs it.

| Try signing | Expected behavior |
| --- | --- |
| “Show me where the Bluetooth settings are in the Settings app.” | Ask Nova to locate the setting without changing it. |
| “Can you open Settings?” | Nova looks at the screen, opens Start, finds Settings and opens it. |
| “Open Settings and turn on Bluetooth.” | With the updated service, Nova can navigate to the switch and turn it on without asking for each click. |
| “Go to Chrome, open Gmail.” | Open the Gmail inbox in installed Chrome, using the browser’s existing profile. The website may ask you to sign in. |
| “Open Calendar there.” | The model can refer to the previous site and browser for one minute. The resolved destination opens automatically. |
| “Find beginning ASL lessons on YouTube.” | Review the search before any words go to YouTube. Nova selects the destination from the request. |
| “Circle the Close button in this window.” | Draw a red circle or arrow around a unique, visible control in the foreground window. If the model asks which app you mean, try the exact button label. The window stays open. |
| “Click Settings.” | The shared service highlights the matching button and invokes it once after rechecking the same window, process, control, location and visibility. |
| “Draw an engine.” | Animate the model’s original line segments on a click-through surface. Escape dismisses the overlay. Illustrations can contain mistakes. |
| “What does a carburetor do?” | Display the model’s short answer beside the mascot. |

Sign-Speak can misunderstand a sign, and OpenAI can misinterpret an accurate translation. Check the result before taking further action.

Nova’s wings move together in a nod to the [ASL sign for butterfly](https://www.lifeprint.com/asl101/pages-signs/b/butterfly.htm). Captions and status indicators stay visible with reduced motion or sound turned off.

## Catalog capabilities and limits

- The model can request up to three destinations. The Windows adapter resolves five browsers, five local apps and common web destinations. See [the tool catalog](../apps/desktop/dive.cjs). No model text goes to a shell, executable path or arbitrary URL. A receipt confirms the handoff to Windows. It cannot confirm page load or account state.
- The model can locate a named control. Windows UI Automation must expose an unambiguous accessible name and bounds. Hidden, custom-drawn, differently localized or duplicate controls may fail. Keep the intended app in front. Coordinates are local, and the overlay does not intercept clicks.
- Invocations are limited to ordinary visible buttons named Help, Settings, Preferences, Back, Forward, Next page, Previous page, Zoom in, Zoom out, View, Menu or More options. Labels alone do not establish what a third-party app will do. Catalog actions cannot perform file operations or send messages.
- Sketches use arrays of bounded points on a 600 × 400 canvas. The renderer creates the paths. It never runs model-provided JavaScript, HTML or SVG markup.
- The mascot shares the signing bar’s dismissal time for receipts and errors. A decision requiring your input remains available. The app respects reduced motion. Disabling camera shortcuts also hides the mascot.
- Catalog requests contain no screenshots. Screen tasks use the separate Nova endpoint and include active-display screenshots.

## Who receives what

Sign-Speak receives signing video, including video for optional follow-ups. The microphone stays off. Shared commands can send the final, typed or edited text, command mode and recent site or browser names through Cloudflare to OpenAI. An approved web search shares the query with the selected site.

When a screen task starts, the desktop automatically sends the task, active-display screenshots and recent action history through SignFlow’s Cloudflare Worker to OpenAI. Only the Worker has the OpenAI key. For unclear controls, a separate read-only request checks the proposed input against a fresh screenshot. Each request uses SignFlow’s shared allowance. Longer tasks can reach the per-minute limit. A redirected request may include the previous goal and recent steps. Screenshots can contain private data even when no password field has focus. SignFlow keeps the working images in memory. API calls use `store: false`. Provider retention policies still apply.

The [owner updater](shared-signing.md#connect-flow-dive) enables the model once for connected installations. The shared endpoint is anonymous. Server-side quotas constrain use. No desktop installer contains either provider key.

## Lessons from Skydive

In *Introducing Skydive*, the presenters switch takes in the editor (0:09–0:34), show a selection tool with an arrow (0:54–0:58), then ask for Photo Booth and captions while signing (1:12–1:45). The final sequence directs a rough cut and adds names in the editor (1:58–2:35). The signing segment is a captioning demonstration. It does not establish general ASL command accuracy.

In *Meet Skydive in ChatGPT*, a calendar request becomes a rescheduling task (0:07–0:18). The user follows an email link, inspects a hiking route and refers back to its elevation chart when composing a reply (0:47–1:31). Later he changes a shader iteratively and requests a two-by-two layout (1:34–1:58). This motivated visible progress, short follow-ups, cancellation and a separate consent step for actions that affect another app.

**What OpenAI describes.** [Meet Skydive](https://openai.com/index/meet-skydive/) describes continuous desktop video during actions, streaming audio tokens, text and drawing overlays and user interruption. Its reaction-time benchmark measures seeing a change and clicking. It cannot predict ASL transcription time. The [system card, sections 10.1 and 10.4](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive) identifies GPT-6.1 Terra and describes synchronous checks, with fast probes escalating flagged actions to a reasoning system. The [user guide](https://developers.openai.com/codex/features/skydive/) documents controls and stopping behavior.

**Independent reporting.** [MacStories](https://www.macstories.net/stories/openais-skydive-redefines-computer-use-again/) describes a demonstration with the team and the foreground cursor. [TechCrunch](https://techcrunch.com/2026/12/14/openais-skydive-offers-high-speed-voice-controlled-computer-use/) reports the engineering work across model, network and client. [Platformer](https://www.platformer.news/openais-skydive-feels-like-the-future/) describes overlays and variation in perceived speed.

**Technical hypotheses.** [Folkbench study 08](https://folkbench.com/en/research/openai-skydive-realtime-cua-architecture) reports macOS client evidence of WebRTC/H.264, capture timestamps, display changes and incremental accessibility-tree updates. These observations do not establish how the server uses those updates, what inference hardware runs it, or how the model encodes video. [DeskDive](https://github.com/lymvista/DeskDive/blob/main/docs/architecture.md) and [Opensky](https://github.com/saadkamal/opensky/blob/main/docs/commands.md) are independent designs. Their separation of model requests, local capabilities and visible controls informed this implementation.

**SignFlow’s design.** Nova uses the public [computer use API](https://developers.openai.com/api/docs/guides/tools-computer-use/) with screenshots between groups of actions. Sign-Speak streams the separate signing translation. Interim text helps identify the end of a request. The Worker plans from the current screenshot and up to twelve recent actions. A separate structured OpenAI response classifies the completed follow-up before the app changes plans. The listener uses standard real-time recognition turns on one connection. See [Sign-Speak’s real-time documentation](https://docs.sign-speak.com/guides/realtime). The main process holds the action details, rechecks targets and consumes each review ID once. Closing Nova discards the task.

## Verification

Run `npm run check` and `npm run test:packaged-camera` for isolated checks. Hosted Windows tests separately verify the native locator, foreground invocation, the actual mascot and a Chrome launch in an isolated profile. Normal builds use simulated model responses. Private live evaluations are separate, capped runs. Tests of typed instructions establish model behavior only. Tests of genuine signed queries check the ASL pipeline. Neither guarantees that every person signing every example will receive the same interpretation.

## Diagnosing a task

SignFlow keeps a local activity record of each helper call, service call and step in `nova-activity.log` in its data folder (`%APPDATA%\SignFlow`). It holds goals and outcomes, never screenshots or the text Nova typed, stays on the PC and is cut back at about 400 KB. `node scripts/nova-live.cjs "open settings"` runs the same loop from a terminal; add `--act` to send the input. `SIGNFLOW_NOVA_LOG` names a different record file for development.

## Going all the way, and showing where things are

Nova used to stop one page short: asked for the Wi-Fi settings in Control Panel it opened Control Panel or the Network and Internet category and said it was done. Three things now push it to the thing itself, for any app:

- The finishing rules (reach the exact setting, item, file or view; add a `POINT x y w h` line when the user asked to be shown something) travel with every `plan` request rather than sitting in the long system text, where the model often ignored them.
- After the model says it is done, a `verify` request looks at the final screenshot and compares it with the goal. If it stopped at an app, a home page, a category or a menu, Nova is sent back with what is still missing, at most twice per task. This costs about two seconds per task. A text-only check was tried first and wrongly doubted finished tasks, because steps in Start have no control names.
- If the model calls a task done right after a step Windows did not perform, it is sent back to do that step (at most twice) instead of ending with "Not finished".

When the user asks to be shown where something is, Nova decides that from the request, not from a keyword: the word "draw" is not needed. The model's `POINT` line, or, when it leaves that out, the box returned by the same `verify` request, gives the item's box. The desktop then traces a circle around it on the transparent full-screen overlay over about a second, so it reads as being drawn. The circle clears on the next request, on Esc, or after 20 seconds. A plain "where is X?" is answered in words by the `talk` step; "show me where X is", or anything about what is on the screen right now, becomes a task.

## The Nova pointer and the click ripple

While Nova works, the Windows pointer is drawn as a small rounded iris arrow with a white edge. Each click plays a short expanding ring at the pointer (six cursor frames, about a quarter of a second), after the click has been sent, so it adds no delay to the step.

## Why a step was refused

The helper now writes the reason a step was not performed to the local activity record: `target changed`, `a key or mouse button is held`, `another window came forward`, or `the mouse was moved`.

## Sketches, the early finish check and restarting during development

- A sketch is drawn straight onto the screen through the transparent overlay: light lines with a dark edge and no card behind them, with a small caption pill. The `talk` step returns `draw` with the subject when the user wants a picture in any wording, so "draw" does not have to be the first word.
- When a click or key brings up a different window, the finish check starts on that screenshot at the same time as the model's own look. A finished task then does not wait another two seconds for it. It costs one extra request only on those steps.
- Measured on 1 Jan 2027: no reasoning step, a smaller or more compressed screenshot, OpenAI's priority tier and a smaller model did not shorten a planning call by more than about ten percent (3.2 to 3.6 s for the first call, 1.6 to 2 s for later ones), and the smaller model clicked blindly. Fewer calls is the only lever that worked.
- "SignFlow stopped unexpectedly" comes from the local launcher when the app process exits with a non-zero code. Force-closing `SignFlow.exe` during development triggers it. End the launcher and its local session first, then the app.
