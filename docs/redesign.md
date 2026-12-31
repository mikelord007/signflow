# SignFlow 0.7.0 · Private desktop preview

## Open the right build

Quit SignFlow from the notification area or menu bar. Choose the private Actions artifact for your computer and extract it. Compare the setup or inner ZIP's SHA-256 with the accompanying checksum. Keep the old profile. No source checkout or personal API key is needed for the redesign.

- **Windows 10 or later** — Run `SignFlow-0.7.0-Setup.exe`. The unsigned per-user installer selects x64, ARM64 or x86. Leave **Open SignFlow now** checked, or open **SignFlow** from Start. The separate Owner kit is administrative tooling.
- **Mac** — Select arm64 for Apple silicon or x64 for Intel. Expand the inner ZIP and move SignFlow.app to Applications. Open that copy. This ad hoc signed build is unnotarized. Follow [Mac setup](macos.md) for trusted builds and grant only the permissions needed. Camera allows signing, Accessibility enables editing, and Screen Recording is needed for screen-based features.
- **First launch** — A waving signer greets you above **Sign in ASL.** Try local camera framing or skip the tour. **Quick tour** reopens it. Returning users should see a dark status area, the draft and the shortcut. With no service, practice and typing stay available. A live take shares video with Sign-Speak and can use credits.

## What to check with sound off

1. In **Dictation**, preview the camera locally. Start a take and watch for the hand and **Sign now**. Check provisional text, Finish, and review any disagreement before applying a reading. Edit, exclude or re-sign a specific passage. Continue signing when offered. Inspect the source, restore text or Undo, and Copy or insert once. Inserting never sends.
2. Use the settings gear to find camera and framing, keyboard shortcuts, Flow Dive, display and sound, and privacy. View is the default model. Glance remains selectable. The camera device selection applies to the editor. The isolated Flowbar session uses the system camera. Its preview is on by default. Hide it during capture and turn it back on in Settings. Temporary messages default to five seconds.
3. Double-tap Caps Lock or use Ctrl+Shift+Space on Windows or Command+Shift+Space on Mac. Check the camera cue even while the service connects. Repeat to finish. Escape cancels. Try starting with no field and switching browser tabs. If SignFlow cannot verify insertion, focus the intended field and use Alt+Shift+Z on Windows or Command+Option+Z on Mac. Check the field before retrying. An unsaved result stays open until you act. After Copy, a normal no-field prompt can hide. Its recovery shortcut stays available for up to two minutes, until the editor opens or a new take starts.
4. Leave screen context off for literal text. Review the source and trim the excerpt before approving a lookup. In [scripted practice](judges.md), compare Maya's original and changed meeting options, keep Thursday at 3 PM and re-sign only the request for a link. Compare both blue-door readings separately. In Support form, view the error in ASL and correct one answer without losing other approvals. Scripted practice simulates the error explanation.
5. Open [Flow Dive](flow-dive.md) for assistant requests. Check the request, target and proposed action. Test Cancel, stale targets and confirmation. Nova and the click-through drawing layer use separate windows.

## Where the screens come from

`apps/desktop/start.cjs` starts `main.cjs`. The isolated preload exposes the bridge for each window. `packages/ui/client.tsx` selects Workspace (tour, dictation, settings, forms and Flow Dive), QuickBar, Mascot or Ink. `scripts/build.mjs` bundles the desktop renderer and desktop-specific styles in `dist/desktop`. The practice site has its own entry point. Neither installation depends on a running development server.

Use Node 22.14+, npm ci and Playwright Chromium. Run `npm run check`, `node tests/desktop-design.mjs`, `node tests/editor-context.mjs` and `node tests/mac-ui.mjs`. Set SF_SCREENSHOTS to a private directory for visual checks. These renderer tests simulate devices and services.

Private Windows runs capture the actual installed Start shortcut in clean and upgrade profiles. The upgrade metadata identifies the original 0.6.3 installer or a fallback rebuild. Mac runs compare the bundled renderer byte-for-byte, verify the signature and open the archived app via Launch Services in a disposable Applications directory. Capture depends on Screen Recording access. Keep installed captures distinct from Windows staging and the separately re-signed Mac fixture. Fixture signing, text and assistant actions are synthetic. These checks cannot establish real-world ASL accuracy.
