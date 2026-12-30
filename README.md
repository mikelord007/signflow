# SignFlow

**[Flow Dive](docs/flow-dive.md)** on Windows lets you sign commands to a floating mascot, locate controls and draw on screen. The owner connects OpenAI once through the shared service.

**Sign in ASL. Write where you work.**

Review an English draft, resolve a reference from context you choose, correct just one sentence and insert the result without sending it. This repository contains the shared React editor, a Chrome MV3 side panel, a Windows overlay, a practice website and a Node session service.

### Quick signing on Windows

Open SignFlow from Start. Double-tap Caps Lock or press Ctrl+Shift+Space. With live signing enabled, the small bar opens and video-only signing starts immediately. Sign-Speak receives the video and sessions can consume credits. Wait for **Sign now**. Place your caret where the translation should go. Repeat the shortcut or choose ✓ to finish and insert once. Cancel with × or Escape. Started without a field? Click a text box after translation and press **Alt+Shift+Z**. See the [0.6.0 guide and private upgrade instructions](docs/quick-signing.md).

[Desktop architecture and macOS plan](docs/desktop-platforms.md) · [Real ASL camera test](docs/quick-signing.md#real-asl-camera-test)

### Try a changing invitation

In scripted practice, choose **Start scripted take** and **New message arrives**. Compare Maya’s two invitations, pick which one to answer and approve the updated draft. The editor also offers a written alternative to phone-only instructions, restart review, unusual-result warnings and passage search. Chrome can recover a lost cursor inside the original supported editor. See the [30-second walkthrough](docs/judges.md) and [0.4.0 test report](docs/follow-up-2.md).

### Start with the guided tour

**SignFlow 0.6.0** introduces webcam signing, selected context, spelling suggestions, meaning review and insertion one step at a time. Choose **Quick tour** to start again. The [first-run guide](docs/onboarding.md) includes three starter signs, setup for a private Windows live session and instructions for enabling it in the existing SignFlow app.

### Try it locally

Use Node 22.14 or newer and npm. Run these commands from the project root.

```sh
npm ci
npm run dev
```

Open [the inbox](http://127.0.0.1:4173/try) or [the homepage](http://127.0.0.1:4173/). The default build runs scripted practice without a camera, API account or credits. You can also open `release/SignFlow-0.6.0-Practice.html` directly after building. Rebuild after changes.

Turn on **Use context**, click the highlighted time and choose **Re-sign last sentence** to simulate a correction. Try **Undo**, **Redo** and **Insert into Maya’s reply**. Choose **AI prompt** to compare two pinned products. [Judge guide](docs/judges.md)

Choose **Try a translation change** to resolve a simulated disagreement or **Add a missing thought** to preview an edit. **Support form** maps a single explanation and an order line into five proposed answers. Pin the line, inspect the source of each answer, then fill or undo. **Spellings & preferences** offers local corrections and optional saved contact instructions. See [0.2.0 platform results](docs/follow-up.md).

### Run checks and package

```sh
npm run check
npm run package:chrome
npm run package:win
```

- The first command runs TypeScript, offline tests, a build, Chrome field tests, browser automation and a simulated camera session. Set `CHROME_PATH` to a recent Chrome executable that supports the DevTools Extensions domain. The Windows default is Chrome in Program Files. Tests use separate disposable profiles.
- Packaging uses PowerShell 7 on Windows. The Chrome task extracts and checks its ZIP. To repeat the UI tests against those exact files set `$env:EXTENSION_DIR='.work/verified-extension'` in PowerShell and run `npm run test:browser`.
- The single Windows 10/11 installer selects x64, ARM64 or 32-bit x86 automatically. The build task also builds the Chrome ZIP. Building the installer needs x64 Windows with .NET Framework 4.x, the Windows SDK .NET Framework tools (Tlbimp.exe), Electron 32.3.3 and NSIS 3.11 or newer. Packaging downloads matching Electron and Node runtimes and verifies pinned checksums. Set `MAKENSIS` to the compiler path if necessary. It verifies the native helper and checks the installer payload against staging. Run `./scripts/desktop.ps1 -Smoke -SkipInstaller` for the isolated renderer and first-paint checks on a disposable Windows runner. The cached Electron version is for a local preview. Update it and retest before distribution.
- Release files and SHA-256 digests are in `release/`. The generated packages, browser profiles, credentials, SQLite ledger and node_modules stay outside source control. [Verification and release gates](docs/release.md)

### Install previews

**Chrome** — Extract the ZIP. Visit `chrome://extensions`, enable Developer mode if permitted and choose **Load unpacked**. Select the folder containing manifest.json. Focus a plain text field, click the toolbar action and choose **Target field**. Type or paste a draft, or choose the explicitly scripted example in an offline build. Select ordinary page text for context and approve each pin. Invoke the toolbar action on each new tab. Remove the extension from the same extensions page.

**Windows** — Quit from the tray before upgrading. The unsigned per-user installer updates the app and its signing service together. Open SignFlow from Start. A connected installer signs automatically without a login or API key. The [Cloudflare owner setup](docs/shared-signing.md) supplies the shared signing address at build time. A test installer with no address opens practice mode on fresh profiles. Older live setups keep their existing configuration and usage ledger. [Installation guide](docs/onboarding.md#private-windows-live-preview) Right-click the bar to open the editor. Remap the shortcut or disable shortcut camera use in **Settings & privacy**. Check the original field before using Copy if insertion cannot be confirmed.

### Enable connected camera builds

1. Review the [privacy and release checks](docs/release.md). Confirm authorization for video processing and a hard provider-side spending limit. Use a dedicated key. Never put a key or access code in a client bundle.
2. Copy `.env.example` to `.env` on the server. Configure the exact HTTPS origin without a trailing slash. Set comma-separated allowed client origins, including the final Chrome extension origin and `app://signflow` when required. Use separate private random access codes of at least 16 characters. Set reservation allowances, persistent SQLite storage and the provider cap confirmation only after verifying the cap.
3. Build clients with only the public `SIGNFLOW_ORIGIN` setting. Run `npm start` on the server behind an HTTPS reverse proxy on the same host. Keep logs free of access codes, bodies, session material and sensitive query strings. Serve the website and API together. Verify access and retention terms before a real test.
4. After camera consent, the server reserves capacity and requests a one-use Sign-Speak session. Video goes directly to Sign-Speak. The client sends no microphone track. The sign-only data channel starts after admission. Stop ends video capture while awaiting the final translation. A completed or canceled session releases its slot. Failed reservations still count toward the configured take allowance.
5. To enable **View in ASL**, set separate positive request allowances in `SIGNFLOW_AVATARS` and `SIGNFLOW_JUDGE_AVATARS`. Both default to zero. The server accepts only a confirmed short selection and returns MP4 bytes. [Phone setup](docs/phone.md) uses the existing recognition allowance.

### Scope

This preview uses npm, esbuild and direct NSIS packaging to support a locally available Windows toolchain. One TypeScript project shares code across clients. Context resolution is conservative and template-based. The browser snapshot is a local reference with manual masking and transcription. No continuous monitoring, remote writing model or batch video fallback is implemented. Real IRIS WebRTC and avatar generation were exercised with synthetic input in an isolated harness. The Windows tour reached a final English result with a synthetic signer in a test build. The production endpoint, consented human signing, macOS and physical phones remain unverified. Native field and focus restoration tests passed in a disposable Windows editor. Use Copy when a destination cannot be verified.

See the [Chrome listing kit](docs/store.md), [release log](docs/release.md) and [contest materials](docs/submission.md).
