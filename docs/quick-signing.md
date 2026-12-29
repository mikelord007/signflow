# SignFlow 0.5.1 · Quick signing on Windows

Launch **SignFlow** from Start. With the local live connection active, place the caret in a supported field or select text. Double-tap **Caps Lock** or press **Ctrl+Shift+Space**. The small bar appears above the taskbar on the field’s display. Signing starts as soon as camera access and the connection allow it. Wait for the moving bars before signing.

**Live signing sends video to Sign-Speak**, which may use it for training. The microphone stays off. Even canceled or unsuccessful sessions can use credits. Get permission from everyone in view. Turn off **Start live signing with the shortcut when connected** in **Settings & privacy** to disable camera shortcuts. The editor still has independent camera controls.

- Choose **✓** once to stop recording and accept the translation. A questionable result or an automatic timeout can require review. Check the text before choosing **Insert text**.
- Choose **×**, press **Escape** or repeat the shortcut to cancel before insertion. Another app can reserve Escape, so keep the other two options in mind. Cancellation cannot undo an edit that already started.
- Right-click the bar and choose **Open editor** to stop quick signing and use the editor. The compact controls respond to the pointer while the original field keeps keyboard focus. Review and Copy can take focus.
- If the field cannot be captured, the shortcut will not automatically open the camera. With live signing enabled, **Sign for copy** starts a separate take explicitly. An offline installation can use the editor. A hosted connection requires an access code.

## Where insertion works

| Destination | Requirements and limits |
| --- | --- |
| Windows Edit and Unicode Rich Edit | Supported editable controls with readable text, selection and field identity. Caret insertion and selection replacement use a single native edit. |
| Chrome, Edge and Electron on Windows | Requires a named or identified plain Edit in a Chromium document with a writable UI Automation value and an exact text range. The Windows adapter can append or replace up to the end. Before existing text it only replaces a selection with text of equal or shorter length because UI Automation cannot reliably report the length limit. Multiline output needs evidence of existing line breaks. Some browsers, app versions and editors do not expose these properties. |
| Chrome side panel | Target an ordinary text/search input, textarea or simple editable paragraph. A selection must fit within one text run. Basic emphasis, sibling paragraphs and empty paragraphs with a line break are supported. Use the toolbar action and **Target field**. This adapter is separate from the Windows shortcut. |
| Other fields | Use Copy for complex rich editors, embedded objects, cross-format selections, unavailable accessibility data or unverified destinations. SignFlow refuses recognized sensitive and recipient fields. Field labels and accessibility metadata can be incomplete. Never use the shortcut for secrets. |

SignFlow checks the original application, field, selection and contents again before writing. An observed change of destination invalidates the capture. It never types keystrokes, submits the form, sends the message, changes the clipboard automatically or retries a write. Windows applications can independently reformat, reject or delay updates. If confirmation fails, **check the field before choosing Copy text** to avoid duplicates. A successful accessibility read cannot certify the conversation or recipient.

## Install or roll back the private build

1. Keep the previous verified installer, its checksum and your trusted local checkout, launcher and ledger. In the private GitHub Actions run, check the commit and download **SignFlow-0.5.1-Windows-x64**. Extract the ZIP. Compare the digest printed below with the independently reported installer SHA-256 and the adjacent .sha256 file. Stop if either differs.
   ```powershell
   Get-FileHash .\SignFlow-0.5.1-Setup.exe -Algorithm SHA256
   ```
2. Quit SignFlow from the tray. If device policy permits this unsigned preview, run the verified installer in the same Windows account. No uninstall or local rebuild is needed for an existing live installation. Open **SignFlow** from Start after setup. A fresh install starts in practice mode. See [local live setup](onboarding.md) for a new broker.
3. The per-user install keeps the single existing launcher shortcut, profile and broker paths. Keep Node and the private checkout in place. A missing shortcut-camera preference defaults on. 0.5.0 saved the same **no** for an unchecked remember box and an explicit opt-out. Both stay off, as do **ask** and unreadable or unknown settings. Check **Settings & privacy** once after upgrading.
4. To roll back, quit from the tray and run the previous verified installer over the same installation. The old 0.5.0 installer resets the Start link to practice mode. If needed, run `./scripts/install-local.ps1 -Install` from the retained matching 0.5.0 checkout with its original verified stage and installer. Do not delete the profile, ledger or local configuration.

## Automated checks

Use Node 22.14+ and PowerShell 7. In a clean checkout run `npm ci`, `npm run package:chrome`, `npm run check`, `node tests/quick-bar.mjs` and `npm run test:packaged-camera`. Set CHROME_PATH to a testing browser with unpacked extension support and EXTENSION_DIR to the absolute path of .work/verified-extension. Tests use isolated profiles, synthetic video, a local WebRTC peer and mocked recognition. The quick-bar fixture substitutes the camera only in a temporary test bundle.

The private Windows workflow checks the real native helpers, sandbox and bar paints, the launcher, synthetic Edge and Electron forms and a silent installation followed by an in-place reinstall with synthetic preferences. A browser field warning means the helper declined the field and direct insertion remains unverified there. The workflow checks the staged allowlist, secret and fixture markers, NSIS checksum, payload digests and installed files. Only the installer and its SHA-256 file go into the private artifact. These checks do not measure signing accuracy or physical webcam behavior.

## Real ASL camera test

Prefer `npm run test:asl` when developing camera and bar changes outside CI. Use the same prerequisites as above plus curl and FFmpeg with HEVC decoding and libvpx-vp9. This command downloads one public 17 MB clip, verifies its SHA-256, strips audio and metadata, scales to 640 pixels wide at 24 fps and removes the downloaded file after decoding. The silent copy stays in memory for both tests. Run only where that download is permitted. The default offline suite and Windows CI use synthetic inputs.

The test plays a complete ASL sentence through the packaged Chrome camera path to a local WebRTC receiver, counts received frames and checks repeated starts, cancellation, stalled video and release. The bar uses the same clip for its motion indicator and interaction tests. Recognition is mocked. The scripted English results are test events and do not translate the clip. No webcam or paid recognition service is used. Do not upload the recording to a provider or include it in a package.

The clip is [2M-Flores ASL, dev sentence 903](https://huggingface.co/datasets/facebook/2M-Flores-ASL/blob/b450c1a427738e78f06362fc4619674f5d74f774/data/dev/dev_903_0.mov) from Meta, based on FLORES-200. [Dataset and license](https://huggingface.co/datasets/facebook/2M-Flores-ASL) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · Marta R. Costa-jussà et al., [2M-BELEBELE](https://arxiv.org/abs/2412.08274), 2024.

## Hands-on checks for the owner

Use an ordinary text document and a real **unsent** email draft with harmless sample text. Leave recipients empty. Do not send anything. Live checks can consume credits.

- At a caret, double-tap Caps Lock. Check the lock state is unchanged and the field keeps focus. Only the roughly 160 × 40 bar should appear above that display’s taskbar. Confirm camera startup without another click. Sign a short phrase, choose ✓ once and check for one insertion and camera shutdown.
- Select a phrase in the document. Repeat with Ctrl+Shift+Space. Check that only the selection changes. In the email body, expect a single edit if supported or an explicit Copy path. Verify the draft stays unsent.
- Cancel with ×, Escape or the same shortcut. Verify immediate camera shutdown and no late text. Switch fields during another take, then finish. Neither field should change. Check the translation is available to copy.
