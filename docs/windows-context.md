# Windows screen context

## Try it

1. For dictation in another app, open **Settings & privacy → Privacy → Screen context**. The draft inside SignFlow always uses plain text. Choose **Active window** for a message or **Selected text** for one visible selection. For a second monitor, choose **Display** and check the screen name and size. **Next take only** reverts to the previous scope. Uncheck it to keep this choice until you quit.
2. To limit a window or display, open **Limit capture area**. Enter left, top, width and height as percentages of the client area or monitor, then apply the crop. Choose **Prefer local OCR** for an image or incomplete accessibility text.
3. Focus the intended reply field and double-tap Caps Lock. Finish signing. Resolve any missing words or uncertainty in the translation first.
4. Check the local excerpt. Delete unrelated lines, names or private details. Correct OCR mistakes, especially times, amounts and reading order. If the message changed, the original stays selected until you choose **Use new options**. If no safe text appears, paste only what is needed.
5. Choose **Approve & resolve** only if you want the accepted draft and approved text processed externally. See [provider, cost and consent details](context.md). Inspect the source of each protected term, then insert or copy once. Check the destination before retrying an unconfirmed write. Nothing is submitted by SignFlow.

To reply in a different app, first use **Pin excerpt** in the source review, close that take, then choose **Saved pins**. Focus the destination in the other app and start a new take. Check only the pins needed for that draft. A pin is a static quote. It does not track the original app or select a destination. **Clear scope and pins** resets the shortcut and removes saved pins. Quit to end the session.

## What Windows can verify

- With context off, the source helper does not run. With it on, SignFlow starts a one-shot read at invocation while the bar is nonactivating. Window and display scopes are read again at Finish. The source reader has no insertion commands, screen watcher or clipboard fallback.
- Selected text requires a visible UI Automation text range in the focused app. Multiple selections, embedded objects, protected controls and providers without usable bounds can fail. A browser selection may disappear as soon as the reply field receives focus. Pin the excerpt before moving, or paste it into review.
- Window and display scans use visible static UI Automation text with physical bounds. They omit edit controls, protected fields, toolbars, offscreen elements and covered rectangles. Chromium requires an identifiable document. A page with multiple exposed documents, an inaccessible app, a rapidly changing layout or an oversized tree may yield no excerpt. The display can include several apps. Prefer a selection or crop to avoid unrelated text.
- When text is missing or a visible image may contain more information, the reader can use Windows OCR. It checks window positions, masks higher windows and sensitive controls, copies allowed rectangles into memory and disposes image buffers locally. No screenshot file or screenshot IPC is used. An installed OCR language and compatible Windows runtime are required. A missing pack, denied read or unsafe area can return no text. Automatic mode can retain available UI Automation text.
- Windows accessibility providers can omit controls, expose misleading labels, or fail to report a covered element inside one app. OCR can misread columns or split a phrase. The preview orders lines from top to bottom, then left to right. Treat complex layouts and unlabelled custom widgets as uncertain. Review a smaller excerpt or provide it yourself. Filters cannot recognize every secret.
- Window rechecks bind to the process, window and accessible document identity. Display rechecks bind to the selected monitor. A changed source never silently replaces the approved version. A separate helper checks the destination window, focus, field identity, value and selection before writing. With context enabled it also compares accessible ancestors. A tab or thread that reuses identical accessibility metadata can be indistinguishable. If unsure, retarget deliberately or copy.

## Verification

Run the bridge checks with Node 22.19 or newer.

```sh
node --experimental-strip-types --test tests/desktop-source.test.mjs tests/desktop-payload.test.mjs
```

Windows builds require the Windows 10 or 11 SDK and .NET Framework 4.8 targeting pack. The packaging script builds the native reader and runs synthetic rectangle, masking, reading order and privacy tests for AnyCPU and x86. Those tests model a 150% secondary display with a negative origin. They do not prove physical multi-monitor behavior.

On the disposable Windows runner, `tests/windows-context.mjs` runs the staged shortcut flow in independent native and Chrome fixtures. `tests/windows-source.mjs` checks selection, a password field, hidden content and a same-title tab switch. The OCR check reports an explicit warning when no result is available. For a hardware check, place a monitor to the left of the primary screen, set scaling to 150%, put a different synthetic invitation on each screen, then choose and crop the secondary screen. Confirm that only the intended lines appear. Disconnect that display and confirm that the old choice cannot read the primary screen.
