# Standalone Chrome first-second diagnostic

Run from the repository root on a private machine with Node 24, dependencies from `npm ci`, PowerShell 7 (`pwsh`) and a compatible Chrome for Testing executable. Set `CHROME_PATH` to its absolute path or install the Playwright browser with `npx playwright install chromium`. Record which browser you ran. The ASL option also needs HTTPS access to Hugging Face, curl and ffmpeg with libvpx-vp9.

## Simulated recognition

```sh
node --test tests/chrome-iris-stats.test.mjs
node tests/chrome-iris.mjs
node tests/chrome-iris.mjs --asl-sample
```

The default uses a moving shape, a local WebRTC peer and scripted recognition. The last command downloads the authorized clip for the same local receiver. Neither command calls Sign-Speak. The clip is [Meta 2M-Flores ASL, dev_903_0](https://huggingface.co/datasets/facebook/2M-Flores-ASL/blob/b450c1a427738e78f06362fc4619674f5d74f774/data/dev/dev_903_0.mov), Costa-jussà et al., [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The existing fixture checks size and SHA-256, strips audio and metadata, transcodes once to 24 fps and removes the source. All three turns use the same in-memory clip scaled proportionally to a 640 × 480 canvas. No personal webcam, account or tab is used.

## Paid local trial, opt-in only

Use only outside CI with explicit authorization to send this clip to Sign-Speak and a dedicated temporary key with a provider-enforced hard spending limit within the approved budget. Skip the live test if you cannot enforce that limit. Supply `SIGN_SPEAK_BENCHMARK_KEY` privately via the process environment. Never put the value on the command line, in a log, or in the repository. Disable debugging, traces and recording. The confirmation flag attests to the external cap. The script cannot inspect the account's balance or enforce a dollar cap.

```sh
node tests/chrome-iris.mjs --live --asl-sample --confirm-capped-key
```

At most two one-session brokers and three manual turns run per invocation. Each broker binds to loopback with a random access code, an extension-specific allowed origin and an in-memory allowance. Only the broker receives the long-lived key. Playwright routes the package's reserved test origin to the broker. Live media goes to Sign-Speak via WebRTC. The test uses the standalone session defaults of Glance final and Glimpse interim at 3 Hz. It does not change SDP, codec, sender hints, capture policy or the Windows model. A new invocation can cost more. Revoke the temporary key after use.

## Reading the output

The test rebuilds and verifies a temporary Chrome ZIP, loads the verified extension in a fresh profile and drives its capture controls. It removes temporary profiles and package files on exit. Output contains counters and timings, with no transcripts, credentials or raw traffic.

- `fresh` starts playback at the first Signing cue. `established` uses Continue signing on that connection with a newly opened camera. A missing continuation window, for example when the first final wins the race, can leave this turn unknown. `coldWithLead` uses a separate fresh profile and holds the first still frame an extra 600 ms after readiness. Only the diagnostic adds this lead-in.
- Times are milliseconds. Admission is measured from just before Start signing. Start acknowledgement, first interim and final are measured from the outbound recognition start. Final is also measured from recognition stop. Playback delay is relative to the observed Signing cue.
- `recognitionFirstSecond` and `videoFirstSecond` start at the outbound recognition start and clip playback respectively. Each uses the same outbound RTP stream at both boundaries. The test computes kbit/s from the change in bytes sent times eight divided by elapsed milliseconds and reports actual duration, frames sent and codec. Missing or unreliable values are null. A reused connection needs no new admission. Sign activity detection is inapplicable to manual turns.
- Live `meaningMarkers` are approximate English lexical matches for the five [public reference concepts](first-phrase.md). A match can miss negation or misread meaning. A non-match can be a paraphrase. Neither establishes accuracy. Simulated results and missing finals have no meaning score. Check that playback completed, the peer closed, all camera tracks ended, the lease was released and the provider DELETE status succeeded. Treat incomplete trials as inconclusive.

## Evidence

One Linux Chromium 153.0.8010.12 run of the verified package used the human ASL clip with **simulated recognition**. The local peer negotiated VP8. Each connection closed with one lease released, DELETE 204 and all camera tracks ended.

| Turn | First second from recognition start, kbit/s | First second from playback, kbit/s | Playback frames |
| --- | ---: | ---: | ---: |
| Fresh | 404 | 404 | 23 |
| Established | 1,067 | 1,067 | 23 |
| Cold with lead-in | 533 | 1,229 | 26 |

These figures check instrumentation on one local machine. The fixture scripts interim and final times. No tuning or accuracy claim follows from them.

| Platform | Packaged Chrome against live IRIS |
| --- | --- |
| macOS | Unverified |
| Windows | Unverified. The [earlier Windows study](first-phrase.md) used Electron. |
| Linux | Unverified. Synthetic input and the human clip passed with the local receiver. |

No paid run or fluent signer review was performed for this diagnostic.
