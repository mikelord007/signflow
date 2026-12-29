# SignFlow 0.5.0 · Quick signing on Windows

## Dictate into a field

1. Open SignFlow from Start. Place the cursor in a supported Windows text field and double-tap Caps Lock. Ctrl+Shift+Space is the fallback.
2. The signing bar appears at the bottom of that display above the taskbar. Choose **Start signing**. The first time, review the camera notice. You can enable **Start automatically on future shortcuts** for supported fields. This is off by default.
3. Once the dots respond to hand movement, sign. Choose ✓ to finish and insert the final translation. Choose × or press Escape to cancel. Double-tapping again while the bar is open also cancels.
4. Check the result in the destination. If a result needs review, edit the text and choose **Insert text**. If the destination is unavailable or changed, check it before copying. SignFlow does not press Send or retry a write.

The native adapter checks the focused application and field, its name, selection, prior text and protected-field indicators. Standard Edit and supported Unicode Rich Edit controls can accept direct insertion. The camera shortcut never starts automatically without a verified destination. **Sign for copy** lets you translate for other apps. Use the Chrome panel for supported web fields.

## Editor and privacy

Open the editor from Start or the tray. Right-click the bar and choose **Open editor** to work with a captured destination. This stops an active quick signing session. **Quick tour** includes a camera-free interactive signing bar lesson. **Camera options** holds mirroring, replay and final-only text. The settings icon opens **Settings & privacy** for the shortcut, automatic camera startup and usage information. Preview stays local. Live signing shares video with Sign-Speak and can consume credits. No microphone is requested.

## Verification

- `npm run check` runs type checking, core tests, Chromium field tests and browser journeys. For the release ZIP, first run `npm run package:chrome` and set `$env:EXTENSION_DIR=(Resolve-Path .work/verified-extension).Path` in PowerShell.
- `node tests/quick-bar.mjs` exercises a separate renderer bundle with synthetic video and recognition events. It checks compact controls, remembered and manual starts, cancellation, duplicate ticks, delayed results, review, failed writes, Copy and offline states. The shipping renderer has no simulated recognition switch.
- `npm run test:packaged-camera` tests the packaged Chrome flow with synthetic video and local WebRTC. `./scripts/desktop.ps1 -Smoke` builds the unsigned installer, runs native control checks and exercises Electron isolation. See [Windows setup](onboarding.md).
- An isolated Windows test connected a simulated camera and translation to a real disposable multiline field. The checkmark inserted a single result. Cancel left the edit counter unchanged. The full editor handoff retained the captured target. No new live provider request or real signer test was used for this update.
- This release remains a private local build. The Windows installer is unsigned. No new macOS, physical phone, hosted deployment, signing accuracy, accessibility audit or large-scale load test was performed.
