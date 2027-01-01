# My Signs

My Signs lets a person teach SignFlow a personal sign for a name, word or
phrase. A saved sign is matched on this computer by hand shape and movement.
It works when the ASL translation comes back empty.

## Using it

1. On Windows or Mac, open the **My Signs** tab or go to **My Signs** in the Quick tour.
   In the tour, **Continue** skips training without using the camera.
2. Choose **Add a sign** and enter the text the sign should type.
3. Choose **Record the sign**. Make the sign once, then hold still.
4. Make the same sign again. SignFlow saves it only if the new take matches
   the first one and no other saved sign.
5. Choose **Test it now**. The tester shows a match, uncertainty or no match.
   It types nothing and sends nothing.

Each saved sign has **Test**, **Add example**, **Edit text**, **Retrain** and
**Delete**. The **Use my signs during live signing** switch below the buttons turns the feature off without
deleting anything.

During dictation (double Caps Lock) and Flow Dive, a saved sign is used like
this:

| Situation | Dictation | Flow Dive |
| --- | --- | --- |
| No translation, strong saved sign | Saved text is shown for review. You choose Insert. | Saved text becomes the request. |
| Translation contains the saved text | Ordinary flow, text appears once. | Ordinary flow. |
| Translation differs and at least half the gestures match saved signs | Saved text replaces the translation. Manual Finish can insert it with context off. | Saved text becomes the request. |
| Translation differs in a longer take with fewer than half the gestures matched | Translation is kept. **Use my sign** is offered, with Undo. | Translation is used. The saved sign is shown beside it. |
| Weak or ambiguous match, feature off, nothing saved | Ordinary flow. Hand tracking does not load. | Ordinary flow. |

## How it works

```text
camera stream ─┬─ Sign-Speak ─────────────────────────────── transcript
               └─ hand tracker (worker) → segmenter → template → matcher
                                            suggest(transcript, matches)
```

| Part | File |
| --- | --- |
| Template normalization, tuning values | `packages/core/my-signs/template.ts` |
| Time-warped matching, verification | `packages/core/my-signs/match.ts` |
| Gesture boundaries | `packages/core/my-signs/segment.ts` |
| Transcript and saved sign decision | `packages/core/my-signs/suggest.ts` |
| Hand tracking worker and its network guard | `packages/media/hand-worker.ts`, `hand-guard.ts`, `hand-tracker.ts` |
| Shared gesture watcher | `packages/ui/my-signs-client.ts` |
| My Signs page | `packages/ui/my-signs.tsx`, `my-signs.css` |
| Storage and request checks | `apps/desktop/my-signs.cjs` |

- **Tracking.** MediaPipe Hand Landmarker runs in a worker at about 20 frames
  a second, with up to two hands of 21 points. A frame is skipped while the
  worker is busy. The worker loads only when a saved sign could be used.
- **Segmentation.** A gesture starts after about 250 ms of movement and keeps
  400 ms before it. It ends after 800 ms without hands, 1.3 s of stillness or
  20 s. Timing uses frame timestamps.
- **Normalization.** Horizontal positions are corrected for the camera aspect
  ratio. The median wrist position is the origin and the median wrist to
  middle knuckle distance is the unit. Each hand keeps its wrist path and its
  finger positions around the wrist. Stationary ends are trimmed and long
  takes are resampled to 64 frames.
- **Matching.** Banded dynamic time warping over a frame distance of hand
  shape plus weighted wrist path. Both hand assignments are tried and a
  missing hand costs a fixed amount. The best example stands for its phrase.
  A match needs a score under the threshold and a margin over the next
  phrase. Anything else is no match. Scores are never shown as probabilities.
- **Storage.** `my-signs.json` in the SignFlow user data folder holds a
  version, the on/off setting, and for each sign its text, a timestamp and up
  to three templates. Requests are checked in the main process and the file is
  checked again on load. A damaged file is set aside as
  `my-signs.damaged.json`. A file from a newer version is left untouched.

## Privacy

Enrollment and testing use no network and no API key. No video or image is
stored or logged. Only hand positions in normalized units are saved. Ordinary
live signing still sends camera video to Sign-Speak, including while a
personal sign is made.

The hand tracking runtime can report usage statistics to its vendor. SignFlow
blocks this twice: the worker refuses every request outside the app, and the
desktop app serves the worker with a policy that allows only local files.

## Third-party parts

`@mediapipe/tasks-vision` 1.5.0 and the Hand Landmarker model
(`packages/media/hands/`) are Apache License 2.0. The build copies their
notice and license into `dist/desktop/licenses.txt`.

## Tests

```text
node --experimental-strip-types --test tests/my-signs.test.mjs tests/my-signs-store.test.mjs
node tests/my-signs-ui.mjs        # page, dictation and Flow Dive, simulated sources
node tests/my-signs-tracker.mjs   # packaged tracker loads with the network blocked
```

All traces are drawn from formulas in `tests/my-signs-traces.mjs`. Thresholds
were set on those traces only. Tracking and matching on a real camera and
real signers have not been measured.

## When a saved sign replaces the translation

A take that consists of the saved sign (at least as many matched gestures as unmatched ones) produces the saved text, in dictation and in Flow Dive, even when Sign-Speak returned a sentence: the translator invents unrelated text for gestures that are not ASL. Inside a longer signed sentence the translation stays and the sign is offered beside it. Live signing also retries a gesture without its first or last part, because the hands travel to the sign and on to the keyboard. On Windows, My Signs is a page beside Dictation and Flow Dive in the main window.

## Held shapes

Measured on real takes (1 Jan 2027): two examples of one two-handed sign were 0.19 apart by movement (the limit is 0.30), and a saved example is often only half a second of movement, because the still hold is trimmed. The way into the sign varied by up to 1.9 hand lengths per frame, while the held shape stayed within about 0.1. So when the movement does not match, `recognize()` looks for the final shape of a saved two-handed example being held for at least two frames anywhere in the take (`poseThreshold` 0.2, `poseMargin` 0.05). One-handed shapes are not matched this way, because one hand's shape is shared by too many signs. The duration limit was widened from 2.2× to 3×.
