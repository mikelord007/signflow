# IRIS 5 submission draft

**Owner review required.** The [official rules](https://www.sign-speak.com/hackathon/rules) and [entry form](https://www.sign-speak.com/hackathon#submit) were checked on December 24, 2026. Registration and submission close December 31 at 11:59 PM Eastern, January 1 at 10:29 AM in India. Keep the exact submitted experience free through the end of January 5 Eastern. The representative makes the single final submission.

### Before submitting

- Confirm eligibility, registration, API terms, available credits, representative name and email. Add team name and each collaborator’s name and email if applicable. Verify the project name and licenses before public use.
- Complete the [release checks](release.md) and replace any draft wording that differs from the deployed build. A scripted-only link cannot demonstrate the required API integration.
- Supply a verified frozen HTTPS demo URL, private judge access instructions and a public or unlisted, captioned YouTube or Vimeo link. Keep all codes, receipts and keys out of public media. Add a repository link only if appropriate.
- Rate API ease of use based on actual experience. Record the submission receipt and watch the registered inbox around January 5. Potential winners have one business day to return required forms.

### Project and pitch

**SignFlow** lets a signer draft an English reply in American Sign Language, check a reference against a message they choose, then insert the reviewed words where they write.

### Problem and audience

A person who prefers ASL may read an invitation in English and know exactly how to respond. Writing the reply still means expressing the thought in English and carrying over the correct time. SignFlow lets the signer review an English draft, inspect which invitation line supplied a detail like “the second one,” and correct a single phrase. The signer decides what to insert and when to send it. The practice inbox lets anyone try that decision without camera access.

### New work

The project started with research notes, a scripted context experiment and an offline avatar check. During the build window we developed the SignFlow interface, shared draft and evidence logic, review and correction flow, practice fields and a Windows insertion adapter, interactive practice site, API session service and WebRTC client. The fictional examples demonstrate the interaction. They provide no evidence about recognition quality or user preferences.

### Integration

The SignFlow server requests one-use credentials from POST /v1/realtime/client_secrets. A consenting user’s camera sends video to Sign-Speak over WebRTC. The client posts an SDP offer to /v1/realtime/calls, waits for admission, then sends slr.start and slr.stop. The connected browser default uses IRIS 5 Glimpse for provisional text and Glance for final English. The shared Windows default uses View for final English. With permission, the text resolver can interpret the approved transcript and excerpts. SignFlow checks the returned references before review. The user can also work directly with the translation. Scripted practice makes no recognition call.

### Technical verification

The session endpoint is in apps/api/server.mjs, WebRTC handling in packages/media/live.ts, evidence checks in packages/core/draft.ts and Windows insertion in apps/desktop/Target.cs. To verify a live run, open the frozen demo, grant camera access with consent, and compare the final translation with the reviewed draft. Changing the invitation alters the selected evidence locally. The same movement through scripted practice tests editing and insertion only.

On December 24 a local test sent a synthetic avatar through real IRIS 5 Glance and Glimpse. The final run returned one final reading, matched an invitation time and inserted a reply in the fictional inbox. This verifies the test path only. No human signing or deployed judge session has been evaluated.

**Add after deployment testing** — Include the tested revision, URL, UTC time of an authorized live request, resolved model and observed outcome. Never include a bearer token, personal transcript or video in a verification record. The four long answers have a 1,000-character limit each.

## Captioned demo plan · 2 min 45 s

Obtain separate permission for API processing, recording, judge replay and public or unlisted sharing. Explain [Sign-Speak’s content terms](https://www.sign-speak.com/legal/customer) before capture. Use an authorized adult signer and fictional material. Provide accurate English captions based on the signer’s intended meaning, keeping hands, face and controls visible. Label edited waiting time. The following lines describe the planned story and must match the recorded outcome.

| Time | Picture and provenance | Caption or title |
| --- | --- | --- |
| 0:00–0:14 | Fictional email and empty reply | “Maya offered two times. I know how I want to reply in ASL. How do I put it in this English text box?” |
| 0:14–0:45 | Show **Live camera → IRIS** and a consented take from setup through final text | “I start once, sign with both hands and finish. Here’s the translation I got.” Show what actually came back, including any error. |
| 0:45–1:12 | Show the chosen invitation. If changing to the prepared example, keep **Scripted practice** visible | “I chose this invitation. The second time comes from this line.” Inspect **Thursday at 3 PM**, choose **New message arrives** and **Reply to original**. |
| 1:12–1:36 | Select just the final sentence. Show whether the replacement used IRIS, a scripted correction or typing | “I want a link instead. The greeting and time stay in place.” Show undo and redo. |
| 1:36–1:53 | Choose **Approve reply** and **Insert into Maya’s reply** once, then leave the reply unsent | “I review what goes in. I still decide whether to send.” |
| 1:53–2:18 | Pin A and B, then inspect names and prices in the comparison draft. Label any simulated tabs | “I choose the exact details to compare. I can check them before I copy the prompt.” |
| 2:18–2:45 | Show camera off, clear, an observed limitation, and the frozen demo URL | “Context starts off. I can clear the draft. Try the scripted inbox without ASL or a camera.” State the actual scope of signer testing. |

If permission or working recognition is missing, use the practice footage for rehearsal and leave the live segment open. Do not label a scripted transcript, synthetic avatar or staged signing as human recognition evidence.
