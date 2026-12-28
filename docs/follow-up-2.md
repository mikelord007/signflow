# SignFlow 0.4.0 · When the conversation changes

The private preview contains an offline practice page, a standalone Chrome extension and an unsigned Windows installer. The Windows app on the development machine has a local recognition connection. The archive contains no provider credentials. No store listing, review or public endpoint changed.

### Try the changing invitation in 30 seconds

Open `SignFlow-0.4.0-Practice.html` and choose **Try the demo** and **Skip tour**. This optional walkthrough uses scripted text and no camera or credits.

1. **0–10 seconds** — Choose **Start scripted take**, then **New message arrives**. Maya has offered a different pair of times in the same conversation.
2. **10–20 seconds** — Compare the highlighted options. The original second choice is still Thursday at 3 PM. Choose **Use new options** and inspect **Monday at noon** to see the exact source.
3. **20–30 seconds** — Choose **Approve reply**, then **Insert into Maya’s reply**. Check the single copy in the fictional composer. Nothing is sent.

Choose **Reset** and repeat with **Reply to original** to keep Thursday. An edit after approval requires another review. **Cancel** keeps a draft available to copy.

## Other examples

- **Written confirmation** — Reset, turn on **Use context** and choose **Share “Call us to confirm”**. Inspect the highlighted phrase and choose **Ask to confirm in writing**. Check the preview, add it once, then undo. The original translation stays intact. The rule is deliberately narrow and English-only. Negative, optional, email and video-call examples are covered by tests.
- **Review a take** — Open **More scripted examples** and try **Try a restart**. Keep either phrase, preserve both or edit. Only adjacent finalized phrases from one take qualify. Undo restores the text. Try **Try a long result** to review a 32-word result from a scripted two-second take. Review, keep or re-sign before polishing. Unknown duration disables the speed check. Defaults in `packages/core/review.ts` flag at least 24 words above nine words per second or repeated clauses with at least five words and four distinct words, three times. These prompts leave the final decision to the writer.
- **Sign to find** — Choose **Change times → Returns policy → Use this passage**. Compare the 14-day refund and 30-day exchange quotes. A generic return-window question asks you to choose. An unsupported question can become a draft. In a connected editor use **Context → Use incoming text → Sign to find** and sign or type the question. This searches the explicitly shared passage locally.
- **Chrome** — Use the toolbar action on an ordinary disposable page. In **Context**, preview a selected invitation, choose **Use two times**, then explicitly select a second invitation and choose **Refresh invitation**. Retarget the original composer and approve the reply. Changed or missing evidence can leave a draft available only to copy. In a supported rich composer, choose **Place cursor again**, move the caret by mouse or keyboard within 15 seconds and confirm with **Insert here**. A click alone never inserts.
- **Windows** — Focus a supported native Edit field and tap Caps Lock twice. Ctrl+Shift+Space is the fallback. Review the captured application and insert once. The panel minimizes so Windows can restore focus. If the field, its contents or selection changed, inspect the field and use Copy. A manually pasted message cannot prove thread identity. Use Copy when original-thread verification is unavailable.

## Verification

| Environment | Checks and observations |
| --- | --- |
| Automated core and browser checks | TypeScript passed. All 119 Node tests and 30 Chromium field tests passed. Separate end-to-end suites also ran. |
| Standalone practice file on Windows | A clean session exercised both answers, original time while pending, explicit approval, unrelated manual edits, correction, Undo, stale final after reset, context off, cancel, changed destination and duplicate clicks. Each successful reply changed the field once. No network requests or submits. The written alternative, both policy windows, clarification, unsupported questions, restart and long-result review passed, including a 320-pixel layout check. |
| Chrome 159 on Windows | Tested the extracted preview ZIP in a separate profile with a real toolbar grant and side panel. Both invitation paths, source and target changes, Copy-only protection across repeated tab switches, two tabs, two drafts, keyboard and mouse recovery, Escape, timeout guards, navigation, recipients, duplicate confirmation and no submission were covered. Tested plain fields and supported contenteditable structures. Complex layouts and unsupported controls use Copy. |
| Existing flows | Tour, skip and reopen, spelling, saved preferences, interim disagreement, missing thought, re-sign, two pinned products, selected form fields, undo, changed values, denied camera, optional replay and deletion, avatar consent and playback passed with isolated fixtures. Phone pairing used two browser contexts and a local relay with simulated recognition. |
| Windows x64 | Verified the NSIS checksum and 87 payload files, upgraded the per-user app and enabled local mode on the single Start shortcut. Native timing, recipient, sensitive-field, focus, placement and length tests and the hidden Electron renderer and preload smoke passed. Automated key events exercised double Caps Lock and the fallback on the installed app. A disposable multiline Windows Forms editor received both lines in one change and native Undo restored its original text. The helper also declined unavailable targets. |
| Placement | Windows uses the verified field rectangle when opening a hidden panel. Tests cover manual placement, tight space and multiple displays. Visible panels stay put. Chrome uses its side panel. Wide practice layouts keep the source visible during capture. No screen scanning. |

