# Chrome Web Store kit

## 0.4.0 reviewer notes

The private Chrome ZIP is an offline preview. No new extension permissions were added. Keep existing submissions and reviews intact.

- On a disposable page with a reply field and two invitations, target the reply and preview a selected passage in **Context**. Choose **Use two times**. Try the scripted reply, explicitly select the second invitation and choose **Refresh invitation**. Check both choices and approval as described in the [walkthrough](judges.md).
- Only user-supplied context is compared. The page helper can retain up to four selected passage references for five minutes each in memory. A missing original thread can block insertion. Use **Copy draft** when verification fails.
- In a supported rich composer, lose the selection and choose **Place cursor again**. Move the cursor within 15 seconds and confirm that clicking alone writes nothing. Choose **Insert here** once. Repeat with Escape, a different draft and a recipient field. None should receive text.
- A phone-only instruction can offer a separate written request. Passage search and review checks run locally. Connected camera and avatar features still require an explicitly configured build and consent. Review [test coverage and limitations](follow-up-2.md) before submitting an update.

## 0.2.0 reviewer addendum

Keep the original item and any pending review intact. Submit a versioned update only with owner authorization after connected-package testing. Current ZIPs are private offline previews.

**Proposed update description** — Review changed translations, add missing thoughts and fill selected support fields after checking each answer. Save spellings for a specific destination or choose when to include a communication preference. Connected builds also offer temporary local replay, an optional phone camera and generated ASL for a selected passage.

**Permissions and privacy** — The toolbar action grants temporary active-tab access. Scripting reads a selected passage, a chosen destination or individually selected supported form controls. It rechecks target identity and prior values before writing. The side panel runs locally. No background page scan or submission is required. Local storage holds only explicitly saved spellings and preferences. Declare site content, user-provided communications and video processing according to the final build. Local framing, movement estimates and optional five-minute replay need no additional service. Camera takes go directly to Sign-Speak. A paired phone relays temporary transcript text through SignFlow. A confirmed short ASL selection goes through SignFlow to Sign-Speak. Include both HTTPS service origins only for connected packages.

**Reviewer checks** — Follow the [judge walkthrough](judges.md). On a disposable support page select one ordinary control at a time with **Add focused field**. Confirm that a changed destination stops filling. Test guarded undo, denied camera access and cancellation. Try a short page selection via **Context** and **Preview selection**. Check the exact English before confirming **View in ASL**. Switch pages to invalidate it. Check **Delete recording**, local saved-entry removal and [pairing and disconnect](phone.md). Supply private reviewer access out of band.

## 0.1.0 archive

**Local preview. Hold submission.** Publish the first tested recognition build as soon as the [release checks](release.md) pass and the owner authorizes publication. The Windows release can follow independently. The current offline package is for reviewing editing and insertion.

## Proposed public listing for the configured build

**Name** — SignFlow

**Short description from the manifest** — Review English drafts and insert approved text into supported fields. Use selected details for times and product comparisons.

**Single purpose** — Help an ASL signer compose, review and insert English text in a supported web field.

**Full description**

Choose a field on a webpage and open SignFlow. Start a camera take with both hands free. Sign-Speak’s IRIS 5 translates your ASL into English. Review the draft, edit any wording and check the destination before you insert. You can also copy the draft and paste it yourself.

Context starts off. Choose a selection when you want to bring exact details into a draft. Simple references such as “the second one” can use an ordered pair of weekday and time options. Other wording may stay literal. Check the translation and all names, dates, prices and commitments.

Live translation needs a SignFlow access code, an internet connection, a camera and available capacity. Camera video goes to Sign-Speak, whose terms allow model training. SignFlow requests no microphone access. Supported destinations include ordinary text fields and simple editable areas. Protected fields, complex editors, restricted pages and embedded frames may be unavailable. SignFlow never presses Send.

**Release notes** — Initial side panel with manual review, source inspection, explicit insertion, Copy and Clear. Add the verified live recognition details only after an authorized run. Remove editorial instructions and replace the access-code sentence with the actual public access route before uploading.

## Permission justifications

