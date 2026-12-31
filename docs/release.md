# SignFlow release record

See the [private 0.6.2 judge build and evidence](judge-build.md).

See the [0.6.2 signing bar and editor](quick-signing.md), [0.4.0 build and verification report](follow-up-2.md), [onboarding and local Windows setup](onboarding.md) and [0.2.0 follow-up and release checks](follow-up.md). The following record documents the earlier 0.1.0 build at `98e64c3`.

## SignFlow 0.1.0

**December 24, 2026 · Local development preview.** A fresh workspace was initialized from the SignFlow brief and prior research. The earlier context lab and synthetic avatar checker are independent references. The avatar checker passed its offline self-test. No live credits were used. There is no verified authorized footage, human recognition result, signer study, deployed endpoint or store listing.

| Record | Status or expected location after packaging |
| --- | --- |
| Source revision | Private source commit `98e64c398efb9033ce7f2eb275f735842248318b`. |
| Web app | `dist/web/` · proposed frozen path `/v0.1.0/try` |
| Chrome package | `release/SignFlow-0.1.0-Chrome.zip` |
| Windows package | `release/SignFlow-0.1.0-Setup.exe` · unsigned preview |
| Artifact digests | `release/SHA256SUMS.txt` · verify against actual files after each rebuild |
| Captures | `release/v0.1.0-screenshots/` · inspect for private content and confirm client shown |
| Store ID, dashboard state, URL | Unknown. No submission or publication by this build process. |
| Contest revision and receipt | No final submission. Reserved for the owner. |

### Local verification on December 24

- TypeScript passed. All 41 Node checks passed, including WebRTC simulations, reservation limits and desktop guards. No real provider request was made.
- Chrome 159 on Windows passed 15 field tests. A fresh automated profile loaded the extracted ZIP, activated the toolbar action, opened the side panel, wrote once to the target, refused a changed field and a password, then compared two exact pins from separate tabs.
- Browser tests covered source inspection, changed times, ambiguity, correction, undo and redo, insertion, retargeting, the standalone HTML and responsive widths from 320 to 1440 pixels. The camera UI test used a canvas track and simulated IRIS events to exercise denial, cancellation, correction and cleanup.
- The unsigned installer passed its checksum and 84 payload checks. An isolated Windows Edit control confirmed selection replacement without key events and undo. The full sandboxed renderer and a blank Electron control failed to launch with code 49 on the build host. Test the installer lifecycle, tray, shortcut and cross-app use on an unrestricted test machine before distribution.
- Still pending are a hosted deployment, live API contract and camera verification, macOS, assistive technology checks, human evaluation and public release. The screenshots show local preview builds.

### Release gates

1. **Access** — Confirm registration, publisher contact, account agreements, credit balance, explicit spend authorization and any example footage permissions. Keep keys and judge credentials in private server configuration. Review [store materials](store.md) now so Chrome can ship independently of Windows.
2. **Host** — Provision HTTPS and persistent storage for the API. The Node process listens on loopback. Put a TLS reverse proxy on the same host. Disable recording of request bodies, sensitive headers and signed URLs. Set a trusted `SIGNFLOW_ORIGIN` before building and exact comma-separated `SIGNFLOW_ALLOWED_ORIGINS` on the server. Include the real `chrome-extension://` ID and `app://signflow` for Windows. Verify actual client origins. Never allow arbitrary or null origins.
3. **Capacity** — Use different random access and judge codes of at least 16 characters. Set positive take counts only within the approved allocation. The SQLite ledger reserves a take **before** minting, including failed attempts. Keep one ledger across restarts. Only one slot per pool is active at a time. The client returns a one-use opaque bearer lease to `POST /api/session/release` on teardown. A lost lease expires in 135 seconds. Releasing a slot never refunds a take. A credential count cannot limit the cost of an already connected call. Set `SIGNFLOW_PROVIDER_CAP_CONFIRMED=yes` only after verifying a real provider-enforced spend ceiling. Verify provider and proxy rate limits too.
4. **Contract** — Recheck the [realtime guide](https://docs.sign-speak.com/guides/realtime), [REST schema](https://api.sign-speak.com/v1/openapi.json) and [event schema](https://api.sign-speak.com/v1/asyncapi.json). Direct schema retrieval was unavailable during initial development. Verify session response shape, ICE, authentication, CORS and exposed call Location, event payloads and DELETE behavior against a real account. Do not silently replace a failed call with scripted text.
5. **Freeze** — Run the checks below, package, hash, and compare the unpacked contents with the tested files. Record the exact commit, checksums, environment, public URLs, test evidence and store state. Preserve a separate immutable deployment for judges. A versioned path served by a changing installation is not a frozen deployment. Keep the submitted version reachable through January 5, 2027 Eastern.
6. **Release** — Get the owner’s authorization for public distribution, submit the first verified Chrome build to the [dashboard](https://chrome.google.com/webstore/devconsole), and monitor review. The owner controls the [contest submission](submission.md). Keep both logs separate.

### Test matrix

This is a verification checklist. An automated command identifies how to reproduce a check. Only a recorded run establishes a pass. Keep transcripts and personal media out of test reports.

| Target | Procedure and expected outcome | Evidence required |
| --- | --- | --- |
| Core | Run `npm test`. Change Maya’s time, disable context and present two invitations. Check exact spans and prices, misleading source instructions, uncertainty, precise range replacement and history. | Deterministic fixtures |
| API | Test missing or wrong access, other origins, disabled capacity, reserved judge pool, failed mint and provider response filtering. | Mock service and fresh ledger |
| Camera | Test video-only capture, admission, provisional replacement, duplicate final, late results, denial, cancellation and teardown. | Mock WebRTC and a separate real run |
| Browser | Run `npm run test:browser` after build. Review practice, correction, insertion and mismatch behavior. | Local automation report |
| Packaged Chrome | Extract the exact ZIP on fresh macOS and Windows profiles. Test action, shortcut, tab switch, focus change, changed contents, changed selection, navigation, hidden panel, protected fields and retry. Instrument a test form to verify zero submits and one write. | Manual on each OS, pending |
| Windows | On a clean test account install, launch, capture a native Edit control, replace its selection, test a shortcut collision, change focus and try an unsupported editor. Test upgrade, Quit and uninstall. | Full lifecycle pending |
| Hosted demo | Visit the frozen URL in a fresh browser with no local services. Test scripted mode without a code, then test the configured live path using private judge access. Check support and privacy links. | External network, pending |
| Accessibility | Complete both tasks by keyboard. Check focus, status announcements with a screen reader, 200% zoom, mobile width, reduced motion, high contrast and sound off. | Assistive technology checks pending |
| Real recognition | With explicit processing permission, verify one real Glance result from a willing adult signer, camera shutdown, teardown, cold start, denied permission and recovery. Distinguish provider output from any subsequent corrections. | Authorized live evidence pending |
| User experience | Collect intended meaning before viewing output. Counterbalance typing, plain signing and context-assisted drafts. Record correct completion time, errors, effort, preference, sample size and failures. | No participant data |

For every manual run record device, OS, browser or package version, test date, expected result, actual result and any regression. Seek separate permission for processing, judge replay and public footage. Never repurpose a public clip as a fixture.
