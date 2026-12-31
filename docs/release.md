# SignFlow 0.6.3 private release

[Private build notes](judge-build.md) · [Windows shortcut](quick-signing.md) · [First run](onboarding.md) · [Screen context](windows-context.md) · [Migration inventory](windows-migration.md)

The last 0.6.2 baseline is preserved in Git at `1f2a000`. Its evidence and digests apply only to those builds. Use `npm ci` and `npm run check`, then `npm run test:packaged-camera`. On Windows, `npm run package:win` builds and verifies the setup and writes checksums for only the current installer and portable HTML. Keep owner tools and testing fixtures out of the judge package.

### Release gates

1. **Access** — Confirm registration, publisher contact, account agreements, credit balance, explicit spend authorization and any example footage permissions. Keep keys and judge credentials in private server configuration.
2. **Host** — Provision HTTPS and persistent storage for the API. The Node process listens on loopback. Put a TLS reverse proxy on the same host. Disable recording of request bodies, sensitive headers and signed URLs. Set a trusted `SIGNFLOW_ORIGIN` before building and exact comma-separated `SIGNFLOW_ALLOWED_ORIGINS` on the server. Include `app://signflow` only if used. Verify actual client origins. Never allow arbitrary or null origins.
3. **Capacity** — Use different random access and judge codes of at least 16 characters. Set positive take counts only within the approved allocation. The SQLite ledger reserves a take **before** minting, including failed attempts. Keep one ledger across restarts. Only one slot per pool is active at a time. The client returns a one-use opaque bearer lease to `POST /api/session/release` on teardown. A lost lease expires in 135 seconds. Releasing a slot never refunds a take. A credential count cannot limit the cost of an already connected call. Set `SIGNFLOW_PROVIDER_CAP_CONFIRMED=yes` only after verifying a real provider-enforced spend ceiling. Verify provider and proxy rate limits too.
4. **Contract** — Recheck the [realtime guide](https://docs.sign-speak.com/guides/realtime), [REST schema](https://api.sign-speak.com/v1/openapi.json) and [event schema](https://api.sign-speak.com/v1/asyncapi.json). Direct schema retrieval was unavailable during initial development. Verify session response shape, ICE, authentication, CORS and exposed call Location, event payloads and DELETE behavior against a real account. Do not silently replace a failed call with scripted text.
5. **Freeze** — Run the checks below, package, hash, and compare the unpacked contents with the tested files. Record the exact commit, checksums, environment, public URLs, test evidence and the configured public origins. Preserve a separate immutable deployment for judges. A versioned path served by a changing installation is not a frozen deployment. Keep the submitted version reachable through January 5, 2027 Eastern.

Distribution and submission remain with the owner.

### Test matrix

This is a verification checklist. An automated command identifies how to reproduce a check. Only a recorded run establishes a pass. Keep transcripts and personal media out of test reports.

| Target | Procedure and expected outcome | Evidence required |
| --- | --- | --- |
| Core | Run `npm test`. Change Maya’s time, disable context and present two invitations. Check exact spans and prices, misleading source instructions, uncertainty, precise range replacement and history. | Deterministic fixtures |
| API | Test missing or wrong access, other origins, disabled capacity, reserved judge pool, failed mint and provider response filtering. | Mock service and fresh ledger |
| Camera | Test video-only capture, admission, provisional replacement, duplicate final, late results, denial, cancellation and teardown. | Mock WebRTC and a separate real run |
| Browser | Run `npm run test:browser` after build. Review practice, correction, insertion and mismatch behavior. | Local automation report |
| Chrome and Edge on Windows | In disposable profiles exercise the shortcut, ordinary fields and ProseMirror. Change the tab, field, invitation and caret. Check one verified edit, no wrong-field writes and zero sends. | Isolated Windows logs and manual review |
| Windows | On a clean test account install, launch, capture a native Edit control, replace its selection, test a shortcut collision, change focus and try an unsupported editor. Test upgrade, Quit and uninstall. | Full lifecycle pending |
| Hosted demo | Visit the frozen URL in a fresh browser with no local services. Test scripted mode without a code, then test the configured live path using private judge access. Check support and privacy links. | External network, pending |
| Accessibility | Complete both tasks by keyboard. Check focus, status announcements with a screen reader, 200% zoom, mobile width, reduced motion, high contrast and sound off. | Assistive technology checks pending |
| Real recognition | With explicit processing permission, verify one real Glance result from a willing adult signer, camera shutdown, teardown, cold start, denied permission and recovery. Distinguish provider output from any subsequent corrections. | Authorized live evidence pending |
| User experience | Collect intended meaning before viewing output. Counterbalance typing, plain signing and context-assisted drafts. Record correct completion time, errors, effort, preference, sample size and failures. | No participant data |

For every manual run record device, OS, browser or package version, test date, expected result, actual result and any regression. Seek separate permission for processing, judge replay and public footage. Never repurpose a public clip as a fixture.
