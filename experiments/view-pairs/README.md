# View throughout or Glimpse for drafts?

**Keep Glimpse drafts with View finals.** Using View throughout preserved one more opening across eight paired repetitions of a difficult sentence, but produced fewer timely drafts. The other five sentences had identical scores. The experiment is private and separate from the installed app.

## Live Windows results

[36 fresh takes](https://github.com/mikelord007/signflow/actions/runs/52896913814) on three Windows machines used identical source files and the normal 0.6.1 renderer on both sides. See the [test protocol](protocol.md) and [individual results](trials.csv). Each column below represents 18 sessions. Both conditions used View for final text.

| Outcome | Glimpse drafts | View drafts |
|---|---:|---:|
| Opening conveyed by any draft, fairness clip | 8/8 | 4/8 |
| Opening in a draft when missing from the final | 6/6 | 3/5 |
| Both ideas in final, fairness clip | 2/8 | 3/8 |
| Closing in final, fairness clip | 8/8 | 8/8 |
| Details in the other five clips, two trials each | 18/28 | 18/28 |
| First draft arrived before Finish | 12/18 | 8/18 |
| Median distinct draft changes per take | 5 | 2 |

Across all 18 pairs, View drafts improved the final score in two, tied in fifteen and reduced it in one. One clip supplied all the differences. The other clips covered apartment, support, booking, treatment and tornado. Both models preserved the evaluated details in the first four and missed all five details of the tornado explanation. Repetition on one signer cannot establish an accuracy improvement.

The opening requires the signer to find the situation incomprehensible. We credited “To me, that is not understood” as a paraphrase in two Glimpse draft histories. Even excluding both, Glimpse had the opening in six histories. We did not credit “When I wasn't understood, it was unfair” for the opening because it reverses who failed to understand. That error appeared twice with View throughout.

## Can the earlier reviewer recover the opening?

In a [blind replay of these 36 takes](https://github.com/mikelord007/signflow/actions/runs/52897697713), the locked GPT-5.4 reviewer and closing check from the [previous experiment](https://github.com/mikelord007/signflow/tree/4665dd4df0eb95a9610e1aa20b77b2e855325b67/experiments/reconcile) recovered four of six missing Glimpse-draft openings. That brought both ideas to 6 of 8 after review. With View drafts it suggested two candidates, but neither had a separate stable closing draft and both were blocked. The score stayed at 3 of 8. No other clip received an accepted addition. These are potential user-reviewed corrections. The final recognition scores above exclude them.

The biggest change was draft availability. In the first pair both finals omitted the opening. Glimpse gave the opening at 5.32 seconds and the closing at 5.83 seconds. View only returned the opening at 5.95 seconds before its final changed to the closing. The reviewer could use the two separate snapshots under the conservative rule. A single draft can also be an unrelated guess.

Median text review time was 2.26 seconds after finalization, measured separately. The API reported 17,044 input and 4,913 output tokens. These are additional to recognition. The app did not send user data or run any review, and the results do not justify silent insertion.

## Timing

| Windows measure | Glimpse drafts | View drafts | Median paired change with View |
|---|---:|---:|---:|
| Shortcut script to green | 431.5 ms | 401 ms | −6 ms |
| Camera opened to green | 80 ms | 90.5 ms | +9 ms |
| Remote admission from shortcut | 2.814 s | 2.729 s | +4 ms |
| First draft from recognition start | 3.454 s | 4.438 s | +745 ms |
| First draft from shortcut | 6.891 s | 6.992 s | +1.014 s |
| Finish to text | 3.987 s | 4.275 s | +556 ms |

The last column is the median of the within-pair differences. The first two columns are separate medians. Ready measures when the user can start signing, even with a pending session. The camera and the benchmark issuer ran concurrently. There was no new wait before capture. Green appeared before session credentials were returned on 28 of 36 takes. Hardware, scheduling, network and admission varied. This sample cannot establish latency equivalence or a speedup. It does not measure a physical Caps Lock or the shared Cloudflare route.

## Verification

The only difference in outbound session settings was the interim model. Individual transcript messages labeled both groups View. A [separate check of two session responses](https://github.com/mikelord007/signflow/actions/runs/52897616873) using the exact issuer confirmed the service returned Glimpse and View respectively for interim recognition, 3 Hz, 30 fps and View finals. This verifies the accepted configuration. We cannot observe internal model execution.

All 36 UI results matched provider finals. Outbound stats reported zero packet loss. Initial frame requests were made within 4–8 ms of the recognition start signal. This timing does not establish what the server decoded. The three jobs confirmed deletion of local recordings. The app closes the peer connection. Secondary DELETE calls returned 200 in 15 cases and 401 in 21, so remote cleanup could not be independently verified for those calls. Provider retention remains separate.

Approximate recognition cost was $1.82, using measured start-to-stop durations at $0.40 per minute. The test used the separate benchmark credential and no shared Cloudflare allowance. No workflow or credentials are included on this branch. Run `node --test experiments/view-pairs/view-request.test.mjs` for the mocked request checks.
