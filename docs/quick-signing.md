# SignFlow · Quick signing on Windows

For commands, select **[Flow Dive](flow-dive.md)** or click Nova, the floating butterfly. The camera preview sits above Nova with × and ✓ beside the butterfly. A pause ends a Nova command automatically. The ordinary dictation shortcut never interprets a new take as an action.

Launch **SignFlow** from Start. Double-tap **Caps Lock** or press **Ctrl+Shift+Space**. With live signing enabled and permitted, the camera starts even if there’s no active text box. For literal signing, put the caret in a field or select text before finishing. For [screen context](windows-context.md), choose the source and check the intended destination. Review the result before insertion.

SignFlow can load the bar in advance. It keeps the camera off and uses no recognition credits while idle. Wait for **Sign now**. Windows dictation continues through pauses until you finish or cancel. There is no 45-second cutoff. Live recognition uses credits while active. Double-tap Caps Lock or use the assigned shortcut to finish in the editor or signing bar. On the bar, ✓ finishes and × cancels. On the local Windows shortcut, green means the camera is capturing your signing. SignFlow can hold video in memory while it connects to Sign-Speak, then send it in order. If your device lacks this feature, green waits for the live connection. Canceling and starting again can use another credit.

**Settings & privacy → Signing model** changes the final translation model for the next Windows editor or shortcut session. View is the default. Glimpse prioritizes speed, Glance balances speed and quality, and Gaze scores highest on longer clips in [Sign-Speak’s tests](https://docs.sign-speak.com/#choosing-a-recognition-model). All use Glimpse for provisional text. Your choice is stored on this PC. If the last session used a different model, Settings shows its name. Older shared services continue using Glance until the owner updates them.

**Automatic framing** is on by default for the Windows signing bar. Start signing as soon as the bar turns green. The preview follows the crop, mirrored like a webcam. Hiding the preview keeps framing active. To use the full camera view instead, clear **Automatically frame me while signing** under **Settings & privacy**. The change applies on the next shortcut.

SignFlow looks for one face on your device, leaving space for your upper body and hands. It checks for movement near the edges and widens the view if it loses track or sees multiple faces. It cannot recover hands outside the original camera view. If it crops too closely, turn framing off. The detector runs only during capture, keeps no face profiles and makes no network requests. Framing can be unavailable on devices without buffered capture. The shortcut favors smooth motion on a slow connection.

| What you see | What you hear | What to do |
| --- | --- | --- |
| Gray bar with **Loading…** | One tick on opening | Wait for green. You can cancel with × or Escape. |
| Green glow, **Sign now** and a hand icon | Two quick ticks | Sign, then double-tap Caps Lock again or choose ✓. |
| Dark bar with a spiral and **Translating…** | A lower tick when you finish | Wait for insertion or review. You can still cancel before insertion starts. |

On older owner profiles, the installed app automatically renews its connection to the local signing service after an hour or a long sleep. This step does not use a recognition credit or repeat an interrupted take. Shared Cloudflare installations use a separate connection.

If the camera light comes on but the bar says **Couldn’t connect the video call**, SignFlow couldn’t establish the video connection. This can happen while other websites work. The camera turns off. Try again, or try another network if the problem repeats.

Finishing turns the camera off immediately. The spiral stays visible while any remaining frames are sent and translated. A slow connection can add time here. Canceling clears unsent video from memory. Video already sent cannot be recalled. If the connection fails, sign again. SignFlow does not save a video file.

Canceling also plays the lower tick. To mute all three cues, clear **Play sounds for the signing bar** in **Settings & privacy**. The sound setting takes effect the next time the bar opens. Status text remains visible with sounds muted or high contrast enabled. The hand responds to movement in the camera image. It cannot tell whether a sign was recognized. The bar grows from a dot and slides down as it closes. Reduced motion keeps those cues static.

**Live signing sends video to Sign-Speak**, which may use it for training. The microphone stays off. For faster startup, SignFlow requests a session while the camera opens. A canceled take or failed camera can still use credits. Get permission from everyone in view. Turn off **Start live signing with the shortcut when connected** in **Settings & privacy** to disable camera shortcuts. The editor still has independent camera controls.

- While signing, repeat the shortcut or choose **✓** once to stop recording and accept the translation. With context off, an ordinary manual finish inserts the final wording even if it differs from the preview. Edit any mistakes in the destination. An automatic timeout, incomplete take, re-sign or context request can still require review.
- Choose **×** or press **Escape** to cancel before insertion. Repeating the shortcut while still loading also cancels. Repeating while the take is finishing does nothing. Cancellation cannot undo an edit that already started.
- Right-click the bar and choose **Open editor** to stop quick signing and use the editor. The compact controls respond to the pointer without taking keyboard focus from the current field. Review and Copy can take focus.
- If you finished without a field, leave the translation open. Click the intended text box and press **Alt+Shift+Z**. SignFlow checks the new field and attempts a single insertion. Use **Copy text** if the shortcut is taken or the field can’t be verified. Closing the bar manually discards the pending text. An offline installation can use the editor. Connected Windows builds need no login or access code.

### Custom shortcuts in the Windows 0.7.0 editor

Open **Settings & privacy → Shortcuts**. Choose **Change shortcut** beside an action, press or type a combination, then choose **Save**. You can cancel with Escape or restore that action’s default. If the combination is unavailable, the previous shortcut stays active. The examples in this guide use the defaults.

| Action | Default |
| --- | --- |
| Start or finish dictation | Double Caps Lock or Ctrl+Shift+Space |
| Start or finish Flow Dive | Ctrl+Alt+Space |
| Insert a pending draft into the focused field | Alt+Shift+Z |
| Confirm a highlighted Flow Dive click | Ctrl+Alt+Enter |

Choosing a custom dictation shortcut replaces both default triggers. Restore double Caps Lock to bring them back. Escape stays available to cancel signing. Recovery and click confirmation work only while SignFlow is waiting for the corresponding decision.

### Returning to a chat tab

With context off, you can switch tabs while the bar is green. Click the composer again and place the caret or select the text to replace. Finish with the shortcut or ✓. The app checks that destination again before making one edit. Moving to another field after Finish can prevent insertion.

An empty ProseMirror editor can expose its placeholder as text to Windows. The helper checks the paragraph, line break, writable state and selection before inserting. If it cannot verify a destination, the bar says “SignFlow couldn’t confirm a text box.” The translation stays available for explicit recovery or Copy. Rich documents with multiple paragraphs, embedded content or missing selection information may still need Copy.

### Camera preview

A small mirrored preview with rounded corners appears just above the bar on every take by default. **Hide** turns off this preview now and on future takes. Camera capture continues. The bar stays in place while the preview collapses into a confirmation. This is the only time the confirmation appears. A thin white line around its edge shrinks until the message disappears after five seconds by default. **×** on the bar cancels signing. Restore the preview under **Settings & privacy → Quick signing → Show my camera preview while signing**. The preview shares the existing camera stream. Older versions saved the same off setting on first use and on manual Hide. Upgrades preserve it, so some existing users will need to re-enable the preview once.

### Hiding idle prompts

In **Settings & privacy → Quick signing**, set **Hide idle prompts and errors after** to 3, 5, 10, 15, 30 or 60 seconds, or **Never**. The default is five seconds. A white outline shows the time left on messages that dismiss automatically. Choosing **Never** removes this countdown. In 0.7.0, idle errors disappear automatically. A missing-field prompt stays open until you insert, copy or cancel. Editing after Copy keeps it open again. Signing, setup, processing, uncertain edits and translations needing review stay open.

After you copy the draft and the missing-field prompt hides, click a text box and press **Alt+Shift+Z** within two minutes. The draft stays in memory until then. Starting another take or opening the editor discards it. SignFlow only inserts when you explicitly press the recovery shortcut. If the shortcut is unavailable the prompt stays visible for Copy.

## Where insertion works

| Destination | Requirements and limits |
| --- | --- |
| Windows Edit and Unicode Rich Edit | Supported editable controls with readable text, selection and field identity. Caret insertion and selection replacement use a single native edit. |
| Edge, Chrome and Comet address bars | Windows must expose the native Chromium address field inside its location toolbar, including the exact value and selection. SignFlow inserts a single line without pressing Enter. The browser may show search suggestions. For an empty native address bar with a visible search hint, SignFlow checks the writable value, field structure and a single caret at the beginning. |
| ChatGPT-style editors in Chromium and Electron | A single editable paragraph with a verified selection, or a verified empty paragraph with one line break. SignFlow checks the same focused field and sends a single batch of Unicode text. It never sends Enter or Tab. Multiline translations, embedded objects and editors that hide the caret may require Copy. Older Electron builds may accept only an empty paragraph. |
| Plain web, WPF and XAML fields | Direct edits require a writable value and exact text range. SignFlow can use paste for longer inserts before existing text. Search comboboxes and browser address bars have additional checks. |
| Other accessible text boxes and rich editors | With context off, SignFlow can use Ctrl+V when Windows exposes a stable, writable field with readable text. Some editors with multiple paragraphs qualify. If an edit control hides the caret, the app pastes at its current selection. |
| Unsupported destinations | Use **Copy text** if an app hides the field or its contents, blocks automated input or cannot confirm the edit. SignFlow refuses recognized sensitive and recipient fields. Labels can be incomplete. Never use the shortcut for secrets. |

With context off, double-tapping Caps Lock again or clicking ✓ captures the currently focused destination. SignFlow checks the application, field, contents and available selection again before writing. Keep the caret there until the edit finishes. An observed change after Finish invalidates the capture. A missing destination at Finish never falls back to the opening field.

SignFlow chooses one method before it writes. It can edit a field directly, type Unicode text or temporarily put the translation on the clipboard and press Ctrl+V. It tries to restore common formats up to 32 MB in total unless you copied something new. Large or app-specific formats can be lost. Clipboard managers may see the translation. SignFlow never presses Enter to submit a draft or retries a write automatically. Apps can reformat, reject or delay an edit. If confirmation fails, **check the field before pressing Alt+Shift+Z or choosing Copy text** to avoid duplicates.

## Install or roll back the earlier 0.6.3 private build

Use the same installer on Windows 10 or 11 for Intel or AMD x64, ARM64, or 32-bit x86 Windows 10. It includes all three versions and installs only the one for your operating system. You do not need to choose a processor type. Setup requires a Windows account allowed to install unsigned desktop apps. Windows in S mode is unsupported.

1. Download the private **SignFlow-0.6.3-Windows** artifact and extract it. Compare the checksum against both the independent release digest and the included checksum file.
   ```powershell
   Get-FileHash .\SignFlow-0.6.3-Setup.exe -Algorithm SHA256
   ```
2. Quit SignFlow from the tray if it is running. Install in the same Windows account. **Open SignFlow now** is checked by default. Choose **Finish** to launch, or clear the box to open it later from Start. Silent installations leave the app closed. The installer updates both the client and signing service. Do not uninstall first.
3. On a new PC, a connected installer needs no login or key. Only the owner configures the [shared service](shared-signing.md). See [first installation](onboarding.md#private-windows-live-preview). The installer includes its own Node runtime. No system Node installation or project directory is needed.
4. On an older live setup, keep the existing project folder for its settings and ledger. Setup preserves the old launcher for metadata and rollback. It updates the single shortcut to use the installed service. No separate patch is required. If the old settings are unavailable, restore the original files and reopen SignFlow. Missing or invalid settings never authorize a live request.
5. To roll back, quit SignFlow and run the previous verified installer. Earlier versions cannot use the new encrypted configuration. For a previous local setup, open the retained `SignFlowLauncher.exe` in the install folder with its original Node and project files. To restore the previous Start target, run the old matching checkout’s `./scripts/install-local.ps1 -Install` with its original verified stage and installer. Keep the usage ledger and preferences. Older versions may enforce the former cooldown.

## Automated checks

Use Node 22.14+ and PowerShell 7. In a clean checkout run `npm ci`, `npm run check`, `node tests/quick-bar.mjs` and `npm run test:packaged-camera`. Set `CHROME_PATH` to Chrome or install Playwright Chromium. Tests use isolated profiles, synthetic video, a local WebRTC peer and mocked recognition. The quick-bar fixture substitutes the camera only in a temporary test bundle.

The offline check also runs `node tests/quick-capture.mjs`. A 48-frame sequence begins immediately with a unique marker on every frame. A local WebRTC peer withholds admission until the camera is off. The test requires the first outgoing marker to be zero. It checks ordering, gaps and the last marker at the sender and receiver, allowing a few frames of loss over WebRTC. For the separate recognition study, see [First phrase tests](first-phrase.md).

The private Windows workflow verifies all three runtime architectures and the portable .NET helpers. On a hosted x64 Windows runner, it checks the real native helpers, sandbox and bar paints, the launcher, a fresh unsaved Notepad document, an isolated Edge address bar and synthetic Edge and Electron forms and a silent installation followed by an in-place reinstall with synthetic preferences. The x64 runner exercises both x64 and 32-bit Electron. A second job installs the same artifact on hosted Windows 11 ARM64, verifies the machine type and runs the bar checks on a disposable copy. A browser field warning means the helper declined the field and direct insertion remains unverified there. The workflow checks anonymous first-run setup, existing encrypted profile migration, service startup on each runtime, a legacy launcher pointing to a folder without source code, the staged allowlist, secret and fixture markers, NSIS checksum, payload digests and installed files. Only the installer and its SHA-256 file go into the private artifact. These checks do not measure signing accuracy or physical webcam behavior.

The form checks exercise the Windows helper against Chrome, Edge and Electron. Fixtures include subject, website, phone, search, collapsed autocomplete search, chat, comment and ordinary text fields alongside separate ProseMirror editors with and without a textbox role. They check edits, surrounding content and the absence of submission. Windows Forms checks cover single and multiline text boxes and RichTextBox replacement and Undo. These are local fixtures, so the checks do not claim support for every site or application.

A separate private Windows job installs a hash-pinned Comet build on an isolated runner. It clicks a URL, clears the field and opens a new tab. The new-tab test uses the staged shell, both shortcut callbacks, a synthetic camera, local WebRTC and a mock translation. All three cases check the exact inserted text and absence of navigation. A new stable download requires reviewing the new WinGet digest and updating the version and SHA-256 in `tests/windows-comet.ps1`. This job runs separately from packaging.

The tab-return checks use local ProseMirror pages in Chrome, Edge and Comet on isolated Windows machines. They use the Windows Caps Lock listener and key events, switch to a second tab, verify its foreground window and click back in the composer. They cover an empty placeholder, an editor recreated during the tab switch, a new caret and a selected word. They verify the resulting editor model, caret and surrounding text, an unchanged second tab and no submission. Recognition uses a local WebRTC peer. These tests use no signed-in ChatGPT account.

## Real ASL camera test

Prefer `npm run test:asl` when developing camera and bar changes outside CI. Use the same prerequisites as above plus curl and FFmpeg with HEVC decoding and libvpx-vp9. This command downloads one public 17 MB clip, verifies its SHA-256, strips audio and metadata, scales to 640 pixels wide at 24 fps and removes the downloaded file after decoding. The silent copy stays in memory for the tests. Run only where that download is permitted. The default offline suite and Windows CI use synthetic inputs.

The test plays a complete ASL sentence through the connected web bundle to a local WebRTC receiver, counts received frames and checks repeated starts, cancellation, stalled video and release. The bar uses the same clip for its motion indicator and interaction tests. A separate local receiver holds admission until the camera has stopped, then checks the start, middle and end of the buffered clip in sequence. Recognition is mocked. The scripted English results are test events and do not translate the clip. No webcam or paid recognition service is used. Do not upload the recording to a provider or include it in a package.

The clip is [2M-Flores ASL, dev sentence 903](https://huggingface.co/datasets/facebook/2M-Flores-ASL/blob/b450c1a427738e78f06362fc4619674f5d74f774/data/dev/dev_903_0.mov) from Meta, based on FLORES-200. [Dataset and license](https://huggingface.co/datasets/facebook/2M-Flores-ASL) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · Marta R. Costa-jussà et al., [2M-BELEBELE](https://arxiv.org/abs/2412.08274), 2024.

## Hands-on checks for the owner

Use an ordinary text document and a real **unsent** email draft with harmless sample text. Leave recipients empty. Do not send anything. Live checks can consume credits.

- At a caret, double-tap Caps Lock. Check the lock state is unchanged and the field keeps focus. Expect the roughly 160 × 40 bar, plus the rounded camera preview, above that display’s taskbar. Confirm camera startup without another click. Wait for **Sign now**, sign a short phrase, double-tap Caps Lock again and check for one insertion and camera shutdown.
- Select a phrase in the document. Repeat with Ctrl+Shift+Space. Check that only the selection changes. In the email body, expect a single edit if supported or an explicit Copy path. Verify the draft stays unsent.
- Cancel with × or Escape. Verify immediate camera shutdown and no late text. Switch fields during another take, then finish. Only the final field should change. Switch away from a draft and back before finishing and verify the new caret position. If you move again during translation, check for a safe review instead of an unintended edit.
- Finish without a field, click an empty Notepad document and press **Alt+Shift+Z**. Check for one insertion and no further camera use.
