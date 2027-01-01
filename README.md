# SignFlow

[Download SignFlow for Windows or Mac](https://signflow-ashen.vercel.app/) or [see the installers and checksums on GitHub](https://github.com/mikelord007/signflow/releases/latest). The Mac preview has had less testing than Windows and may contain bugs. First launch opens the illustrated ASL tour. Returning users open directly to the signing status and draft.

**[Flow Dive](docs/flow-dive.md)** on Windows and macOS lets you sign commands to a floating mascot, locate controls and draw on screen. The owner connects OpenAI for basic commands. On Windows, a personal OpenAI API key also enables screen-guided tasks with optional signed interruptions.

**Sign in ASL. Write where you work.**

Review an English draft, resolve a reference from context you choose, correct just one sentence and insert the result without sending it. This repository contains the shared React editor, Windows and macOS overlays, a practice website and a Node session service.

### Quick signing on macOS

The [private Mac preview](docs/macos.md) uses the same editor, Flowbar and Flow Dive. Choose Apple silicon or Intel, move SignFlow to Applications and use the permission setup in the tour. Double-tap Caps Lock or use Command+Shift+Space. Command+Option+Z recovers a pending draft.

### Quick signing on Windows

Open SignFlow from Start. Double-tap Caps Lock or press Ctrl+Shift+Space. With live signing enabled, the small bar opens and video-only signing starts immediately. Sign-Speak receives the video and sessions can consume credits. Wait for **Sign now**. With context off, repeat the shortcut or choose ✓ to finish and insert once in a verified field. With context on, check the approved excerpt and the draft before inserting. Cancel with × or Escape. Started without a field? Click a text box after translation and press **Alt+Shift+Z**. See the [0.6.3 guide and private upgrade instructions](docs/quick-signing.md).

[Windows screen context](docs/windows-context.md) · [Real ASL camera test](docs/quick-signing.md#real-asl-camera-test)

### Try a changing invitation

In scripted practice, choose **Start scripted take** and **New message arrives**. Compare Maya’s two invitations, pick which one to answer and approve the updated draft. The editor also offers a written alternative to phone-only instructions, restart review, unusual-result warnings and passage search. Use the Windows shortcut in supported Chrome and Edge fields. If the cursor moves or the field changes, check the destination and retarget or use Copy. See the [30-second walkthrough](docs/judges.md) and [private build notes](docs/judge-build.md).

### Start with the guided tour

**SignFlow 0.7.0** introduces webcam signing, selected context, spelling suggestions, meaning review and insertion one step at a time. Choose **Quick tour** to start again. The [first-run guide](docs/onboarding.md) includes three starter signs, setup for a private Windows live session and instructions for enabling it in the existing SignFlow app.

### Try it locally

Use Node 22.14 or newer and npm. Run these commands from the project root.

```sh
npm ci
npm run dev
```

Open [the inbox](http://127.0.0.1:4173/try) or [the homepage](http://127.0.0.1:4173/). The default build runs scripted practice without a camera, API account or credits. You can also open `release/SignFlow-0.6.3-Practice.html` directly after building. Rebuild after changes.

Turn on **Use context**, click the highlighted time and choose **Re-sign last sentence** to simulate a correction. Try **Undo**, **Redo** and **Insert into Maya’s reply**. Choose **AI prompt** to compare two pinned products. [Judge guide](docs/judges.md)

Choose **Try a translation change** to resolve a simulated disagreement or **Add a missing thought** to preview an edit. **Support form** maps a single explanation and an order line into five proposed answers. Pin the line, inspect the source of each answer, then fill or undo. **Spellings & preferences** offers local corrections and optional saved contact instructions.

### Publish the website

Vercel builds the repository root with `vercel.json` and serves `dist/web` plus the download and release functions in `api/`. The homepage illustrates the Windows desktop flow. Browser practice at `/try` uses sample translations. Leave `SIGNFLOW_ORIGIN` unset for the landing page. Connected signing requires the separate service described below. [Publishing a GitHub release](docs/installer-releases.md) builds the tagged Windows and Mac installers, attaches each package and checksum, then updates the public downloads automatically. Leave `SIGNFLOW_WINDOWS_DOWNLOAD` unset to follow releases. The hero links directly to the [SignFlow demo](https://youtu.be/rTanwYhrasY).

### Run checks and package

On x64 Windows, double-click [Build SignFlow.cmd](Build%20SignFlow.cmd) to build the latest Windows branch in a separate checkout. See [first-run setup and output folders](docs/windows-local-build.md).

```sh
npm run check
npm run test:packaged-camera
npm run package:win
```

- The first command runs TypeScript, offline tests, a build, browser automation and a simulated camera session. Install Chromium with `npx playwright install chromium` or set `CHROME_PATH` to a recent Chrome executable. The Windows default is Chrome in Program Files. Tests use disposable profiles. The second command exercises the connected web bundle with a local WebRTC receiver, a canvas camera and scripted recognition.
- The single Windows 10/11 installer selects x64, ARM64 or 32-bit x86 automatically. Building the installer needs PowerShell 7 on x64 Windows with .NET Framework 4.x, the Windows SDK .NET Framework tools (Tlbimp.exe), Electron 32.3.3 and NSIS 3.11 or newer. Packaging downloads matching Electron and Node runtimes and verifies pinned checksums. Set `MAKENSIS` to the compiler path if necessary. It verifies the native helper and checks the installer payload against staging. Run `./scripts/desktop.ps1 -Smoke -SkipInstaller` for the isolated renderer and first-paint checks on a disposable Windows runner. The cached Electron version is for a local preview. Update it and retest before distribution.
- Release files and SHA-256 digests are in `release/`. The generated packages, browser profiles, credentials, SQLite ledger and node_modules stay outside source control. [Verification and release gates](docs/release.md)

### Install the Windows preview

**Download for Windows** follows the latest verified Windows release. The standalone practice file always runs offline.

**Windows** — Quit from the tray before upgrading. The unsigned per-user installer updates the app and its signing service together. Open SignFlow from Start. A connected installer signs automatically without a login or API key. The [Cloudflare owner setup](docs/shared-signing.md) supplies the shared signing address at build time. A test installer with no address opens practice mode on fresh profiles. Older live setups keep their existing configuration and usage ledger. [Installation guide](docs/onboarding.md#private-windows-live-preview) Right-click the bar to open the editor. Remap the shortcut or disable shortcut camera use in **Settings & privacy**. Check the original field before using Copy if insertion cannot be confirmed.

### Enable connected camera builds

1. Review the [privacy and release checks](docs/release.md). Confirm authorization for video processing and a hard provider-side spending limit. Use a dedicated key. Never put a key or access code in a client bundle.
2. Copy `.env.example` to `.env` on the server. Configure the exact HTTPS origin without a trailing slash. Set comma-separated allowed client origins, including `app://signflow` only when required. Use separate private random access codes of at least 16 characters. Set reservation allowances, persistent SQLite storage and the provider cap confirmation only after verifying the cap.
3. Build clients with only the public `SIGNFLOW_ORIGIN` setting. Run `npm start` on the server behind an HTTPS reverse proxy on the same host. Keep logs free of access codes, bodies, session material and sensitive query strings. Serve the website and API together. Verify access and retention terms before a real test.
4. After camera consent, the server reserves capacity and requests a one-use Sign-Speak session. Video goes directly to Sign-Speak. The client sends no microphone track. The sign-only data channel starts after admission. Stop ends video capture while awaiting the final translation. A completed or canceled session releases its slot. Failed reservations still count toward the configured take allowance.
5. To enable **View in ASL**, set separate positive request allowances in `SIGNFLOW_AVATARS` and `SIGNFLOW_JUDGE_AVATARS`. Both default to zero. The server accepts only a confirmed short selection and returns MP4 bytes. [Phone setup](docs/phone.md) uses the existing recognition allowance.

### Scope

The browser demo writes only into its fictional inbox and form. Live web signing requires a configured service. Windows insertion uses Win32 and UI Automation. If a selection, field or conversation cannot be verified, supply the text manually and use Copy. See the [retirement inventory](docs/windows-migration.md), [release checks](docs/release.md) and [contest materials](docs/submission.md).
