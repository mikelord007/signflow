# Does a draft preserve a missing opening?

This private research branch contains a text-only prototype. The installer, default model, capture and live signing path are unchanged. No action or insertion uses these suggestions.

## Results on new Windows takes

Across [20 fresh Windows takes](https://github.com/mikelord007/signflow/actions/runs/52883039684) and a [separate blind text review](https://github.com/mikelord007/signflow/actions/runs/52883829319), the check recovered two opening ideas. It could not fix the seven omissions without a clear opening in the drafts. Keep it out of automatic insertion. The next experiment should compare using View itself for drafts against the current Glimpse drafts while keeping the whole utterance intact.

| Final model | Repetitions of the fairness clip | First idea missing | Last idea missing | First idea recovered by GPT-5.4 with the closing check |
|---|---:|---:|---:|---:|
| View | 5 | 4 | 1 | 2 of 4 |
| Glance | 5 | 5 | 0 | 0 of 5 |

Only this one clip had a predefined opening and closing comparison. The other five videos tested whether the reviewers made spurious changes. The results do not imply that nine in ten sentences generally lose their opening. Across these ten repetitions the first frame was painted 6–9 ms after sending start, and outgoing statistics reported zero packet loss. Those observations cannot establish how many frames the provider decoded.

In [the trial table](trials.csv), fresh-11 and fresh-13 had clear drafts for the opening. On fresh-11 a draft at 5.30 s read “That doesn't make sense to me.” The next draft at 5.77 s had switched to “To me, that is not fair.” The final preserved only the latter idea. The two suggestions passing the check were both correct against the English reference.

- GPT-5.4 suggested five changes. Two recovered openings, two added unsupported meanings, and one reversed the two ideas on fresh-9. The closing check removed all three undesirable changes on this small set.
- GPT-5.4 mini suggested one unsupported change and recovered nothing. Four takes had no draft, so both reviewers skipped them. The denominators include those skips.
- Median shortcut-to-green was 484 ms on Windows. The separate text calls took a median of 2.567 seconds for GPT-5.4 and 0.699 seconds for mini across 16 calls each. No model call ran during startup.
- All 20 final responses matched the displayed text. The three Windows jobs confirmed removal of the test files. The shared Cloudflare allowance was untouched. Sign-Speak usage was approximately $0.81 at the earlier published rates, estimated from turn durations. OpenAI usage across both archives and fresh tests was 23,070 input and 1,240 output tokens for mini, and 33,236 input and 8,504 output tokens for GPT-5.4. These are usage estimates and counts, not an invoice.

## What was tested

The [capture investigation](../../docs/first-phrase.md) found that an opening idea can disappear between a draft and the final, even when a complete original video is submitted without the desktop app. This is evidence of a translation omission. It does not establish a fixed number of lost frames or prove that openings are lost more often than endings across different sentences.

The targeted clip was a statement about something that did not make sense to the signer and was unfair. A recovery requires a clear standalone opening conveying the first idea and an intact closing idea. A phrase expressing disagreement, a changed subject, or a repetition of an idea already in the final does not count. An unrelated addition to another clip counts against the reviewer, including when the original translation was already poor. These are judgments against English prompts, without independent review by a fluent signer.

1. **Archive.** [Earlier Windows trials](../../docs/first-phrase.md) had 60 live turns. Four deliberately ended after the first part and two had no final text. We replayed the remaining 54, with 27 each on View and Glance. The trials included different capture and recognition conditions. On the fairness clip, 15 of 23 nonempty finals lost the first idea while retaining the second. View lost 4 of 12 and Glance lost 11 of 11. The remaining 31 trials provided examples of other sentences, including difficult tornado descriptions.
2. **Reviewers.** [GPT-5.4 mini](https://github.com/mikelord007/signflow/actions/runs/52883119204) saw ordered drafts followed by the final. It selected six incorrect additions and recovered no openings. [GPT-5.4](https://github.com/mikelord007/signflow/actions/runs/52883290864) received numbered drafts and their arrival times with a revised instruction and low reasoning effort. It recovered 8 of 15 openings, added two unrelated statements and duplicated an idea once. Multiple settings changed together. These data cannot isolate the effect of model size or timestamps.
3. **Closing check.** Developed on those archive results, then frozen before viewing new translations. It requires a separate last draft and a single-sentence final with identical word order after removing a few common English words. It retained 6 of the 15 recoveries sought on the archive and rejected all three bad GPT-5.4 additions. This test can miss valid paraphrases and cannot verify what was signed.
4. **New Windows trials.** [Fresh 0.6.1 tests](https://github.com/mikelord007/signflow/actions/runs/52883039684) on three clean Windows x64 machines used the verified installer and unchanged renderer, automatic framing, and a virtual camera. A dedicated test credential supplied each short-lived session before triggering the alternate shortcut. The tests bypassed the shared Cloudflare allowance. Each final model processed all six videos once plus four extra repetitions of the same fairness clip. The existing Glimpse interim model supplied the drafts. This is new recognition output on familiar videos. It is not an evaluation on unseen people or sentences.
5. **Text only.** Each API request contained at most twelve changed drafts, the final, and optionally relative times. No references, identifiers, model labels, media, personal transcripts or other trials went into the review prompt. Structured output selected draft indices only. The client prepended a complete unchanged draft for scoring, leaving the original final intact. Support indices were recorded for diagnosis and were not treated as evidence of correctness. Requests used `store: false`. Provider retention policies still apply.

## Timing and privacy

Review ran in a separate job after recognition. It could not slow startup, change video capture, or affect the original result. Shortcut-to-green timings include the Windows shortcut script and virtual camera. Review latency measures an independent API round trip. Waiting for that request before insertion would delay completion. A deployed in-app feature would need its own latency measurements and explicit controls for sending transcript text to an additional provider.

The six public clips come from [2M-Flores ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL/tree/b450c1a427738e78f06362fc4619674f5d74f774/data), Meta, Costa-jussà et al., [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Files were hash-verified, stripped of audio and fitted to 640 × 480 at 30 fps. Finish was requested 450 ms after the clip. The source was not held at the start. Each Windows job removed its media. The app closes the peer and also requests provider cleanup. Eleven of twenty secondary DELETE calls returned HTTP 401 after recognition. They cannot confirm remote teardown on their own.

## Offline verification

Run `node --test experiments/reconcile/reconcile.test.mjs` with Node 24. The tests use a simulated API. This branch has no paid workflow. The attached data record individual outcomes and arrival timestamps. Blank suggestions preserve the original response. The column named `lost` scores only the first clause on the fairness clip.
