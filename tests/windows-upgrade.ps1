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
function Install-TestBuild {
    $installer = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
    if ($installer.ExitCode -ne 0) { throw 'Silent install failed.' }
    if (@(Get-ChildItem -LiteralPath $programs -Filter 'SignFlow*.lnk').Count -ne 1) { throw 'Expected one shortcut.' }
}
Install-TestBuild
if ($shell.CreateShortcut($link).TargetPath -ne "$dest\SignFlow.exe") { throw 'Unexpected practice target.' }
./scripts/install-local.ps1 -Install
$launcher = "$dest\SignFlowLauncher.exe"
$hash = (Get-FileHash -LiteralPath $launcher).Hash
New-Item -ItemType Directory -Path $profile | Out-Null
Set-Content -LiteralPath "$profile\quick-sign.txt" -Value 'no' -NoNewline
Set-Content -LiteralPath "$profile\shortcut.txt" -Value 'Ctrl+Alt+K' -NoNewline
Install-TestBuild
if ($shell.CreateShortcut($link).TargetPath -ne $launcher -or (Get-FileHash -LiteralPath $launcher).Hash -ne $hash) {
    throw 'Upgrade replaced local mode.'
}
if ((Get-Content -Raw "$profile\quick-sign.txt") -ne 'no' -or (Get-Content -Raw "$profile\shortcut.txt") -ne 'Ctrl+Alt+K') {
    throw 'Upgrade altered existing preferences.'
}
Write-Output 'Clean install, payload comparison, in-place reinstall, single local shortcut and synthetic preferences passed.'
