# Desktop platform direction

Keep one Electron application and use a small native adapter on each operating system. The Windows installer is the only desktop build in 0.5.5. The macOS and Linux entries below describe proposed work.

The shared renderer owns signing, video-only capture, translation, review, settings, and explicit Copy. The main process owns the shortcut, permissions, non-activating bar and lifetime of one captured destination. A native helper keeps the sensitive field snapshot in memory and exposes only a display label and bounds. At acceptance it checks the original target again, attempts at most one edit, verifies the result, and exits. If no field is available, review keeps an editable translation. Alt+Shift+Z authorizes one new capture at the selected destination. Copy is always explicit. Closing or canceling the bar invalidates the capture.

| Platform | Native work |
| --- | --- |
| Windows | Use Win32 Edit and Rich Edit messages and Windows UI Automation for supported native fields, Chromium web inputs and address bars. Keep the shortcut watcher and per-user installer. See [supported fields](quick-signing.md#where-insertion-works). |
| macOS | Use a signed Swift helper or native module with AXUIElement for the focused app, field, selected text range and value. Require Accessibility permission, a nonsecure editable role and a writable selected-text attribute. Reject focus, range and content changes. Replace the selection without simulating keys or changing the pasteboard. Use a nonactivating NSPanel if Electron cannot retain focus across Spaces. |
| Linux | Evaluate AT-SPI editable text and desktop shortcuts with the desktop portal. Permission and compositor support vary. Keep Copy available where verification is incomplete. |

## Windows startup

A configured desktop installation can load the next bar into a hidden renderer. It paints local assets and waits for activation. It cannot request video, contact the provider, reserve a session or read a destination while idle. Each activated window is used once. The next one starts with a fresh React tree and no previous translation. If the hidden window is unavailable, the shortcut creates a new one.

On activation, field discovery runs in parallel with camera setup. Once the local session check passes, the shortcut opens the camera, requests one session credential and starts a TLS handshake in parallel. This can consume a take even if camera access fails. The video call requires both a live track and the credential. Other signing paths wait for the camera before requesting a credential. With the shortcut, WebRTC can start discovering routes as soon as the credential arrives, even if camera startup is still in progress. Windows sends the offer when discovery finishes, when relay routes cover every transport, or after 1.45 seconds, whichever comes first. This lets the first offer include available relay routes even on networks where later updates may fail. Browser clients can send earlier when a route is available. Later routes are sent to the verified call URL. If the Windows video connection has not opened in 20 seconds from the offer, SignFlow releases the camera and reports a video connection error. An open channel waiting for admission keeps the overall 60-second setup deadline.

On supported Windows shortcut clients, the first encoded frame starts the 45-second capture deadline and the green cue. An in-memory VP8 queue holds up to 32 MiB. The sender plays the frames in capture order once the channel opens and Sign-Speak admits the call. Finishing stops the camera immediately. The app waits for the last frame before ending recognition. Early finals require review. Canceling stops capture and discards any pending video. If the capture APIs are missing, the original live path waits for admission before the green cue.

## First macOS milestone

Build a small, signed test bundle with a stable bundle identifier. Request camera permission only when needed, include the camera usage description and limit entitlements to the features enabled. Explain Accessibility access before requesting it and identify the actual requesting process. Start with an ordinary registered shortcut. Treat double Caps Lock as a separate experiment because macOS handles lock state differently and keyboard monitoring may need extra permission.

Test TextEdit, a browser textarea and an Electron draft in an isolated account. Verify caret and selection replacement, focus loss, secure-field refusal, denied permissions, cancellation, camera shutdown, first paint, scaled displays and full-screen Spaces. Confirm that reinstalling a signed update preserves settings and that permission revocation works. Only broaden the native surface if those tests demonstrate an Electron limitation. A full native rewrite would still need the same per-app accessibility checks.
