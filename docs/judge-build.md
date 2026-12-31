# SignFlow 0.6.2 · Private judge build

[30-second rehearsal and exact labels](judges.md) · [Private Windows checks and setup](https://github.com/mikelord007/signflow/actions/runs/52900269258) · [Application commit](https://github.com/mikelord007/signflow/tree/6efd0158da6408e035b939225ee9fd9da4756fb1)

The saved judge folder contains the self-contained Practice HTML, the offline Chrome ZIP, a silent Maya walkthrough, a separate recovery rehearsal and checksums. Both videos show scripted examples with fictional content. The HTML needs no account, installation, camera, audio, server or network. The ZIP does not have a provider origin. Never present either as evidence of live ASL accuracy.

| Item | Main files | Evidence and limits |
| --- | --- | --- |
| Maya, no install | `packages/ui/workspace.tsx`, `tests/conversation-ui.mjs` | Fresh muted Chrome on Linux. With context off the reference is unresolved. The original Thursday source survives the new invitation and the link-request retake. Both invitation choices, Undo, double activation, one write to Maya, zero sends and a 320 px layout were checked. |
| Connected flow | `packages/ui/camera.tsx`, `tests/camera-ui.mjs`, `tests/caret-browser.mjs` | Muted Chrome with a simulated WebRTC peer exercised the connected web UI. A changed invitation closes the local preview and retains the code in the mounted panel. The extension separately tested real field selection and source changes on isolated pages. A focused editor that rebuilds its empty paragraph may expose a parent caret that cannot be targeted. |
| Missing detail | `packages/core/review.ts`, `packages/ui/{review,detail,quick-bar}.tsx` | Independent scripted, simulated camera and bar tests. Two distinct, aligned hypotheses must support the same deletion between matching anchors. No automatic repair, insertion or command. A fleeting opening or a loose paraphrase can be missed. Earlier readings can be wrong. Strict negation and restart checks remain separate. |
| One answer | `apps/extension/form.js`, `packages/ui/{form,avatar}.tsx`, `tests/{form-browser,avatar-ui}.mjs` | Support form, active tab, missing answer, changed target, exact excerpt, consent, stale response, playback failure, one re-sign, recheck and undo. The headless form test used the extension page when the side panel was unavailable. Generated signing used a synthetic playback fixture. Practice sends nothing. |
| How this worked | `packages/ui/take-report.tsx`, `tests/conversation-ui.mjs` | Time to final, staged events, context count, correction, Undo and reset. Elapsed time includes the user's own wait. Unknown input sources remain unverified. No persistent telemetry. |
| Windows | `tests/windows-forms.cs`, `tests/quick-bar.mjs`, `.github/workflows/windows-private.yml` | Isolated native Save As rejection and fresh capture. The bar retains recovery and blocks commands during review. See the linked run for Windows results. No owner desktop was used. |
| Camera transport | `packages/media/live.ts`, `tests/packaged-camera.mjs` | Linux Chrome 153 received 133 frames over 5.83 seconds from the [licensed 2M-Flores clip](chrome-iris.md). Local receiver and simulated recognition. Cleanup, ordered turns, inactive events, duplicates and Continue signing were checked. No gesture control or automatic segmentation exists. |
| Recognition evidence | [Prior controlled Windows results](first-phrase.md) and [standalone diagnostic](chrome-iris.md) | Previous Windows Electron and original-file calls used real IRIS with authorized footage. This release did not repeat paid recognition. No verified hard-capped local credential was available outside CI. Live standalone Chrome remains unverified on Mac, Windows and Linux. No fluent-signer evaluation. |

The countdown and explicit pause controls are outside this release. Continue signing retains its original behavior. Signed editing commands, broader calendar and quantity checks were set aside at private commit `baaf0bd`. Existing quiet-stream coverage and the developer-only diagnostic remain separate from release assets. No new rate trials, capture delay, codec changes or paid CI jobs were added. The store listing is unchanged. Publication and submission remain with the owner.

## Why the bar does not wait for an AI repair

The earlier 2.26 s median measured an additional GPT-5.4 review call. It was separate from Sign-Speak startup and finalization. A [private text-only study](https://github.com/mikelord007/signflow/actions/runs/52898597145) compared starting review early versus after finalization using archived timing from 28 takes across six licensed clips. Of those, 27 had usable drafts. All ten opening omissions came from the same difficult clip.

| GPT-5.4 setting | Median measured call | Opening suggestions out of ten omissions |
| --- | ---: | ---: |
| Low effort after the final | 2.42 s | 5 |
| Low effort started early | 2.35 s | 6 |
| No reasoning effort after the final | 0.84 s | 1 |
| No reasoning effort started early | 0.82 s | 1 |

Of 25 early low-effort calls, 15 were superseded by newer readings. Only two began before Finish. None of the six useful suggestions would have been ready at the final. The median remaining wait for those suggestions was **1.82 s**, estimated by replaying timestamps. This was a timing model, not an integrated desktop run or a general accuracy estimate. The previous study used 104 text-only requests at an estimated $0.24. No automatic repair model runs in the app. The shared Windows default stays Glimpse for interim readings and View for the final.
