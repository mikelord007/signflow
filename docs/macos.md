# SignFlow for Mac

This private preview targets macOS 13 or later. The GitHub workflow uses macOS 15. SignFlow shares the Windows editor, Flowbar, Flow Dive, camera and signing pipeline, model selection, review, context controls, support form, mascot and ink surfaces. The Mac has its own permission prompts, application menu, window controls and keyboard conventions.

## Install a private build

1. On the Mac, check **Apple menu → About This Mac**. Choose the latest successful private [Mac workflow](https://github.com/mikelord007/signflow/actions/workflows/macos-private.yml) artifact for your chip. Apple silicon uses **SignFlow-mac-arm64**. Intel uses **SignFlow-mac-x64**.
2. Open the GitHub artifact ZIP. In the resulting directory, verify the inner ZIP against its checksum with `shasum -a 256 -c *.zip.sha256`. Expand the inner ZIP in Finder and move **SignFlow.app** to Applications before launching. Quit the old copy from the menu bar before replacing it.
3. The app is ad hoc signed for testing. A download can trigger Gatekeeper because it lacks Developer ID signing and Apple notarization. For a verified build on your own Mac, follow [Apple's guidance](https://support.apple.com/en-us/102445) if **Open Anyway** is available. Leave system protections enabled. Managed Macs can prohibit this.
4. Open the tour or **Settings & privacy**. The packaged public service address supports shared signing without an API key, external runtime or source checkout. Live signing consumes the owner's allowance. Practice remains available offline.

| Permission | When to grant |
| --- | --- |
| Camera | Preview or sign with video. SignFlow does not request microphone access. |
| Accessibility | Insert into another app, read selected or window text, or let Flow Dive point to or press a supported control. |
| Screen Recording | Add this to Accessibility for local OCR and selected-display context. Screen images stay local. |

You can skip permissions and use the features that remain available. Return to Settings after granting access, or quit and reopen if macOS requests it. A replacement ad hoc build can need fresh approval.

## Use the same signing workflow

| Action | Mac | Windows |
| --- | --- | --- |
| Start or finish | Double Caps Lock or Command + Shift + Space | Double Caps Lock or Ctrl + Shift + Space |
| Cancel | Escape or × | Escape or × |
| Recover the last pending draft into the focused field | Command + Option + Z | Alt + Shift + Z |
| Flow Dive | Control + Option + Space or the mascot | Ctrl + Alt + Space or the mascot |
| Typed Flow Dive test | Control + Shift + Option + Space | Ctrl + Shift + Alt + Space |
| Confirm a reviewed click | Control + Option + Return or the review button | Ctrl + Alt + Enter or the review button |

The Mac watcher reads just the Caps Lock state. Apple keyboards can filter brief presses and remote desktops may intercept modifier keys. Pick a custom combination in Settings if necessary. VoiceOver uses Control + Option, so its users can prefer the visible Flow Dive and review buttons.

With context off, focus the desired editor at Finish. With context on, SignFlow binds the original field and source for review. A missing or changed destination leaves the draft available to copy. No operation presses Return to submit a message. Screen text must be reviewed before sharing. Flow Dive uses the existing model-driven tool catalog. Chrome, Comet, Edge, Brave and Firefox resolve to fixed app paths under Applications. Links without a preferred browser use the Mac default. Windows app identifiers map to TextEdit, Calculator, Preview, Finder and Screenshot. Preview provides markup with different tools from Paint. The updated Cloudflare interpreter recognizes these Mac names after the owner deploys it. The previous service retains the Windows vocabulary.

## Interactive testing on Revyl

[Revyl Computers](https://docs.revyl.com/computers.md) documents **Sessions → Start session → Computer (macOS)** on eligible plans. Click the live screen to take control. Check plan and billing first. Other organization members may be able to control the session and Revyl can retain recordings. Use a private workspace, dummy content and a disposable browser profile. Avoid logging into personal mail or displaying credentials.

- Test the editor, initial camera permission controls, settings, mascot drag, keyboard focus and practice flow with audio muted. Check that a window stays on the intended display when changing Spaces or using full screen.
- With a camera available, start in a disposable TextEdit document, change apps and return, then finish. Check for one insertion, no submission and a stopped camera. Repeat with a selection and in a blank browser input. Cancel one take and check for no edit. Start without a field, then recover the draft using the shortcut.
- For a camera-independent Flow Dive check, open the typed prompt. Ask to draw an engine or open Gmail in Chrome without signing in. Check the review step before approving a safe action. This still uses the owner's OpenAI connection.
- Confirm webcam forwarding and keyboard forwarding with Revyl before relying on them. A streamed desktop alone does not establish either capability.

## Engineering and verification

Use Node 24 and Xcode command-line tools on a Mac. Run `npm ci` and `bash scripts/build-mac.sh`. The output is under `release/mac-<arch>/SignFlow.app` with its private ZIP and checksum under `release/`. No publishing step is included.

The shared Electron main process handles IPC, scoped camera lifetime, non-activating windows, guarded review and explicit recovery. Swift uses [Apple Accessibility](https://developer.apple.com/documentation/applicationservices/axuielement) to bind the app, window, field, text and selection. A helper accepts one edit via stdin, revalidates, and reads back the result. An ambiguous write is never retried. macOS can withhold writable attributes, especially in web editors. Secure or ambiguous fields fail closed. The clipboard changes only on explicit Copy.

Context starts off. AX reads selected text or visible static labels. For OCR, eligible windows are enumerated separately, clipped to the chosen region, masked and rechecked. Vision receives local pixels. Protected, covered or unclassified areas may be absent. A failed recheck cannot silently switch documents. The Flow Dive locator requires one visible match, a fresh foreground and geometry check and a reviewed allowlisted button for AXPress. It never accepts model-generated coordinates or shell commands.

GitHub Actions checks native binaries and signatures before and after extraction, launches the unmodified app on a temporary profile, and exercises a separate re-signed copy with a fake camera and local WebRTC peer. No real webcam or paid API is used. The Cocoa, Vision and Chrome fixtures run separately. Read runner logs for permission skips or unsupported browser fields. The renderer comparison uses one Chromium engine with each platform bridge. A matching image does not measure OS window decorations, actual display scaling, camera quality or physical-key delivery.
