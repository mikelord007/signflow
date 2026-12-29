# Use the exact x64 job artifact. No source build or local broker on this host.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -ne 'Arm64') {
    throw 'Requires a disposable hosted Windows ARM64 runner.'
}
$version = (Get-Content -Raw ./package.json | ConvertFrom-Json).version
$setup = (Resolve-Path "./release/SignFlow-$version-Setup.exe").Path
$digest = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash
if ((Get-Content -Raw -LiteralPath "$setup.sha256").Trim() -ne "$digest  SignFlow-$version-Setup.exe") {
    throw 'Installer checksum failed.'
}
$dest = Join-Path $env:LOCALAPPDATA 'Programs\SignFlow'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'SignFlow.lnk'
if ((Test-Path $dest) -or (Test-Path $link)) { throw 'Expected a clean runner.' }
$installer = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
if ($installer.ExitCode -ne 0) { throw 'Silent ARM64 installation failed.' }
if ((New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath -ne "$dest\SignFlow.exe") {
    throw 'Missing or incorrect Start shortcut.'
}
$reader = [Reflection.PortableExecutable.PEReader]::new([IO.File]::OpenRead("$dest\SignFlow.exe"))
try {
    if ($reader.PEHeaders.CoffHeader.Machine.ToString() -ne 'Arm64') { throw 'Expected native ARM64 Electron.' }
} finally { $reader.Dispose() }
Write-Output "Installed native ARM64 from $digest"
$work = New-Item -ItemType Directory -Path '.work\arm-test' -Force
$stage = Join-Path $work.FullName 'stage-arm64'
Copy-Item -LiteralPath $dest -Destination $stage -Recurse
& "$PSScriptRoot\desktop-smoke.ps1" -Stage $stage
