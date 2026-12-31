# Mac handoff • Windows desktop refinements

The Windows branch `cloud/signflow-windows-workspace` starts at `01844f7` on `cloud/signflow-ui-redesign` (0.7.0). The Windows renderer uses the existing desktop bridge name and the `.panel.windows` class. Mac UI, permissions, shortcuts, packaging and tests remain with the Mac agent. No preference keys, IPC methods or native shortcut registrations changed.

## What changed on Windows

- **Workspace** — `packages/ui/windows.css` removes the 860 px cap, outer border and shadow. At 900 CSS px and above the header includes the main navigation. Dictation fills the remaining width and height with a resizable window, flexible draft and a 340–480 px tools column. Narrow windows stack the tools below the draft. Support form places the answers beside the camera and explanation on wide screens.
- **Draft tools** — `workspace.tsx`, `screen-context.tsx` and `writing.tsx` group screen scope and pasted text under Context, approved excerpts under References and suggestions and preferences under Spelling. These panels remain mounted across tab changes. Entering References refreshes pin metadata. Leaving it cancels any pending resolution. Source review and explicit approval still precede sharing. The result report opens from **How this worked** beside Copy or Insert via `take-report.tsx`.
- **Settings & privacy** — `windows-workspace.tsx` supplies two reusable tab lists with a visible selection, arrow keys, Home and End. Categories replace scroll links. Camera contains connection, device and model. Shortcuts contains the current binding, Change shortcut, auto-start, cancel and recovery. Flow Dive contains Pip visibility and data use. Display & sound contains preview, framing, sounds and timeout. Privacy retains camera consent, reset and data handling. Shorter labels and separated switch rows replace repeated instructions. Forced colors uses native checkboxes.
- **Editing shortcuts** — Change shortcut opens an inline field with Save, Cancel, Escape and Restore double Caps Lock. Windows supports typed or captured Ctrl + Shift or Ctrl + Alt combinations. Registration still goes through the existing bridge. Keep Mac modifier validation, recovery keys and permissions guidance if porting.
- **Other surfaces** — `flow-dive.tsx` shows a short finish/cancel hint and names the new setting. `form.tsx` shortens destination guidance. `sign-status.tsx` shortens camera guidance. Optional detail sections retain their functionality. Actual device, model, source and duration lists remain native choices.

## Verification notes

`scripts/build.mjs` includes the scoped Windows CSS last in the desktop bundle. Windows coverage lives in `tests/desktop-design.mjs`, `tests/editor-context.mjs` and `tests/tour-ui.mjs`. Check 1426 × 870 and 1920 × 1080, then 900, 464 and 320 px widths. Check tab order, preserved edits, shortcut cancellation and restore, camera selection, approval and Undo. The Windows workflow includes the new branch.

The existing `tests/mac-ui.mjs` editor comparison assumes identical screenshots at 464 × 780. Expect a difference while the platforms have separate editor designs. Review that assertion when porting. The Flowbar and mascot comparisons are independent. No Mac build or Mac-specific test was run for this change.

## Testing the Windows UI without Actions

The private `cloud/signflow-windows-preview` branch carries a Windows testing kit for renderer commit `9ab6aae`. Its launcher copies a compatible installed Windows runtime and native helpers into a separate user folder. The preview uses an isolated profile and the same desktop renderer as the Windows workspace. Its optional HTML file uses a simulated bridge for offline practice. The kit changes no app behavior, production packaging, Mac code or platform permissions. There is no corresponding Mac feature to implement.

## One-click local Windows installer build

`Build SignFlow.cmd` downloads the Windows branch into a fresh checkout on the user's x64 Windows PC. `scripts/build-windows-local.ps1` checks dependencies, offers WinGet setup, runs the existing Windows packager and checks the resulting installer digest. Builds and their commit IDs stay in separate local folders. This is Windows developer tooling only. No renderer, saved preference, macOS packaging or installer behavior changed. See [Windows build instructions](windows-local-build.md).

## Windows setup without WinGet

The existing launcher now fetches a PowerShell setup step that offers direct downloads when WinGet is unavailable after checkout. It verifies the selected NSIS, .NET Framework Developer Pack, Windows SDK and Node.js installers against `scripts/windows-build-tools.json`, asks for approval and checks the installed tools again. The desktop renderer, Mac build, installed app and saved settings are unchanged.
