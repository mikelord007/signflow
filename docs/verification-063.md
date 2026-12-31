# SignFlow 0.6.3 verification notes

The starting point is [0.6.2 at 1f2a000](https://github.com/mikelord007/signflow/commit/1f2a000). Its private history is intact. No store, public hosting or contest submission changed. The [migration inventory](windows-migration.md) lists removed components and the native limits. The [walkthrough](judges.md) is scripted.

## Reproduce locally

Use Node 24 with a clean checkout and Chrome. Set `CHROME_PATH` to the installed executable if needed.

```sh
npm ci
npm run check
node tests/editor-context.mjs
npm --prefix apps/signing ci --ignore-scripts
npm --prefix apps/signing test
```

Use `npm run build` for the offline practice file. On a Windows build machine with the SDK, .NET Framework targeting pack and NSIS, use `npm run package:win`. No add-on is required. Keep `pwsh -NoProfile -File scripts/package-owner.ps1` separate. The owner kit is only for the person managing the Worker.

## Evidence and limitations

- **Practice.** A fresh muted Chromium profile opened the standalone file offline. The 30-second recording uses two English readings, inspects the time, keeps the original invitation, replaces only the last question and checks the exact field. No footage, network account or provider is needed. The separate keyboard run verified zero HTTP requests. The form and missing-detail examples use scripted answers. The avatar UI used a synthetic MP4.
- **Local transport.** Outside CI, `node tests/packaged-camera.mjs --asl-sample` exercised the connected web bundle in Linux Chromium with the licensed 2M-Flores ASL clip dev_903_0. A local WebRTC receiver got 137 frames over 5.83 seconds. The test injected English replies. In the separate shortcut transport check, `node tests/quick-capture.mjs --asl-sample` exercised automatic framing and delayed admission until the camera was off. The local receiver got 100 frames with all three markers in order and a peak zoom of 1.26×. Recognition was simulated. The temporary source file was removed. See [source and licence](first-phrase.md).
- **Live attempt.** The shared status endpoint reported four IRIS models and Flow Dive. Two local session requests were attempted outside CI. The first test harness could not parse the response. After fixing HTTP handling, the broker issued a View session and the Sign-Speak WebRTC offer returned HTTP 201. The media connection failed. The call was deleted and the lease released. No live transcript or accuracy result was obtained. The account invoice was unavailable. No personal webcam was used.
- **Reference resolution.** The deployed Worker did not advertise the new context operation. No new OpenAI context calls were made. The eight held-out cases have no live resolution, clarification, error or latency measurements. The scripted model tests check application behavior only. Use [owner setup and the bounded evaluator](context.md) once the private Worker has been updated. The app preserves wording around source substitutions, including refusal, conditions and questions. A bare weekday may need clarification if the week is unclear. Offline practice is a separate scripted demonstration.
- **Privacy.** The source helper reads only on request. Whole displays can include information from multiple apps. Prefer a selection and remove unrelated lines before approving a lookup. Recheck your recipient, especially in apps that reuse the same UI Automation elements. Do not assume every editable control is supported. See [scope, recovery and OCR](windows-context.md).

## Windows shortcut and insertion

[Private Windows check](https://github.com/mikelord007/signflow/actions/runs/52907323084) at [2a9faf9](https://github.com/mikelord007/signflow/commit/2a9faf9) uses fresh profiles on disposable Windows machines. In the staged application the test entry point substitutes a local WebRTC peer, virtual camera and a scripted text plan. It exercises the real shortcut listener, UI, IPC, native reader, target helper and Windows controls. The original entry point is restored. This is distinct from running recognition and resolution in the unmodified installer.

- Chrome with extensions disabled and accessibility enabled exposed Tuesday and Thursday. The page changed to Friday and Saturday during the take. Review kept the original, revealed Thursday's source, changed the final question to ask for a link and undid the change. The reply was inserted once and the form recorded zero submissions. Chromium can generate one input event per character. Every observed value had to equal the next prefix or the single complete value.
- The separate Notepad test used a pinned excerpt and a fresh, unsaved document. The shortcut started and stopped a take. The same review, targeted correction and Undo ran, then a separate native read verified the entire field including its length. The document was discarded without saving.
- A separate test attached to a selected range in a Windows Forms multiline control verified one context-bound replacement and Undo. A previous empty custom Windows Forms fixture failed to yield an opening destination. That exact case remains unverified. Never infer universal support from Notepad. The Save As test refuses the redirected write and checks both fields.
- The source checks cover an accessible window, a visible selection, hidden and password text, same-title tab replacement and OCR masking. Screen geometry tests simulate a secondary monitor at 150% with negative coordinates. There was no physical multi-monitor test.

## Linux and portable checks

The Node suite reported 300 passes and one Windows GUI skip on Linux. The Chromium tests exercised the web app, Flow Dive UI, pairing, review, form, camera, quick bar and delayed admission. After building, run `node tests/editor-context.mjs` separately for the mocked desktop bridge, display choice, local trimming, refusal, source and Undo. No paid provider calls are part of these checks.

## Private installer

[Windows archive with setup and checksum](https://github.com/mikelord007/signflow/actions/runs/52907323084/artifacts/18306391728) requires repository access. GitHub reports expiry on January 14, 2027 UTC. Keep a private copy before then. The versioned source and packaging workflow remain in the private repository.

After extraction, verify the installer in PowerShell.

```powershell
Get-FileHash -Algorithm SHA256 .\SignFlow-0.6.3-Setup.exe
```

The expected setup SHA-256 is `c52872b256b19d92ddb4fbbf03a8bb9f64fa8465de551261f7758d24e371da1c`. This is the executable hash from the Windows build log. The outer artifact ZIP has a different hash.

Windows x64 passed fresh install, upgrade, single Start shortcut, settings retention and service startup. Chrome, Edge, Comet and Electron fixtures exercised native field checks with no add-on. The test pages were controlled fixtures, not signed-in web accounts. x86 helper and staged payload checks do not establish a complete installation on a 32-bit PC.

Windows 11 ARM64 checked the hash, installed the same setup and passed both signing bar activations. All eight jobs completed successfully. The owner kit was tested separately on Windows x64 and ARM64 without login or deployment.
