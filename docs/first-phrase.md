# Can a signing session lose the opening idea?

**Keep View and start signing as soon as the bar turns green.** The Windows test reproduced missing meaning even when the original file went directly to Sign-Speak. We found no evidence of several seconds being cut off by the desktop buffer. This does not rule out camera or network problems on other devices.

## What the signer meant and what came back

The [six-clip test](https://github.com/mikelord007/signflow/actions/runs/52877163827) used a fresh [SignFlow 0.6.1](https://github.com/mikelord007/signflow/commit/1c6b4bbdeb433bfa9fa620bb7c9ea525378f3e6a) installation on Windows x64. Each clip played at its original timing without the extra 600 ms of still video used in the older test. The two models used the same public source, virtual camera, automatic framing, Windows shortcut, Cloudflare service and live Sign-Speak connection. Each cell below is one complete final response. These examples are too few to estimate accuracy across signers.

| Source meaning | View | Glance |
| --- | --- | --- |
| Something made no sense and was unfair | When things don't make sense to me, it's not fair. | To me, that is not fair. |
| No one was inside the apartment | There's no one inside the apartment. | There's no one inside the apartment. |
| Book by phone directly with the airline | In this situation, always call the airline directly to book your ticket. | In this situation, always call the airport directly to book tickets. |
| Happy that people are willing to support me | I feel happy that some people are willing to support me. | I feel happy that some people are willing to support me. |
| Treat us the way we treat you | All I ask is that people treat us the same way we treat you. | All I ask is that people treat us the same way we treat you. |
| A tornado spins and draws air inward and upward at low pressure | The study of air is called aerology. | The storm is about to blow out of the air. |

The reference is the dataset's English prompt and ASL gloss. Both models changed tense on the apartment sentence. View captured the two fairness ideas while making their relationship conditional. Neither explained the tornado. These judgments compare English meanings without a fluent ASL review.

## Where the opening went

1. **Capture and playback.** SignFlow records while it connects. The first outgoing frame was painted a median 7 ms after sending the recognition start event across the twelve original-timing takes. The median acknowledgement took 74.5 ms. Median time from triggering the shortcut script to green was 459 ms. These timings include the Windows script and virtual camera. Sender statistics cannot establish what Sign-Speak decoded.
2. **The model saw the opening in some failed takes.** In one Glance take the interim model returned “To me, that does not make sense.” at 5.50 seconds after recognition started. Its next snapshot at 6.08 seconds and the final Glance response kept only “To me, that is not fair.” SignFlow displayed the provider's final. Glimpse supplies the interim snapshots. They are provisional and can include unrelated guesses. A tornado interim asked about a scholarship.
3. **Isolating the beginning changed the result.** Both models understood the opening of the fairness clip alone. When the test kept the whole sentence and shortened only the initial stillness, View kept both ideas and Glance again omitted the first. The start of meaningful motion is approximate. A difference between pixel frames is not a sign boundary.
4. **An independent failure.** The [original-file test](https://github.com/mikelord007/signflow/actions/runs/52877276231) bypassed SignFlow, Cloudflare and WebRTC. The original 5.90-second fairness MOV produced “It's not fair to me.” from View and “That's not fair to me.” from Glance. This establishes that a provider can lose the opening idea even when supplied the entire file. The file API may process it differently from a live session.

## Changes tested in isolation

| Trial | Finding |
| --- | --- |
| [Extra 600 ms before the clip](https://github.com/mikelord007/signflow/actions/runs/52877163827) | Both models lost the opening of the fairness sentence. Neither recovered the tornado. The app itself does not add this pause. |
| [Early motion and six-frame pre-roll](https://github.com/mikelord007/signflow/actions/runs/52877169254) | Motion began roughly 150 ms into each shortened input. Asking the provider to include up to six frames from before the start event did not recover the missing concept in either difficult case. |
| [More detail before framing](https://github.com/mikelord007/signflow/actions/runs/52877169254) | With 960 × 720 input and up to 640 × 480 outgoing video, View kept both fairness ideas. Glance lost the opening. Neither explained a tornado. |
| [Initial video bitrate](https://github.com/mikelord007/signflow/actions/runs/52877173537) | A 1,800 kbit/s starting hint increased median first-second throughput from 227 to 1,255 kbit/s across four paired trials. It also reduced compression during motion. View kept both fairness ideas at both rates. There was one empty response at each rate. Neither rate solved the tornado. |
| [Continuous recognition](https://github.com/mikelord007/signflow/actions/runs/52877622246) | Neither balanced nor eager phrase locking restored the opening idea on either clip. The matched standard sessions in this separate run also failed, including View on fairness. Repeats can disagree. |
| [Recognition at 15 vs 30 fps](https://github.com/mikelord007/signflow/actions/runs/52878317010) | Keeping the camera at 30 fps, View got both fairness ideas at both sampling rates. Glance dropped the opening at both rates. Neither explained the tornado. |

Across the four standard, unpadded live fairness trials per model, View preserved both ideas three times. Glance did so zero times, with one empty response. This groups the original run, bitrate control, continuous-mode control and 30 fps sampling control. Two sessions per model used the shared service and two used a separate test issuer. The inputs and requested recognition settings were the same. The disagreement within View means removing test padding is not a reliable fix.

## Test boundaries and reproducibility

- The source is Meta's [2M-Flores ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL/tree/b450c1a427738e78f06362fc4619674f5d74f774/data), Costa-jussà et al., [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The clips in table order were `devtest_263_0`, `dev_213_0`, `dev_997_0`, `dev_246_0`, `devtest_264_0` and `dev_903_0`. The Windows tests verified file hashes, removed audio, preserved aspect ratio and used 30 fps video with 640 × 480 input except in the detail comparison. They requested Finish 450 ms after the last source frame. The opening excerpts ended at 3.58 s for fairness and 3.40 s for tornado. Early-motion versions removed 1.30 s and 0.90 s of initial stillness respectively.
- The runs used the alternate signing shortcut with a virtual webcam. A test observer recorded the first outgoing canvas requests, provider events, interim changes and outbound RTP statistics at approximately 100 ms intervals. The rate trial modified only the initial video bitrate hint in the disposable renderer. The continuous and sampling trials used a temporary issuer for settings unavailable through the shared Worker. No hint about the subject or English reference went to the models.
- Across 60 WebRTC trials, 58 nonempty final messages matched the app verbatim. The other two produced empty responses with a warning. All 60 negotiated VP8. Two additional requests tested the original fairness file. All tests removed downloaded videos and derivatives from their machines. Provider retention was outside the test. Estimated cost was about $2.17 at the previously published rates, based on live start to stop time and file usage. The account invoice was unavailable.
- Keep the existing instant capture and model settings. Do not splice interim text into a final or use it to run commands. For a high-stakes message, review the first idea and names, especially after a long sentence. If an opening is missing, sign just that idea separately and check the result.
- The ordinary offline suite now tests numbered video frames with deliberately delayed admission. Run `node tests/quick-capture.mjs` for this check or see [the opt-in local camera test](quick-signing.md#real-asl-camera-test). Both use a local receiver and simulated recognition. Neither will repeat the paid comparisons.