### Camera and translation evidence

- **Packaged synthetic camera** — A separate ZIP built with the same packager and a reserved `.invalid` service origin used an authorized synthetic signing clip. Local WebRTC video and ordered data channel transport passed with one session and two turns. The second turn started before the first final. The UI retained order through duplicate and out-of-order finals, allowed edits and stopped the camera on cancellation, stalled video and normal completion. Recognition events were simulated outside the app. The offline release ZIP contains no provider simulator.
- **Physical camera** — An isolated Windows preview with external requests blocked delivered 31 frames at 640 × 480 over about 3.4 seconds. No microphone track was requested. Capture stopped. No room video was saved or sent.
- **Live provider with synthetic input** — Sign-Speak generated a synthetic avatar. An isolated Windows onboarding test received editable English from IRIS. An early two-turn trial missed a complete result. After waiting for the stop acknowledgement, a live session produced both ordered finals. The second start was about 0.27 seconds before the first final. Both local camera tracks stopped and the app released its lease with HTTP 204. A separate provider DELETE returned HTTP 401 after peer closure. Remote cleanup could not be independently confirmed.
- **Real signers** — No human signer evaluation or recognition accuracy measurement. The camera check, scripted responses and synthetic signing exercise different parts of the product.

## Reproduce on Windows

Use Node 22.14 or newer, Chrome, PowerShell 7 and the Windows packaging prerequisites in the [README](../README.md). Run from the repository root in an offline build environment. The optional synthetic-clip command requires a separately authorized local fixture and never reads a provider key.

```powershell
npm ci
npm run package:chrome
$env:EXTENSION_DIR = (Resolve-Path .work/verified-extension).Path
npm run check
npm run test:packaged-camera
# Optional with an authorized synthetic .work/test-avatar.mp4
node tests/packaged-camera.mjs --synthetic-avatar
./scripts/desktop.ps1 -Smoke -SkipInstaller
npm run package:win
./scripts/install-local.ps1 -CheckOnly
```

For a focused retest after building, run `node tests/conversation-ui.mjs`, `node tests/recovery-ui.mjs` and `npm run test:browser`. See [local setup](onboarding.md) for live Windows testing. Connected tests require a confirmed provider spending ceiling and consent. No live test is part of the offline suite.

## Changes and limits

| Area | Main files |
| --- | --- |
| Evidence, editing, recovery, local search | `packages/core/{conversation,draft,find,review}.ts`, `packages/ui/{workspace,conversation,find,caret,review,writing,camera}.tsx`, `platform.ts` and styles |
| Capture and deployment | `packages/media/live.ts`, `apps/api/server.mjs`, `apps/web/site.tsx` and version manifests |
| Chrome | `apps/extension/{platform,target,form}.js` |
| Windows | `apps/desktop/{Caps,Target,LiveLauncher}.cs`, `guard.cjs`, `main.cjs`, `preload.cjs`, `setup.nsi` and `scripts/install-local.ps1` |
| Tests | `tests/conversation*`, `recovery*`, `caret-browser.mjs`, `packaged-camera.mjs`, browser, extension, forms, live, Caps and desktop tests |
| Guides | README, judge guide, onboarding, release record, store notes and this report |

Run `git diff --name-only 60f5cc6 HEAD` for the exact file list at this release. Artifacts under `release/` are local. See `SHA256SUMS.txt` for checksums.

Mac Chrome, physical phones, a human using the keyboard, real third-party mailboxes, an installed uninstall cycle and the hosted production flow were not verified in this pass. Phone and avatar services require a connected deployment. The local Windows launcher enables recognition only. The store and hosted release still require a protected HTTPS endpoint, a clean connected-package test, verified publisher access and final privacy and distribution checks. Keep any existing review intact.
