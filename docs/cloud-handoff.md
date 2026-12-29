# SignFlow Windows 0.5.1 handoff

Start from the tip of this branch, based on private main at 49b57ef. Read docs/quick-signing.md, docs/onboarding.md and docs/follow-up-2.md for context. The following changes supersede the old manual-start behavior. This is a work request. Verify each change before reporting it as shipped.

## Development and delivery

- Keep the repository, test artifacts and releases private. Use Codex Cloud for development and routine automated tests in every iteration. Parallelize independent tasks with subagents when useful. Use hosted Windows CI for Windows checks and packaging. Do not publish to a store.
- Keep real credentials, local .env files, recordings and personal app data off the cloud. Use synthetic video, mocked recognition and isolated test fixtures. Do not call the paid provider in CI.
- The local desktop session handles installation of the verified private build. Keep the existing local broker and launcher compatible. Preserve user settings, one Start menu entry and a way back to the previous build. Document any install changes.
- The user runs all interactive checks on their PC after installation. Never control their desktop, open a separate input test window there, use their webcam or type into their apps. Give them a short checklist with expected results for just the checks that require real hardware or applications.

## Shortcut and signing bar

- From a supported focused input, double-tapping Caps Lock should show only the floating bar and immediately begin video-only signing when configured and permitted. Keep the alternate shortcut. No Start click or remember checkbox. Respect camera permissions and explicit disabling. Put a concise explanation of camera use, video sharing and credits in onboarding and settings. Remove obsolete opt-in copy and hackathon or diagnostic text from user-facing surfaces.
- Reduce the current 200 by 54 bar to about 160 by 40 logical pixels with proportionally smaller buttons, usable hit targets, clear focus and an animated signing indicator. Center above the active display's taskbar. Preserve first-paint fixes, avoid a blank bar, keep focus in the target and allow the editor to open intentionally.
- The checkmark finishes once. Cross, Escape or repeating the shortcut cancels and stops the camera. Late results must never insert after cancellation.

## Real destinations

- Improve direct insertion at the captured caret or selection in everyday apps. Cover Windows editors, browser fields, text areas, rich web editors and Electron inputs where safely supported. Verify app, field, selection and unchanged contents before a single write. Preserve surrounding text. Never submit a form or send a message.
- Avoid blind typing, automatic clipboard changes and retries. Protect sensitive and recipient fields. If the destination changed or cannot be verified, keep the result available for explicit Copy. State actual supported targets and remaining limitations.

## Evidence for the local installer

- Update regressions and docs. Run npm run check, node tests/quick-bar.mjs, the packaged camera suite and Windows smoke tests as applicable. Include old-profile upgrades, first and repeat shortcuts, focus changes, cancellation, camera errors, duplicate results, first paint and display scaling. Distinguish automated coverage from hands-on verification.
- Produce a versioned private Windows NSIS test installer and SHA-256 checksum using a Windows GitHub Actions runner. Verify the package contains no credentials or test-only recognition modes. Push the work to a private branch. Return the exact commit, run and artifact links, hash, test results, unresolved limitations and local installation instructions. Report any permission blocker clearly.
- For hands-on tests, suggest a real unsent email draft and an ordinary text document. Include immediate start, bar size, signing and accepting once, replacing selected text, cancel, focus switch, unchanged Caps Lock state and camera shutdown. Do not send anything.
