# Disposable hosted runner only. Never launch the app or the local broker.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'This install test is for a fresh GitHub-hosted runner only.'
}
$version = (Get-Content -Raw ./package.json | ConvertFrom-Json).version
$setup = (Resolve-Path "./release/SignFlow-$version-Setup.exe").Path
$dest = Join-Path $env:LOCALAPPDATA 'Programs\SignFlow'
$profile = Join-Path $env:APPDATA 'SignFlow'
$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs 'SignFlow.lnk'
$shell = New-Object -ComObject WScript.Shell
foreach ($path in $dest,$profile,$link) {
    if (Test-Path -LiteralPath $path) { throw 'Expected a clean test profile.' }
}
$native = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
$stageName = @{ X64='stage'; X86='stage-ia32'; Arm64='stage-arm64' }[$native]
$machine = @{ X64='Amd64'; X86='I386'; Arm64='Arm64' }[$native]
if (!$stageName) { throw "Unexpected runner architecture $native" }
$stage = (Resolve-Path ".work/desktop/$stageName").Path
$payload = Get-ChildItem -LiteralPath $stage -File -Recurse -Force
function Assert-NativePayload([switch]$LocalMode) {
    $reader = [Reflection.PortableExecutable.PEReader]::new([IO.File]::OpenRead((Join-Path $dest 'SignFlow.exe')))
    try {
        if ($reader.PEHeaders.CoffHeader.Machine.ToString() -ne $machine) {
            throw "Installer selected the wrong runtime for $native."
        }
    } finally { $reader.Dispose() }

    # Compare the complete inventory in both directions. Extra copies under
    # architecture subfolders, or a second runtime overwriting this one, fail.
    $expected = @('Uninstall.exe')
    if ($LocalMode) { $expected += 'SignFlowLauncher.exe' }
    foreach ($item in $payload) {
        $name = [IO.Path]::GetRelativePath($stage, $item.FullName)
        $expected += $name
        $installed = Join-Path $dest $name
        if ((Get-FileHash -LiteralPath $installed).Hash -ne (Get-FileHash -LiteralPath $item.FullName).Hash) {
            throw "Installed $name differs from the $native stage."
        }
    }
    $actual = Get-ChildItem -LiteralPath $dest -File -Recurse -Force |
        ForEach-Object { [IO.Path]::GetRelativePath($dest, $_.FullName) }
    if (Compare-Object $expected $actual) { throw 'Installed files differ from a single native payload.' }
    Write-Output "Verified one $native payload with $($payload.Count) staged files."
}
function Install-TestBuild {
    $installer = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
    if ($installer.ExitCode -ne 0) { throw 'Silent install failed.' }
    if (@(Get-ChildItem -LiteralPath $programs -Filter 'SignFlow*.lnk').Count -ne 1) { throw 'Expected one shortcut.' }
}
Install-TestBuild
Assert-NativePayload
if ($shell.CreateShortcut($link).TargetPath -ne "$dest\SignFlow.exe") { throw 'Unexpected practice target.' }
./scripts/install-local.ps1 -Install
$launcher = "$dest\SignFlowLauncher.exe"
$hash = (Get-FileHash -LiteralPath $launcher).Hash
New-Item -ItemType Directory -Path $profile | Out-Null
Set-Content -LiteralPath "$profile\quick-sign.txt" -Value 'no' -NoNewline
Set-Content -LiteralPath "$profile\shortcut.txt" -Value 'Ctrl+Alt+K' -NoNewline
Install-TestBuild
Assert-NativePayload -LocalMode
if ($shell.CreateShortcut($link).TargetPath -ne $launcher -or (Get-FileHash -LiteralPath $launcher).Hash -ne $hash) {
    throw 'Upgrade replaced local mode.'
}
if ((Get-Content -Raw "$profile\quick-sign.txt") -ne 'no' -or (Get-Content -Raw "$profile\shortcut.txt") -ne 'Ctrl+Alt+K') {
    throw 'Upgrade altered existing preferences.'
}
Write-Output 'Clean install, payload comparison, in-place reinstall, single local shortcut and synthetic preferences passed.'
