# SignFlow 0.5.6 · First run

Open SignFlow on Windows, the Chrome panel, or the practice inbox at `/try`. The greeting appears on the first visit. **Skip tour** and **Open editor** remember completion for this client. **Quick tour** reopens it. The homepage stays accessible without a modal. Tour examples never read your screen or insert text into another app.

1. **Try the camera.** Choose a practice sign. Choose **Preview camera** to check your framing. With a live connection, choose **Start signing**, wait for **Signing**, sign, then choose **Finish**. Live recognition sends video directly to Sign-Speak, which permits training. Audio is never captured. The practice choice stays on-device and does not hint the answer to IRIS. A take can count even if canceled or unsuccessful. Local preview uses no takes.
2. **Use selected context.** Resolve “the second one” using a fictional invitation. In the real editor, select a passage in Chrome or supply specific details in Windows. Nothing automatically scans every window.
3. **Check a spelling.** Compare Myra with Maira in a sample email and choose one. Spelling changes require approval. Remembering a spelling is a separate action in the editor.
4. **Review meaning.** A simulated disagreement demonstrates why “can” and “can’t” need review. Live comparisons depend on suitable provisional and final text.
5. **Insert once.** Try the practice field. On Windows with local live signing enabled, tap Caps Lock twice. Your camera starts even if you haven’t selected a text box. Sign-Speak receives video only and may use it for training. The session request starts while the camera opens. On green, you can sign while SignFlow finishes connecting. Pending frames stay in memory until sent or canceled. A canceled take or failed camera can still use credits. One tick means wait. When the bar turns green with **Sign now** and two ticks, sign, then double-tap again or choose ✓ to finish and insert once. If you started without a field, click your destination and press **Alt+Shift+Z** while the result is open or within two minutes after it automatically hides. Idle prompts hide after five seconds by default. Choose a different interval or **Never** in **Settings & privacy → Quick signing**. On first use, a small preview above the bar shows your framing. **Hide** removes only the preview. To see it on every take, enable **Show my camera preview while signing** in **Settings & privacy**. A lower tick signals finish or cancellation. A spiral means the translation is processing. Cancel with × or Escape. Mute sounds or disable camera shortcuts in **Settings & privacy**. Each press must be short, with roughly 25–350 ms between taps. The watcher polls only the Caps Lock key. It does not intercept keystrokes or block normal toggles. For a verified rich editor, the separate insertion helper uses Windows Unicode input. Keep the field focused until insertion finishes. Ctrl+Shift+Space also works if available. Setting a custom shortcut stops the Caps watcher. Only one instance can own it. Chrome uses its toolbar action and browser shortcut.
6. **Explore other tools.** Try forms, missing thoughts, pinned comparisons and contact preferences. On hosted builds, try a paired phone and a confirmed avatar request. With live dictation active and an empty editor, **Use in editor** brings over the tour result. No tour text is stored after closing.

After the tour, try the [30-second invitation example](judges.md). In the practice inbox, turn on **Use context** and choose **Share “Call us to confirm”** to preview a written alternative. Open **More scripted examples**. **Try a restart** and **Try a long result** demonstrate review without a paid take.

## Practice ASL

Use your preferred hand. For an easy first phrase, try **Yes, thank you**. Pause briefly between signs. Review the meaning of the English result. A matching translation does not establish signing proficiency.

- [Hello · ASL University](https://www.lifeprint.com/asl101/pages-signs/h/hello.htm) shows a natural side-to-side greeting.
- [Yes · ASL University](https://www.lifeprint.com/asl101/pages-signs/y/yes.htm) shows a fist nodding at the wrist.
- [Thank you · ASL University](https://www.lifeprint.com/asl101/pages-signs/t/thankyou.htm) shows a flat hand moving from near the lips toward the other person.

## Private Windows live preview

For an existing live installation, follow the [private upgrade and rollback guide](quick-signing.md#install-or-roll-back-the-private-build). A fresh installation starts in practice mode. To enable live translation on the same Start menu shortcut, configure a local broker with Node 22.14+, this trusted checkout, a private provider key, a confirmed provider spending ceiling without additional allocations and a durable local ledger. Set SIGNFLOW_TAKES to a positive number or choose `unlimited` for local takes without a lifetime count. Provider charges and limits still apply. The updated local service allows one active session at a time without a per-minute limit on owner starts. The editor and shortcut share the configured allowance. An early cancellation or failed connection can still count. Keep the checkout and Node at their original paths. Do not share the local launcher or credentials.

The installer selects the native Windows runtime automatically. Only the optional developer setup for a new local broker requires a checkout and matching build files. Build on x64 Windows with PowerShell 7 and the tools in the README. For another architecture, copy the trusted checkout, release installer and matching build stage to the target PC before running the local setup steps there. Use a compatible Node.js installation on that PC and configure the private environment there.

```powershell
npm run check
npm run package:win

# On the target Windows PC
./scripts/install-local.ps1 -CheckOnly
Start-Process ./release/SignFlow-0.5.6-Setup.exe -Wait
./scripts/install-local.ps1 -Install
```

Open **SignFlow** from Start. Live and practice modes use the same installation and profile. The key stays in the checkout-side Node process. The app receives a short-lived local capability over a private pipe. It can check the remaining general allowance, mint a one-use credential and release its reservation. No avatar or phone routing is available in local mode. Access lasts up to one hour. Quit the live app through its tray menu and reopen it from Start to renew. Restarting does not refill the allowance.

To disable local recognition, quit SignFlow through the tray and run `./scripts/install-local.ps1 -Uninstall`. SignFlow, preferences and the usage ledger are retained.

## Verification

Run `node tests/tour-ui.mjs` for first run, repeat visits, synthetic capture, cancellation, late events, draft handoff, practice prompts and optional lessons at 320 pixels. Run `node --test tests/desktop-local.test.mjs tests/caps.test.mjs` for the local session bridge and shortcut lifecycle. Packaging also runs native gesture timing tests. The browser tests use synthetic media and stubbed service calls. Confirm physical webcam behavior and real key timing with the owner. A Windows destination losing focus can block insertion. Check the field and use Copy if that happens.
