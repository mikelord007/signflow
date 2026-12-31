# Windows and web migration in 0.6.3

The starting tree was clean on `main` at `1f2a000` (0.6.2). That revision preserves the last private build instructions and earlier test reports. No external listing, release or contest entry is managed by this migration.

## Inventory and replacement behavior

| Earlier extension behavior | Current behavior and boundaries |
| --- | --- |
| Toolbar, side panel, browser keyboard command and camera permission helper | Launch SignFlow from Start. Double-tap Caps Lock or press Ctrl+Shift+Space. The web demo uses ordinary browser controls. Camera permissions are handled by Windows or by the connected site. |
| Page selections, pinning and exact source inspection | Use [Windows screen context](windows-context.md) when the app exposes safe text. If a selection is missing or evidence is incomplete, paste just the needed excerpt. A source pin never chooses a destination. |
| Tab, document, composer and thread checks | Windows checks accessible field identity, text, selection and focus. Context-bound writes also compare accessible ancestors. Browser document and tab identifiers are unavailable. Identical accessible content can hide a different conversation. Confirm the recipient yourself and use Copy if uncertain. |
| Timed in-page cursor placement and DOM range replacement | Reposition the caret and explicitly retarget a supported field. If the editor changes or hides the selection, inspect the field and paste manually. Do not retry an uncertain write without checking it first. |
| Focused form capture, label and error links, batch fill and undo | The [practice form](judges.md) retains pinning, selected answers, stale-value guards, a single correction and undo. Connected web signing supports ASL error playback after excerpt review and consent. Offline practice previews text only. In another app Windows cannot reliably link a website error to its input. Check the error and copy or insert a single answer into a verified field. |
| Site-specific spellings and contact preferences | Web practice uses its own storage. Windows uses the target app when available. Shared review, spelling, form and avatar components remain in the React editor. |

## Retired dependencies and test coverage

- Removed the MV3 manifest, toolbar action, service worker, side panel, isolated page scripts, camera helper, icons and ZIP builder. Retired the `sidePanel`, `activeTab` and `scripting` permissions, browser host grants, tab API listeners, origin-specific setup and Chrome Web Store instructions.
- Removed the browser packaging command, archive fixture, DevTools unpacked-loader calls and panel automation. No npm package was exclusive to the retired client. Playwright still drives web and Windows checks. The ProseMirror test dependencies construct real editors on disposable Windows profiles. Chromium runtime files belong to Electron.
- `tests/browser.mjs` covers website layouts, evidence, stale replies, retargeting and keyboard practice offline. `tests/form-browser.mjs` and `tests/avatar-ui.mjs` cover one-field recovery, stale error text, consent, synthetic playback and guarded fill. `tests/packaged-camera.mjs` runs the connected web bundle against a local WebRTC peer. `tests/camera-stats.test.mjs` preserves transport counter and reference checks.
- `tests/windows-chromium.mjs` exercises ordinary fields and ProseMirror through the native helper in Chrome, Edge and Electron. It includes changed focus, value and caret, hidden and disabled fields, a replacement editor, a changed accessible conversation and zero submissions. `tests/windows-tab-return.mjs` exercises the real shortcut. `tests/windows-context.mjs` covers the staged Windows workflow. These require a disposable Windows runner. See [private release checks](release.md) for evidence requirements.