Use the [privacy tab guide](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and the **actual packaged manifest**. Omit any entries absent from that build.

| Access | Reviewer explanation |
| --- | --- |
| `sidePanel` | Keeps capture and review controls beside the destination while the user works. |
| `activeTab` | Lets the user grant temporary access by invoking the extension on a specific tab. |
| `scripting` | Runs local isolated code to collect a requested selection, remember a chosen field and verify the destination before inserting text. |
| Exact SignFlow HTTPS origin | Exchanges the user's access code for one-use camera session material and returns a lease after each take. |
| `https://api.sign-speak.com/*` | Negotiates and closes the user-requested IRIS WebRTC call. |
| Camera prompt | The visible client requests video for a take. No audio track is captured. |

The offline manifest requests only `sidePanel`, `activeTab` and `scripting`. The camera prompt and screen picker are runtime choices. Copy uses the browser clipboard on a user action. All executable extension code must be in the ZIP. Session credentials, network negotiation data and translations are data. Never fetch scripts or interpret a draft or source as an action.

## Privacy answers to reconcile before certification

- **Authentication information** — A SignFlow access code goes to the SignFlow service. The browser gets a temporary call credential for Sign-Speak. The developer API key remains on the server.
- **Identifying content and communications** — A live camera can show a face and convey personal communications. Sign-Speak receives video and returns English text. Account for personal, sensitive and identifying information under the dashboard’s current definitions. No face identification feature is provided.
- **Website content and activity** — The target adapter locally checks the field, existing value, selection, active document and destination. Explicit selections and pins can contain messages. A separate display picker takes one local frame, then stops the stream. Any masking is local. Users enter the details to retain manually. No site history feed, remote page analysis, advertising or analytics is part of the design.
- **Retention and deletion** — Clear removes the current client draft. Discard any snapshot and close the panel to end its session. Inserted content and clipboard copies remain under the receiving app or system’s controls. The service keeps a local count ledger with issuance times and pool names plus a temporary lease hash and expiry. Request throttling uses temporary network addresses. Check host logging separately. Closing a call does not prove erasure at Sign-Speak. See the [customer terms, §7.1](https://www.sign-speak.com/legal/customer) and [privacy policy](https://www.sign-speak.com/legal/privacy).
- **Certification** — Review the effective provider agreement against [Chrome Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use). Resolve any secondary-use conflict before certifying. Verify the deployed privacy page names the operator, contact route, recipients, purposes, controls and retention. Record the actual dashboard choices.

## Reviewer walkthrough

1. In a clean Chrome 116+ profile, open the verified HTTPS practice inbox and focus the reply box. Invoke the toolbar action in that same tab. Choose **Target field** in SignFlow. Use only this fictional message. Also test the panel shortcut **Ctrl+Shift+Y** on Windows or **Command+Shift+Y** on macOS if available.
2. Obtain the temporary SignFlow code from private reviewer instructions. With consent, start a take. Wait for **Signing**, sign a short thought, choose **Finish**, and check for camera off and the actual final text. Allow natural differences in wording.
3. Make a small edit. Insert once. Verify the target contains it once and the message stays unsent. Retarget, try changing the field, and verify insertion pauses. Try Copy.
4. Deny video, cancel a take and try a password field using fictitious values. Check each failure leaves the reviewed draft recoverable and no camera stream open. A reviewer who does not sign can test the editing path with typed text and the separate [scripted practice](judges.md).
5. Provide a verified contact, access instructions, expiry and expected capacity in the dashboard. Supply any authorized clip separately with explicit replay permission.

## Upload sequence

1. The owner chooses the publishing identity, verifies contact details and completes [registration](https://developer.chrome.com/docs/webstore/register), including the developer agreement and one-time fee if applicable.
2. Verify `/privacy`, `/support`, `/try` and the production API from an external network. Record full URLs. Set the extension ID in the API allowlist and verify packaged recognition. For a new ID, a dashboard draft may be needed before testing the final origin.
3. Inspect `release/SignFlow-0.1.0-Chrome.zip` with `manifest.json` at root. Select the packaged 128 px icon and at least one real extension screenshot from `release/screenshots/` at 1280 × 800 or 640 × 400. Website-only images cannot establish extension behavior. Retake after visual changes. See [store image requirements](https://developer.chrome.com/docs/webstore/images).
4. Follow [Google’s publishing checklist](https://developer.chrome.com/docs/webstore/publish). Upload once to the intended item, complete the listing, disclosures, distribution and reviewer fields, and submit for review only with authorization. Record the dashboard state verbatim. Verify public installation before announcing availability.
5. For [updates](https://developer.chrome.com/docs/webstore/update), increment the manifest version and upload a complete ZIP to the same item. Recheck permissions, disclosures, upgrade behavior and compatibility with the earlier API client. Preserve the frozen contest package independently.
