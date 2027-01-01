# SignFlow for Mac

This private preview targets macOS 13 or later. The GitHub workflow uses macOS 15. SignFlow shares the Windows editor, Flowbar, Flow Dive, camera and signing pipeline, model selection, review, context controls, practice form, mascot and ink surfaces. The desktop has three tabs, Dictation, Flow Dive and My Signs. The support form remains in the web practice lesson. The Mac has its own permission prompts, application menu, window controls and keyboard conventions.

## Install a private build

1. On the Mac, check **Apple menu → About This Mac**. Choose the latest successful private [Mac workflow](https://github.com/mikelord007/signflow/actions/workflows/macos-private.yml) artifact for your chip. Apple silicon uses **SignFlow-mac-arm64**. Intel uses **SignFlow-mac-x64**.
2. Open the GitHub artifact ZIP. In the resulting directory, verify the inner ZIP against its checksum with `shasum -a 256 -c *.zip.sha256`. Expand the inner ZIP in Finder and move **SignFlow.app** to Applications before launching. Quit the old copy from the menu bar before replacing it.
3. The app is ad hoc signed for testing. A download can trigger Gatekeeper because it lacks Developer ID signing and Apple notarization. For a verified build on your own Mac, follow [Apple's guidance](https://support.apple.com/en-us/102445) if **Open Anyway** is available. Leave system protections enabled. Managed Macs can prohibit this.
4. On first launch the tour explains that Mac is a preview. You can skip the tour or try the animated lessons and the Flowbar in a separate practice reply. The packaged public service address supports shared signing without an API key, external runtime or source checkout. Live signing consumes the owner's allowance. Practice remains available offline.

| Permission | When to grant |
| --- | --- |
| Camera | Preview or sign with video. SignFlow does not request microphone access. |
| Accessibility | Insert into another app, read selected or window text, or let Flow Dive point to or press a supported control. |
| Screen Recording | Needed alongside Accessibility for OCR, display context and Nova screen control. Context OCR runs locally. Nova screen tasks share images of the active display with OpenAI through Cloudflare. |

You can skip permissions and use the features that remain available. Return to Settings after granting access, or quit and reopen if macOS requests it. A replacement ad hoc build can need fresh approval.

## Use the same signing workflow

| Action | Mac | Windows |
| --- | --- | --- |
| Start or finish | Double Caps Lock or Command + Shift + Space | Double Caps Lock or Ctrl + Shift + Space |
| Cancel | Escape or × | Escape or × |
| Recover the last pending draft into the focused field | Command + Option + Z | Alt + Shift + Z |
| Flow Dive | Control + Option + Space or the mascot | Ctrl + Alt + Space or the mascot |
| Typed Flow Dive test | Control + Shift + Option + Space | Ctrl + Shift + Alt + Space |
| Confirm one proposed action | Control + Option + Return or the review button | Ctrl + Alt + Enter or the review button |

The Mac watcher reads just the Caps Lock state. Apple keyboards can filter brief presses and remote desktops may intercept modifier keys. Pick a custom combination in Settings if necessary. VoiceOver uses Control + Option, so its users can prefer the visible Flow Dive and review buttons.

Use **Settings & privacy → Shortcuts** to change dictation, Flow Dive, recovery and confirmation. The Mac accepts Command with Shift or Option. The three action shortcuts also accept Control with Shift or Option. Escape and the typed test remain reserved. The app registers recovery and confirmation only while those actions are available.

### Dictation

In the Dictation tab, click **Start Flowbar** or focus the draft and use the shortcut. Finish replaces your selection once. Undo with Command + Z. Escape cancels the take. The draft stays open across tabs. In-app takes bypass the clipboard and screen context. Find screen context for other apps under **Settings & privacy → Privacy** and saved spellings under **Writing**.

In other apps with context off, focus the desired editor at Finish. A manual Finish accepts the final wording. An early stop, incomplete translation or re-sign can still require review. With context on, SignFlow binds the original field and source for review. A missing or changed destination leaves the draft available to copy. Dictation never presses Return to submit a message.

Quick insertion and draft recovery send one Command+V to an eligible field. The Mac checks the receiving app, window and text field, so protected and unidentified fields can require Copy even where Windows dispatches Ctrl+V. SignFlow briefly stages text on the local pasteboard, then attempts restoration unless a new copy intervened. Clipboard managers may see the temporary text. Some formats cannot be preserved. Successful dispatch cannot prove the receiving editor accepted a paste. Check the result before retrying.

### My Signs

Choose **My Signs → Add a sign**. Add the phrase, record the sign twice, then use **Test it now** to check the match without inserting anything. Enrollment and testing use the camera locally. The bundled tracker works offline and stores hand positions and text in your SignFlow profile. It does not save video.

As on Windows, saved signs work in shortcut dictation and Flow Dive. The main editor manages the library. Live signing still sends camera video to Sign-Speak. If the take is mostly saved signs, their text can replace unrelated recognition. In a longer sentence SignFlow offers the sign for review. In Flow Dive, a saved sign can become the request if recognition returns no words. See [My Signs](my-signs.md) for controls and limits.

### Live Flow Dive

Click Nova, use the shortcut or choose **Flow Dive → Sign a request**. Drag the panel by its header to move it. With **Keep signing while Nova works** enabled, pause after a request to finish it automatically. The panel stays open for follow-ups. Sign another request, redirect work or stop it. Press Escape to stop immediately. A submitted action cannot be recalled. The typed prompt works without a webcam.

Conversation uses text only. A screen task can share the **entire active display**, including other visible apps, with OpenAI through the owner's Cloudflare service. Close private windows first. Navigation and routine input can run immediately. A detected commitment such as sending, buying or deleting requires a single confirmation. Verify the proposed action. The model and native control labels can be wrong. Search and sketch requests retain their separate review and overlay paths.

**Owner setup.** Use the [Nova updater](shared-signing.md#update-nova-on-the-existing-service) from this revision once to enable Mac-specific planning. The desktop sends the macOS platform header. Earlier Workers can advertise Nova yet still instruct the model to use Windows keys. The updater reuses existing secrets and allowance. Do not distribute owner utilities with the app.

## Interactive testing on Revyl

[Revyl Computers](https://docs.revyl.com/computers.md) documents **Sessions → Start session → Computer (macOS)** on eligible plans. Click the live screen to take control. Check plan and billing first. Other organization members may be able to control the session and Revyl can retain recordings. Use a private workspace, dummy content and a disposable browser profile. Avoid logging into personal mail or displaying credentials.

- Test the editor, initial camera permission controls, settings, mascot drag, keyboard focus and practice flow with audio muted. Check that a window stays on the intended display when changing Spaces or using full screen.
- With a camera available, start in a disposable TextEdit document, change apps and return, then finish. Check for one insertion, no submission and a stopped camera. Repeat with a selection and in a blank browser input. Cancel one take and check for no edit. Start without a field, then recover the draft using the shortcut.
- For a camera-independent Flow Dive check, open the typed prompt. Ask to draw an engine or open Gmail in Chrome without signing in. Check the review step before approving a safe action. This still uses the owner's OpenAI connection.
- Confirm webcam forwarding and keyboard forwarding with Revyl before relying on them. A streamed desktop alone does not establish either capability.

## Engineering and verification

Use Node 24 and Xcode command-line tools on a Mac. Run `npm ci` and `bash scripts/build-mac.sh`. The output is under `release/mac-<arch>/SignFlow.app` with its private ZIP and checksum under `release/`. No publishing step is included.

Electron shares the same renderer, IPC, shortcut lifecycle, camera, recognition, activity timing, Nova planner and confirmation state on both platforms. The Mac bundle includes four Swift executables.

| Helper | Responsibility |
| --- | --- |
| SignFlowAX | Caps Lock, foreground and field identity, quick paste, reviewed text and selection edits, and bounded text sources. If paste preparation is unavailable before input, ordinary printable single-line dictation can use a verified Accessibility edit. Never retry ambiguous delivery. |
| SignFlowVision | Local OCR of eligible, clipped and masked sources with identity rechecks. Context starts off. |
| SignFlowLocate | Foreground focus restoration and the catalog overlay path for named controls. |
| SignFlowNova | ScreenCaptureKit observation, Accessibility target checks, allowed pointer and keyboard input, transient pointer and click feedback. The pointer panel closes when its pipe closes. Where cursor hiding is denied, the helper draws a halo. |

Nova translates model coordinates into macOS display points, including display offsets. The helper binds a proposed input to its target and checks again before acting. It can use AXPress for a button, AXSelectedText for native text, or guarded paste for Chromium. Display changes, unsupported keys, protected controls and user pointer movement can interrupt work. The service keeps the model and credentials server-side. Local activity diagnostics omit screenshots, user goals and typed content.

GitHub Actions checks native binaries and signatures before and after extraction, launches the unmodified app on a temporary profile, and exercises a separate re-signed copy with a fake camera and local WebRTC peer. No real webcam or paid API is used. The packaged My Signs test loads the local model, checks three hand tracker responses on synthetic frames and verifies cleanup after cancel. The Cocoa, Vision and Chrome fixtures run separately. Read runner logs for permission skips or unsupported browser fields. The renderer comparison uses one Chromium engine with each platform bridge. A matching image does not measure OS window decorations, actual display scaling, camera quality or physical-key delivery.
