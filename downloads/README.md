# SignFlow Windows preview · 9ab6aae

[Download the preview ZIP](https://github.com/mikelord007/signflow/raw/refs/heads/cloud/signflow-windows-preview/downloads/SignFlow-Windows-Preview-9ab6aae.zip). Use **Extract All** first.

- For the desktop app, quit SignFlow from the tray and open **Open SignFlow Preview.cmd**. It uses the Windows runtime in an existing 0.6.3 or 0.7.0 install. The preview has its own folder and settings. The desktop uses the shared service for live signing. Starting a live take can share camera video and use allowances.
- For an offline look without an install, double-click **Browser Preview.html**. Try the example, window resizing and Settings tabs. The browser simulates desktop settings and cannot register global shortcuts, show native overlays or insert into other apps.
- To return, quit the preview from the tray and start your usual SignFlow from the Start menu. See the included Read me for removal instructions.

The unsigned ZIP is a private testing aid. It passed staging with simulated native files, a payload check against the production desktop bundle, and a Chromium interaction test of the offline HTML. Its native launcher still needs verification on a Windows machine.

## Build the full installer on Windows

[Download the one-click Windows builder](https://github.com/mikelord007/signflow/raw/refs/heads/cloud/signflow-windows-preview/downloads/Build-SignFlow-Windows.zip). Extract it on x64 Windows 10 or 11 and double-click **Build SignFlow.cmd**. It fetches the latest Windows branch, offers to install missing tools and opens the verified output folder. With Git and PowerShell 7 installed, it can download tools directly if WinGet is unavailable. Existing users can rerun the same launcher. [Setup and troubleshooting](https://github.com/mikelord007/signflow/blob/cloud/signflow-windows-workspace/docs/windows-local-build.md).

### Manual build

Use x64 Windows, PowerShell 7, Node.js 24, the Windows 10 or 11 SDK with the .NET Framework tools including Tlbimp.exe, the .NET Framework 4.8 targeting pack and NSIS 3.11 or newer. Put makensis.exe on PATH or set MAKENSIS to its full path.

In a new folder in PowerShell 7, sign into GitHub with repository access, then run

```powershell
git clone --branch cloud/signflow-windows-workspace --single-branch https://github.com/mikelord007/signflow.git SignFlow-Windows
Set-Location SignFlow-Windows
npm ci
npm run package:win
```

The repository script builds all three Windows architectures, validates the payload and writes `release\SignFlow-0.7.0-Setup.exe` and its checksum. Running that installer upgrades the regular installation. For a side-by-side trial use the preview above.

## Reproduce the preview kit

On this preview branch, run `npm ci` and `npm run build` with no environment overrides. Run `node scripts/windows-preview/build.mjs preview-kit` with a new output directory. Compress the contents of preview-kit, extract into a new folder, and run `node scripts/windows-preview/verify.mjs path-to-extracted-folder` with Playwright Chromium installed and a writable `.work` directory. The optional `--offline-route` switch serves the extracted single HTML file from memory for environments where local file navigation is disabled.
