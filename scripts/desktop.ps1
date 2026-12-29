param([switch]$Smoke,[switch]$SkipInstaller)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$built = Join-Path $root 'dist\desktop'
$src = Join-Path $root 'apps\desktop'
$release = Join-Path $root 'release'
$folder = if ($SkipInstaller) { 'desktop-test' } else { 'desktop' }
$work = Join-Path $root ".work\$folder"
$stage = Join-Path $work 'stage'
$appDir = Join-Path $stage 'resources\app'
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$version = (Get-Content -Raw -LiteralPath "$src\package.json" | ConvertFrom-Json).version
$out = Join-Path $work "SignFlow-$version-Setup.exe"
$electron = Join-Path $root 'node_modules\electron'
$zipName = 'electron-v32.3.3-win32-x64.zip'
$expectedHash = '8fb1d3647eb17f7eecaa8e1711ff1f2febdf7dd3eb89af76a32a258618727e13'
$cache = Join-Path $env:LOCALAPPDATA "electron\Cache\$zipName"

foreach ($asset in 'index.html','icon.ico','app.js','style.css','inter.woff2','licenses.txt') {
    if (-not (Test-Path -LiteralPath "$built\$asset")) { throw "Missing $asset. Run npm run build first." }
}
if ($version -ne (Get-Content -Raw -LiteralPath "$root\package.json" | ConvertFrom-Json).version) {
    throw 'Update desktop version before packaging.'
}
if (Test-Path -LiteralPath $stage) {
    $canonical = (Resolve-Path -LiteralPath $stage).Path
    if ($canonical -ne "$root\.work\$folder\stage") { throw 'Unexpected staging directory.' }
    foreach ($path in "$root\.work",$work,$stage) {
        if ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Refusing to clean a linked staging directory.'
        }
    }
    Remove-Item -LiteralPath $stage -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $stage,$release | Out-Null
if (Test-Path -LiteralPath "$electron\dist\electron.exe") {
    if ((Get-Content -Raw -LiteralPath "$electron\dist\version").Trim() -ne '32.3.3') { throw 'Unexpected Electron version.' }
    Copy-Item -Path "$electron\dist\*" -Destination $stage -Recurse
} elseif (Test-Path -LiteralPath $cache) {
    if ((Get-FileHash -LiteralPath $cache -Algorithm SHA256).Hash -ne $expectedHash) { throw 'Invalid cached runtime.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($cache,$stage)
} else { throw 'Run npm ci to install Electron 32.3.3 for Windows x64.' }

Rename-Item -LiteralPath "$stage\electron.exe" -NewName 'SignFlow.exe'
Remove-Item -LiteralPath "$stage\resources\default_app.asar"
New-Item -ItemType Directory -Path $appDir | Out-Null
foreach ($asset in 'index.html','icon.ico','app.js','style.css','inter.woff2','licenses.txt') {
    Copy-Item -LiteralPath "$built\$asset" -Destination $appDir
}
foreach ($file in 'guard.cjs','shortcuts.cjs','local-proxy.cjs','main.cjs','preload.cjs','start.cjs','package.json') {
    Copy-Item -LiteralPath "$src\$file" -Destination $appDir
}
$common = @('/nologo','/platform:x64','/target:exe','/optimize+',"/r:$fw\WPF\WindowsBase.dll",
            "/r:$fw\WPF\UIAutomationClient.dll","/r:$fw\WPF\UIAutomationTypes.dll")
# Embed the OS-provided native UI Automation interfaces. No interop assembly
# or SDK is needed on the install machine.
$importer = Get-Command tlbimp.exe -CommandType Application -ErrorAction SilentlyContinue
if (!$importer) {
    $importer = Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft SDKs\Windows" -Filter tlbimp.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -Last 1
}
if (!$importer) { throw 'Install the Windows SDK .NET Framework tools (Tlbimp.exe) to build the Windows adapter.' }
$tool = if ($importer.Source) { $importer.Source } else { $importer.FullName }
$interop = Join-Path $work 'uia.dll'
& $tool "$env:WINDIR\System32\UIAutomationCore.dll" /namespace:UIA "/out:$interop" /silent
if ($LASTEXITCODE -ne 0) { throw 'Could not import Windows UI Automation interfaces.' }
$targetOptions = @("/link:$interop")
if ($Smoke -and $SkipInstaller) { $targetOptions += '/define:TARGET_TEST' }
& "$fw\csc.exe" @common @targetOptions "/out:$appDir\SignFlowTarget.exe" "$src\Target.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile native field adapter.' }
& "$fw\csc.exe" @common "/out:$appDir\SignFlowCaps.exe" "$src\Caps.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile Caps Lock shortcut.' }
& "$fw\csc.exe" @common "/out:$work\CapsTest.exe" /main:CapsTests "$src\Caps.cs" "$root\tests\caps.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile Caps Lock tests.' }
& "$work\CapsTest.exe"
if ($LASTEXITCODE -ne 0) { throw 'Caps Lock shortcut tests failed.' }
& "$fw\csc.exe" @common "/link:$interop" /r:System.Windows.Forms.dll "/out:$work\DesktopTest.exe" /main:DesktopTargetTests "$src\Target.cs" "$root\tests\desktop-target.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile native tests.' }
& "$work\DesktopTest.exe"
if ($LASTEXITCODE -ne 0) { throw 'Desktop guard tests failed.' }

if ($Smoke) {
    # Use an isolated Windows runner. The smoke fixture can briefly display a bar.
    Copy-Item -LiteralPath "$root\tests\desktop-smoke.cjs" -Destination "$appDir\start.cjs" -Force
    try {
        $profile = Join-Path $work ('test-' + [guid]::NewGuid().ToString('N'))
        $arguments = @('--disable-gpu', '--in-process-gpu', ('--user-data-dir="' + $profile + '"'), '--enable-logging=file', ('--log-file="' + $profile + '\smoke.log"'))
        New-Item -ItemType Directory -Path $profile | Out-Null
        $runner = Start-Process -FilePath "$stage\SignFlow.exe" -ArgumentList $arguments -WorkingDirectory $profile -PassThru
        if (-not $runner.WaitForExit(22000)) {
            $runner.Kill()
            throw 'Desktop smoke test timed out.'
        }
        if (-not (Test-Path -LiteralPath "$profile\result.txt")) { throw "Renderer failed to start ($($runner.ExitCode))." }
        $result = Get-Content -Raw -LiteralPath "$profile\result.txt"
        Write-Output $result
        if ($runner.ExitCode -ne 0) { throw 'Desktop smoke test failed.' }
    } finally {
        Copy-Item -LiteralPath "$src\start.cjs" -Destination $appDir -Force
    }
}
if ($SkipInstaller) { return }
$nsis = $env:MAKENSIS
if (-not $nsis) { $nsis = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis\nsis-3.0.4.1\makensis.exe' }
if (-not (Test-Path -LiteralPath $nsis)) { $nsis = (Get-Command makensis.exe -CommandType Application).Source }
& $nsis /V2 "/DSTAGE=$stage" "/DOUT=$out" "$src\setup.nsi"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $out)) { throw 'NSIS packaging failed.' }
& node "$root\tests\desktop-archive.mjs" $out $stage
if ($LASTEXITCODE -ne 0) { throw 'NSIS validation failed.' }
$package = Join-Path $release (Split-Path -Leaf $out)
Copy-Item -LiteralPath $out -Destination $package -Force
$hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash.ToLowerInvariant()
$line = "$hash  $(Split-Path -Leaf $package)"
Set-Content -LiteralPath "$package.sha256" -Value $line -Encoding ascii
Write-Output $line
