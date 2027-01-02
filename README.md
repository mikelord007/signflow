<h1 align="center">
  <img src="docs/images/signflow.svg" alt="SignFlow — Sign in ASL. Write and control your computer." width="100%">
</h1>


<p align="center">
  <a href="https://www.youtube.com/watch?v=rTanwYhrasY"><strong>Watch the 2:59 demo</strong></a> ·
  <a href="https://signflow-ashen.vercel.app/try"><strong>Try it in your browser</strong></a> ·
  <a href="https://signflow-ashen.vercel.app/">Website</a> ·
  <a href="https://signflow-ashen.vercel.app/support">Support</a> ·
  <a href="https://signflow-ashen.vercel.app/privacy">Privacy</a>
</p>

**SignFlow** turns American Sign Language (ASL) into editable English in supported apps. Sign a reply at your cursor, ask Nova to find a setting, or teach SignFlow a personal sign for a sentence you use every day.

## Download SignFlow

[**Version 0.7.1**](https://github.com/mikelord007/signflow/releases/tag/v0.7.1) · [Latest release](https://github.com/mikelord007/signflow/releases/latest) · [All releases](https://github.com/mikelord007/signflow/releases)

| Your computer | Download | Verify |
| :--- | :--- | :--- |
| **Windows 10 or 11** | [Windows setup (.exe)](https://github.com/mikelord007/signflow/releases/download/v0.7.1/SignFlow-0.7.1-Setup.exe) | [SHA-256](https://github.com/mikelord007/signflow/releases/download/v0.7.1/SignFlow-0.7.1-Setup.exe.sha256) |
| **Mac with Apple silicon** | [Mac Apple silicon (.zip)](https://github.com/mikelord007/signflow/releases/download/v0.7.1/SignFlow-0.7.1-mac-arm64.zip) | [SHA-256](https://github.com/mikelord007/signflow/releases/download/v0.7.1/SignFlow-0.7.1-mac-arm64.zip.sha256) |
| **Mac with Intel** | [Mac Intel (.zip)](https://github.com/mikelord007/signflow/releases/download/v0.7.1/SignFlow-0.7.1-mac-x64.zip) | [SHA-256](https://github.com/mikelord007/signflow/releases/download/v0.7.1/SignFlow-0.7.1-mac-x64.zip.sha256) |

> [!NOTE]
> We’ve tested SignFlow for Mac less extensively than the Windows version. You may encounter bugs. For the best experience, install SignFlow on Windows.

**Want to try it first?** [Open the practice inbox](https://signflow-ashen.vercel.app/try) to edit a sample translation and try a reply. It uses scripted text and needs no camera. For live ASL recognition, install the desktop app. The desktop app uses a shared service with usage limits. You don’t need a personal API key.

### Install on Windows

1. Download **Windows setup** above. The installer automatically selects x64, ARM64 or 32-bit x86.
2. If SignFlow is already running, quit it from the system tray. Run `SignFlow-0.7.1-Setup.exe` and follow the prompts. This preview is unsigned, so Windows may show a warning.
3. Open **SignFlow** from Start and choose **Quick tour** to practice in a blank reply.

### Install on Mac

1. Check **Apple menu → About This Mac**. If **Chip** shows an Apple M-series chip, choose **Apple silicon**. If **Processor** says Intel, choose **Intel**. Both builds require **macOS 13 or later**.
2. Quit any running copy of SignFlow. Open the ZIP, drag **SignFlow.app** to **Applications**, then open it from there. This preview is ad hoc signed and Apple hasn’t notarized it.
3. In **System Settings → Privacy & Security**, allow **Camera** for signing, **Accessibility** for inserting text and controlling apps, and **Screen Recording** for screen context and Nova’s screen tasks. Enable only the features you plan to use.

<details>
<summary><strong>How to verify a download</strong></summary>

Download the matching **SHA-256** file from the same row. From your Downloads folder, run the command for your system before installing.

**Windows PowerShell**

```powershell
Get-FileHash .\SignFlow-0.7.1-Setup.exe -Algorithm SHA256
Get-Content .\SignFlow-0.7.1-Setup.exe.sha256
```

Compare the two hashes, ignoring capitalization. They should match exactly.

**Mac Terminal**

```sh
# Apple silicon
shasum -a 256 -c SignFlow-0.7.1-mac-arm64.zip.sha256

# Intel
shasum -a 256 -c SignFlow-0.7.1-mac-x64.zip.sha256
```

Run only the line for your chip and look for `OK`. If verification fails, discard the download and get a fresh copy from [GitHub Releases](https://github.com/mikelord007/signflow/releases).

</details>

## Sign your first message

1. Open a blank document in **Notepad** or **TextEdit** and click where you want your text.
2. Double-tap <kbd>Caps Lock</kbd> to open the **Flowbar**. Allow camera access and wait for **Sign now**.
3. Sign a short sentence. Double-tap <kbd>Caps Lock</kbd> again or choose **✓** to finish.
4. With screen context off, SignFlow checks the destination and inserts the translation once. With context on, review the excerpt and draft before inserting. **You decide when to send.**

If the destination changes, check the field before retrying. You can recover a pending draft with the shortcut below or use **Copy**.

| Action | Windows | Mac |
| :--- | :--- | :--- |
| Start or finish dictation | Ctrl + Shift + Space | Command + Shift + Space |
| Open Flow Dive | Ctrl + Alt + Space | Control + Option + Space |
| Recover a pending draft | Alt + Shift + Z | Command + Option + Z |
| Cancel | Esc | Esc |

Change shortcuts in **Settings & privacy → Shortcuts**. You can also start the Flowbar from **Dictation**.

## Three things to try

### [Dictation with screen context](docs/windows-context.md)

A colleague offers Tuesday at 10 or Thursday at 3. Sign “the later one works” and approve the invitation text as context. SignFlow can suggest “Thursday at 3 works for me.” Check the source or re-sign a sentence before inserting.

### [Flow Dive with Nova](docs/flow-dive.md)

Sign “Show me Bluetooth in Settings.” Nova can open Settings, find Bluetooth and highlight it on screen. Move the mouse to interrupt a task. Check the highlighted control before acting, especially on the Mac preview.

### [My Signs](docs/my-signs.md)

Choose **Add a sign**, enter a phrase such as “Please send the meeting link and turn on live captions,” then record the same personal sign twice. Choose **Test it now** to check the match before using it in a draft.

## What leaves your device?

- **Live signing** sends webcam video to Sign-Speak’s IRIS 5 for translation. The microphone stays off.
- **My Signs** enrollment and testing run on your device. During live signing, video still goes to Sign-Speak.
- **Screen context** sends the draft and excerpts you approve to OpenAI for [contextual rewriting](docs/context.md).
- **Nova screen tasks** can send images of the active display to OpenAI through Cloudflare. Close private windows before starting.

[Privacy details](https://signflow-ashen.vercel.app/privacy) · [Camera and shortcut help](https://signflow-ashen.vercel.app/support) · [Practice walkthrough](docs/judges.md)

## For developers

The desktop app pairs a React editor with Electron and native helpers for Windows and macOS. [Session setup](apps/api/mint.mjs) issues short-lived credentials, [the WebRTC client](packages/media/live.ts) handles video and translations, and [Nova](apps/desktop/nova.cjs) coordinates screen actions.

<details>
<summary><strong>Run the practice app locally</strong></summary>

With Node.js 22.14 or newer and npm installed, run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [the local homepage](http://127.0.0.1:4173/) or [the local practice inbox](http://127.0.0.1:4173/try). The default build works without credentials. You can also open `release/SignFlow-0.7.1-Practice.html` after building.

Try **Start scripted take → New message arrives** to compare two invitations. Use **Re-sign last sentence** to simulate a correction. The support form and AI prompt examples use fictional data.

</details>

<details>
<summary><strong>Test and package the desktop apps</strong></summary>

```sh
npm ci
npx playwright install chromium
npm run check
npm run test:packaged-camera
```

The checks cover TypeScript, offline tests, builds and browser flows. The camera test uses a local WebRTC receiver and simulated input. Set `CHROME_PATH` to use an existing Chrome installation.

- **Windows** — Run `npm run package:win` on x64 Windows with PowerShell 7, .NET Framework 4.x, the Windows SDK .NET Framework tools and NSIS 3.11 or newer. Set `MAKENSIS` if necessary. The [standalone builder](docs/windows-local-build.md) uses a separate checkout of the Windows workspace branch.
- **macOS** — Run `bash scripts/build-mac.sh` on the target architecture with the Swift toolchain installed. See the [Mac development guide](docs/macos.md) for permissions, native helpers and tests.
- **Outputs** — Look in `release/` for installers and checksums. Keep local profiles, test evidence, credentials and usage ledgers out of source control.

</details>

<details>
<summary><strong>Configure live signing and publish a release</strong></summary>

For connected desktop builds, follow the [shared signing setup](docs/shared-signing.md). Only the public service address belongs in the app. Keep provider keys on the server.

For a self-hosted web build, copy `.env.example` to `.env` on the server. Configure the HTTPS origin, allowed client origins, separate random access codes, persistent SQLite storage and usage limits. Verify the provider spending cap and video permissions before enabling live sessions. Build clients with the public `SIGNFLOW_ORIGIN` and serve the Node service with `npm start` behind HTTPS. See [phone pairing](docs/phone.md) and [release checks](docs/release.md).

Vercel builds the website from the repository root and serves `dist/web`. Leave `SIGNFLOW_ORIGIN` unset for the public landing page and `SIGNFLOW_WINDOWS_DOWNLOAD` unset to follow releases. The [release workflow](docs/installer-releases.md) builds and verifies the tagged installers and checksums. Update the versioned links and filenames in this README when publishing a new version.

</details>

---

**Sign-Speak IRIS 5 Hackathon** · [Windows build from the submission period](https://github.com/mikelord007/signflow/releases/tag/v0.7.0-windows-c506189) · [Matching source](https://github.com/mikelord007/signflow/tree/c506189)
