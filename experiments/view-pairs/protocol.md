# Paired View study

## Design

The release issues a request with View for the final and Glimpse for the drafts. Change only the draft model to View. Keep the interim rate at 3 Hz, recognition at 30 fps, and ordinary start and stop events. Use dedicated benchmark sessions without the shared service. Start minting on demand when the installed renderer requests a session. Do not wait for session creation to start the camera. Alternate conditions within each machine. One new SignFlow process per take, one recognition turn per session.

Use three fresh Windows x64 installations of the same checksum-verified 0.6.1 installer. Run six pairs per machine with a file-backed camera, automatic framing, original timing and 450 ms between the end of the source and the request to finish. There are eight repetitions per condition for the fairness clip and two for each other clip. Balance which condition goes first. Record both the shortcut-to-green and camera-to-green timings, first draft availability, the wait from Finish to displayed text, and paired differences. A faster green bar on a virtual camera does not prove a hardware speedup. A missing draft is an outcome and does not count as a zero-second draft.

## Scoring before inspecting the results

Use the [previous meaning rubric](https://github.com/mikelord007/signflow/tree/576c362d996de8673804f6f2631756857d02df3a/experiments/phrase-split). Award a point for each clear, uncontradicted idea. Score distinct English outputs by clip without condition labels. Do not repair guesses from other drafts. Track unrelated additions separately. A missing or empty translation receives no credit. Exclude connection failures from matched recognition comparisons and report any exclusions. Report final scores separately from potential corrections.

- Fairness (2) — it made no sense to the signer, it was unfair. The first idea alone is the opening. Disagreement or denial does not convey lack of understanding. Count the presence of the opening, the closing and both. Check the same opening in the draft history of each take.
- Apartment (2) — nobody present, inside an apartment.
- Booking (3) — book tickets, by phone, directly with the airline. Calling an airport loses the airline point.
- Support (2) — the signer is happy, others are willing to support them.
- Treatment (2) — request for how to treat us, matching how we treat you.
- Tornado (5) — tornado, spinning funnel or column, low pressure, air drawn inward, air drawn upward.

The secondary comparison applies the [previously fixed text reviewer](https://github.com/mikelord007/signflow/tree/4665dd4df0eb95a9610e1aa20b77b2e855325b67/experiments/reconcile) to draft changes, their relative arrival times and the final, without video, labels or references. It may suggest one existing draft, never generate new words. Accept an opening for scoring only when the single-sentence closing check passes and the addition preserves meaning in the correct order without repetition. The review runs after the Windows measurements. It cannot change the measured startup or the primary final translation.

## Material

Six public [2M-Flores ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL) clips by Meta, Costa-jussà et al., under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See [source URLs, English prompts and checksums](clips.json). Strip audio, fit each frame within 640 × 480, and remove test media after the Windows run. Prompts are English references, without independent verification of signed content by a fluent ASL reviewer. Repeating one clip tests consistency, not general accuracy across signers.
