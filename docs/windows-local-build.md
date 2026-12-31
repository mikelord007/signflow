# Build the SignFlow installer on Windows

Use **Build SignFlow.cmd** on an x64 Windows 10 or 11 computer. The file can live on your desktop. You need internet access and a GitHub account with access to the private repository. Each launch downloads and runs the latest code on `mikelord007/signflow` branch `cloud/signflow-windows-workspace`. This works independently of GitHub Actions.

1. Extract the ZIP if you downloaded the builder as an archive. Double-click **Build SignFlow.cmd**.
2. On first use, sign in to GitHub through Git for Windows if prompted. The builder lists missing tools and asks before installing them with WinGet. Windows may ask for administrator approval for those tools. Allow several GB for downloads and build files.
3. When File Explorer opens, look for **SignFlow-0.7.0-Setup.exe**. The version follows the checked-out source. Quit SignFlow and any preview from the tray before running the installer. Building alone leaves your installation unchanged.

Keep the same launcher and open it again after new Windows changes are pushed. Each successful build has a dated folder in `%LOCALAPPDATA%\SignFlow Builds` with the verified installer, checksums, practice HTML and `commit.txt`. The folder name ends with the first ten characters of the Git commit. Earlier builds stay in place. You can remove old dated folders when you no longer need them.

## First-run setup

The script uses Git for Windows, PowerShell 7, Node.js 22.14 or newer with npm, NSIS 3.11 or newer, the .NET Framework 4.8 Developer Pack and Windows 10 or 11 SDK with the .NET Framework tools and Windows Runtime references. The default setup offers Node.js 24 and SDK 10.0.22621 when needed. WinGet is supplied by Microsoft App Installer.

- If setup needs a restart, finish installing the tools and run the launcher again. If WinGet is unavailable, install the listed missing tools manually.
- If Git says the repository is missing or access is denied, use the account that can open [the Windows branch](https://github.com/mikelord007/signflow/tree/cloud/signflow-windows-workspace). Use Git's sign-in window. Never put a token in the script.
- If a build fails, the console stays open at the error. The builder removes its own temporary checkout after a normal exit, including on failure. An interrupted build may leave a folder starting with `src-`. Confirm it is no longer in use before deleting it.
- The installer is an unsigned private development build. The existing `npm run package:win` process tests native helpers, checks runtime downloads and checks the packaged x64, ARM64 and x86 payloads. The launcher independently compares the finished installer with its SHA-256 record before opening the output folder.
