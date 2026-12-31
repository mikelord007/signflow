# SignFlow 0.6.3 · Private judge build

Open `SignFlow-0.6.3-Practice.html` directly and choose **Try the demo**. The [30-second rehearsal](judges.md) and silent `SignFlow-0.6.3-Maya.mp4` show a fictional conversation. Practice needs no network, local server, installation, account, camera or audio. It cannot establish recognition accuracy or desktop insertion.

The Windows installer is separate. Verify the private checksum before installing. Follow the [Windows guide](quick-signing.md) and [screen context checks](windows-context.md). Chrome and Edge use the Windows shortcut. If a destination cannot be verified, check the conversation and paste manually. See the [migration inventory](windows-migration.md) for supported behavior and limits.

## Evidence by stage

| Stage | Local evidence and limits |
| --- | --- |
| Website and standalone file | Muted Chromium 153 on Linux exercised practice, editing, source inspection, retargeting, pins and responsive layouts. A separate offline browser context used the keyboard to inspect Thursday and insert into the practice field with zero HTTP requests. |
| Form and ASL review | The practice form checked missing answers, one-field re-sign, exact source, exclusion, overwrite and undo. A synthetic MP4 and stub generation service exercised consent, stale excerpts, playback failure and recovery. |
| Camera transport | The connected web bundle used a moving canvas and local WebRTC receiver. The test exercised ordered and duplicate results, two turns on one lease, cancellation, a stalled track and teardown. English results were scripted. |
| Recognition | [Prior Windows testing](first-phrase.md) is historical. No provider recognition or personal webcam was used for the checks above. |
| Context resolution and native insertion | See [Windows context](windows-context.md) for the current verification record. Only a run in Windows establishes an actual native write. Web practice cannot do so. |

For current commands and the private release checklist see [release.md](release.md). Keep the owner setup utilities, credentials, logs and recording fixtures out of the judge package. Publication and submission remain with the owner.
