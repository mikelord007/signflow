# Desktop platform direction

Keep one Electron application and use a small native adapter on each operating system. The Windows installer is the only desktop build in 0.5.1. The macOS and Linux entries below describe proposed work.

The shared renderer owns signing, video-only capture, translation, review, settings, and explicit Copy. The main process owns the shortcut, permissions, non-activating bar and lifetime of one captured destination. A native helper keeps the sensitive field snapshot in memory and exposes only a display label and bounds. At acceptance it checks the original target again, attempts at most one edit, verifies the result, and exits. An unavailable field or uncertain result leaves the text available for Copy. Closing or canceling the bar invalidates the capture.

| Platform | Native work |
| --- | --- |
| Windows | Use Win32 Edit and Rich Edit messages and Windows UI Automation for supported Chromium fields. Keep the shortcut watcher and per-user installer. See [supported fields](quick-signing.md#where-insertion-works). |
| macOS | Use a signed Swift helper or native module with AXUIElement for the focused app, field, selected text range and value. Require Accessibility permission, a nonsecure editable role and a writable selected-text attribute. Reject focus, range and content changes. Replace the selection without simulating keys or changing the pasteboard. Use a nonactivating NSPanel if Electron cannot retain focus across Spaces. |
| Linux | Evaluate AT-SPI editable text and desktop shortcuts with the desktop portal. Permission and compositor support vary. Keep Copy available where verification is incomplete. |

## First macOS milestone

Build a small, signed test bundle with a stable bundle identifier. Request camera permission only when needed, include the camera usage description and limit entitlements to the features enabled. Explain Accessibility access before requesting it and identify the actual requesting process. Start with an ordinary registered shortcut. Treat double Caps Lock as a separate experiment because macOS handles lock state differently and keyboard monitoring may need extra permission.

Test TextEdit, a browser textarea and an Electron draft in an isolated account. Verify caret and selection replacement, focus loss, secure-field refusal, denied permissions, cancellation, camera shutdown, first paint, scaled displays and full-screen Spaces. Confirm that reinstalling a signed update preserves settings and that permission revocation works. Only broaden the native surface if those tests demonstrate an Electron limitation. A full native rewrite would still need the same per-app accessibility checks.
