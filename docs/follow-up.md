# SignFlow 0.2.0 · Private preview

December 24, 2026. The original 0.1.0 artifacts and session API remain available. No hosted deployment, store review, public listing or contest submission was performed. The packaged previews run offline. Live controls require a separately configured build. Start with the [two-minute walkthrough](judges.md).

## What was exercised

The web column covers Chrome 159 on Windows, including the configured test harness. “Working” describes the tested path only. “Partial” identifies a narrower implementation or a missing integration check. The Chrome column refers to the actual extracted offline ZIP on Windows. Mac Chrome and physical phones remain unverified. The Windows column refers to Electron.

| Capability | Web | Chrome side panel | Windows | Limits |
| --- | --- | --- | --- | --- |
| Compare provisional and final phrases | Working | Partial | Blocked | Real WebRTC plus scripted disagreements. Stable aligned phrases only. A resolution is required before insertion. |
| Recover a thought | Working | Partial | Blocked | Typed gaps tested in practice, signed gaps with simulated events. Movement hints require segment alignment and local motion. No inference from a pause alone. |
| Replay a take | Working | Unverified | Blocked | Actual MediaRecorder with synthetic input. Up to three local clips, 12 MiB each for five minutes. Approximate intervals or full takes. No phone replay. |
| Support answers | Working | Working | Partial | Fictional five-field support example and three real Chrome controls in a disposable page. Windows provides one verified native write at a time or Copy. No automated submission. |
| Task spellings | Working | Working | Blocked | Explicitly approved text, pins and locally saved words. Chrome uses the target origin. Windows uses the target process name. Conservative spelling heuristics can miss variants. |
| Communication preferences | Working | Partial | Blocked | Explicit local save, preview, override and removal. Saved lines are shared across tasks within each client. Browser storage policy may prevent persistence. |
| View in ASL | Partial | Partial | Blocked | Real generation verified separately from simulated UI playback. Web invitation, Chrome selection or manually supplied excerpt. Windows accepts manual text. No automatic inbox retrieval. |
| Framing | Working | Unverified | Blocked | Synthetic camera preview, lighting and movement cues, close and track reuse. No physical camera tests. |
| Phone as camera | Partial | Unverified | Blocked | [Two isolated browser contexts](phone.md), real relay and mocked recognition. Code pairing only. HTTPS, real mobile permissions and device interruptions need field tests. |

The shared editor and form logic run locally. Form proposals use a bounded set of support categories and English patterns. Unknowns stay empty for review. Approvals bind to the proposed value and evidence. Recheck each answer, especially negation and dates. A submitted website can implement its own side effects on input. SignFlow does not press keys or submit forms.

## Reproduce without credits

From a clean checkout use Node 22.14+, PowerShell 7 and Chrome. See [the setup guide](../README.md) for Windows build prerequisites. Leave the public origin unset. Tests use disposable profiles, synthetic streams and mock service responses.

```powershell
npm ci
npm run check
npm run package:win
$env:EXTENSION_DIR = '.work/verified-extension'
node tests/browser.mjs
node tests/form-browser.mjs
Remove-Item Env:EXTENSION_DIR
```

- TypeScript, 83 Node tests, 16 Chrome field tests and the six browser workflows passed. Coverage includes denial, cancellation, stale events, signed range repair, unsupported fields, aborted avatar jobs, consent, pairing expiry and disconnect.
- The extracted 16-file Chrome ZIP passed manifest and secret checks. A real toolbar action opened the side panel. Tests covered 320-pixel width, navigation, evidence across two tabs, manual insertion, three-field filling, partial failure and guarded undo. The site and local HTML were checked separately.
- Windows field guards and hidden Win32 Edit replacement passed. The unsigned installer passed checksum and 84 payload checks. The optional `./scripts/desktop.ps1 -Smoke -SkipInstaller` could not start a sandboxed renderer. This host has a restricted Windows token. A fresh Electron 32.3.3 control without SignFlow also failed with code 49. No install, upgrade or uninstall was attempted.
- The [privacy page](../apps/web/site.tsx), [store notes](store.md) and [judge guide](judges.md) describe the data flow and review steps.

## Separate authorized provider verification

No physical camera, human footage, production credentials in the client, or user documents were used. No human signer feedback was collected. The owner authorized up to USD 5 for synthetic tests. The provider usage response reported 0.216 credits for four Glance requests and 0.124 for two SLG requests, approximately USD 0.085 at USD 0.25 per credit. This is an estimate, not a billing statement.

- Checked supported models and the [REST](https://api.sign-speak.com/v1/openapi.json) and [event](https://api.sign-speak.com/v1/asyncapi.json) schemas. SLG 3 generated a 2.925-second avatar fixture. A Glance batch round trip using its temporary URL returned nonempty text without a hint. There is no batch fallback in the product. A separate short selection using the avatar service adapter returned an MP4.
- A local test harness served the web client, supplied an avatar through a canvas stream and minted an ephemeral credential server-side with the application settings. This isolated test replaced the session mint route only for testing and did not establish production budget enforcement. Recognition used real Sign-Speak WebRTC. The first short setup limit expired. A subsequent call took 46.6 seconds to connect. After sending late ICE candidates via PATCH, two runs took about 7.1 and 7.6 seconds. These timings are individual observations.
- The last take produced four provisional updates and one final reading 1.4 seconds after Finish. The invitation matched, the fictional reply was inserted, the track ended, the peer closed and DELETE returned 200. Earlier recognition wording varied. The synthetic fixture was deleted. This exercise does not establish accuracy for human signing.
- To repeat on an authorized connected build, confirm the provider cap, fund a small test allowance and use the [live walkthrough](judges.md) with an approved source. Check counts before and after. Use a synthetic video as the browser's test camera when consent covers synthetic material only. Never publish test credentials, recordings or signed URLs.

## Artifacts and remaining gates

The release directory includes the source ZIP, standalone practice HTML, Chrome ZIP, unsigned setup, screenshots and SHA256SUMS.txt. The source ZIP records the commit through Git archive. Keep 0.1.0 unchanged and use the same store item for authorized updates.

| 0.2.0 preview | SHA-256 |
| --- | --- |
| Chrome ZIP | `d4d902816d567e1f81676e0c33a320d345fd82656871127337641e55a7a63809` |
| Practice HTML | `492ee9186a38b34528ea59e0afe0dc75a60eed40ac164e6e240cd9c0324703aa` |
| Windows setup | `1c7576c1f66a14d1f43251d8415de98196bf81097d4d44697f2020de3015bc71` |

Before publication, follow the [release gates](release.md). Verify a hard provider spend ceiling, deploy the protected service on HTTPS with exact origins and independent judge allowances, then test the connected package end to end. Update Electron and verify installed lifecycle on a suitable Windows host. Test Mac Chrome and a physical phone. Obtain permission for any human signing, conduct signer review and confirm publisher details and owner authorization. The versioned local route alone does not freeze a deployment.
