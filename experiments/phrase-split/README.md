# Automatic phrase boundaries in SignFlow

This branch is an isolated Windows research prototype. Do not distribute its renderer. The normal SignFlow 0.6.1 build does not include this behavior.

## Decision

Keep the uninterrupted take. In the matched comparison, automatic splitting preserved more details in zero cases, tied in five and lost information in seven of twelve clip and model pairs. Two ties were the apartment control, which never triggered a split. Both models missed the tornado explanation in every condition. Each method was tried once per clip and model in this comparison. These are exploratory scores against the dataset English prompts. They do not measure accuracy across ASL users.

| Reference details | View whole | View split | View hold | Glance whole | Glance split | Glance hold |
|---|---:|---:|---:|---:|---:|---:|
| Apartment (2) | 2 | 2 | — | 2 | 2 | — |
| Fairness (2) | 2 | 2 | 1 | 2 | 1 | 2 |
| Booking (3) | 3 | 1 | 2 | 3 | 1 | 1 |
| Support (2) | 2 | 1 | 1 | 2 | 1 | 1 |
| Treatment (2) | 2 | 0 | 0 | 2 | 0 | 0 |
| Tornado (5) | 0 | 0 | 0 | 0 | 0 | 0 |
| Details preserved | 11/16 | 6/16 | 4/14 | 11/16 | 5/16 | 4/14 |

For the five clips tested with a hold, uninterrupted takes scored 9/14 on each model. The unpadded split scored 4/14 on View and 3/14 on Glance. The hold recovered the fairness opening on Glance, but View changed a lack of understanding into disagreement. The earlier Cloudflare comparison lost the opening of that clip even without splitting on both models, so the problem is intermittent.

A pause can fall inside a thought. Both split models lost who was supposed to support whom. One View split in the first run and one View hold in the matched run added an emergency instruction to an airline reservation. No emergency action ran. A plausible partial transcript is unsafe to insert automatically.

| Median Windows timing | Whole (12) | Split enabled (12) | Hold (10) |
|---|---:|---:|---:|
| Shortcut to green | 489 ms | 510.5 ms | 487.5 ms |
| Camera to green | 106 ms | 128 ms | 98.5 ms |
| Finish to displayed result | 6.35 s | 9.11 s | 8.03 s |

A split introduced a median gap of 1.61 seconds between recognition turns on the ten actual cuts. Server admission varied even on the uncut control. The difference in total wait cannot be attributed solely to splitting. The release is unchanged.

## Scoring

The [trial data](comparisons.csv) include exact provider finals verified against the UI. Only the complete comparison has scores. Each of the following details earns one point if clearly expressed and uncontradicted. Paraphrases count. No credit depends on guessing how to connect unrelated fragments. Check for invented content separately.

- Apartment — nobody present, inside an apartment.
- Fairness — something made no sense to the signer, it was unfair.
- Booking — book tickets, by phone, directly with the airline. A separate mention of a call does not establish a phone booking. Giving directions to the airline does not establish direct booking.
- Support — the signer feels happy, others are willing to support the signer.
- Treatment — a request for others to treat us, in the same way we treat them.
- Tornado — a tornado, a spinning column or funnel, low pressure, air drawn inward, air drawn upward.

The hold variant can be reproduced from this branch with `git apply experiments/phrase-split/hold.patch`. Revert with `git apply -R experiments/phrase-split/hold.patch`. This changes only the frames immediately before the first stop.

## How the test works

The shipping quick bar begins capturing before the provider admits a session. The prototype looks at frames that have already been captured but have yet to be sent. It keeps the start cue tied to the first buffered frame. There is no extra startup timer. It never opens another camera or asks for a session per phrase.

After the first frame, the test samples a 160 × 120 image and counts pixels whose luminance changed appreciably. A local dip in activity must have significant motion on both sides and sustained motion afterward. The detector needs 850 ms of already buffered video after a candidate and at least 1.7 seconds between initial activity and the candidate. If playback has passed or is about to pass the proposed boundary, it skips that candidate. The first qualifying boundary wins. A long-held sign, a change of signer or camera movement can fool this detector. The thresholds were developed with motion summaries from the same six clips, so this is an exploratory comparison.

The sender pauses at the cut. After 150 ms to let the outgoing media reach the peer, it requests a final for the first part. On receiving both the matching stop acknowledgement and the first final, it starts a second recognition turn and resumes the queue in order. Camera capture can continue until the user stops. Once the last frame has drained, the sender ends the second turn. The client joins the final strings in order, retaining any nonempty part for review and ignoring interim guesses. A split flags the text for review. The prototype does not know whether the signer's intended sentence is complete.

## Evaluation

- [First Windows run](https://github.com/mikelord007/signflow/actions/runs/52880511721) used Cloudflare. Fifteen sessions completed. Nine attempts were denied when the shared service reached its lifetime limit. The HTTP 429 responses are not recognition results. Use a dedicated benchmark credential for future research.
- [Matched Windows comparison](https://github.com/mikelord007/signflow/actions/runs/52881212167) used dedicated test credentials, issuing ephemeral sessions with the normal model configuration. These runs used the original 0.6.1 installer, the split test renderer or a variant that repeated the last frame for about 450 ms at the boundary. The hold variant was omitted on the apartment control. Test order varied by clip and model. Each trial used a separate fresh process. Source video timing, automatic framing, capture options and end padding were held constant.
- Source material was the six original [2M-Flores ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL) clips from Meta, Costa-jussà et al., [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The [manifest](clips.json) contains English prompts and hashes. The test verified each file, discarded audio, scaled to fit 640 × 480 at 30 fps, and used it as a virtual camera. Finish was triggered 450 ms after the source ended. No reference text was provided to the models. The test deleted media files from the machines. Provider retention is separate.
- Timing covers the Windows shortcut script to the green bar and the Finish click to the UI result. Timing includes process scheduling and network variation. An individual run cannot establish latency equivalence.

## Offline checks

Run on the prototype branch with Node 24, npm dependencies and Playwright Chromium.

```sh
npm run typecheck
node --test tests/*.test.mjs experiments/phrase-split/pause.test.mjs
node tests/quick-capture.mjs
```

The loopback test sends a numbered synthetic sequence with a simulated pause through the real queue and local WebRTC transport. It checks readiness, repeated start and stop in one session, ordered delivery, joined finals, the camera-off state and release. Unit tests cover short buffers, dropped samples, cancellation, empty phrase responses and out-of-order acknowledgements. No live test credentials, paid workflow or recordings are included.
