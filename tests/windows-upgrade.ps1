# Disposable hosted runner only. Use synthetic settings and offline checks.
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
    if (Get-Process -Name SignFlow -ErrorAction SilentlyContinue) { throw 'Silent install unexpectedly opened SignFlow.' }
    if (@(Get-ChildItem -LiteralPath $programs -Filter 'SignFlow*.lnk').Count -ne 1) { throw 'Expected one shortcut.' }
    $saved = $shell.CreateShortcut($link)
    if ($saved.TargetPath -ne "$dest\SignFlow.exe" -or $saved.Arguments) { throw 'Expected the installed app in Start.' }
}

function Read-LegacyRoot([string]$Helper, [switch]$Missing) {
    $start = [Diagnostics.ProcessStartInfo]::new($Helper)
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.StandardOutputEncoding = [Text.UTF8Encoding]::new($false,$true)
    $child = [Diagnostics.Process]::Start($start)
    try {
        if (!$child.WaitForExit(10000)) { throw 'Metadata lookup timed out.' }
        $result = $child.StandardOutput.ReadToEnd()
        if ($Missing) {
            if ($child.ExitCode -eq 0 -or $result.Length) { throw 'Accepted an invalid legacy launcher.' }
            return
        }
        if ($child.ExitCode -ne 0 -or $result -notmatch '\A[^\r\n]+\n\z') { throw 'Cannot read legacy project metadata.' }
        return $result.TrimEnd([char]10)
    } finally {
        if (!$child.HasExited) { $child.Kill() }
        $child.Dispose()
    }
}

function Assert-Service([hashtable]$Config, [int]$Remaining) {
    $dir = Join-Path $dest 'resources\service'
    $start = [Diagnostics.ProcessStartInfo]::new("$dir\node.exe")
    $start.WorkingDirectory = $dir
    $start.ArgumentList.Add("$dir\service.mjs")
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = $true
    $start.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
    $start.RedirectStandardOutput = $true
    $start.Environment.Clear()
    $start.Environment['SystemRoot'] = $env:SystemRoot
    $start.Environment['PATH'] = [Environment]::SystemDirectory
    $child = [Diagnostics.Process]::Start($start)
    try {
        $child.StandardInput.WriteLine(($Config | ConvertTo-Json -Compress))
        $child.StandardInput.Flush()
        $line = $child.StandardOutput.ReadLineAsync()
        if (!$line.Wait(15000) -or !$line.Result) { throw 'Installed service failed to start.' }
        $packet = $line.Result | ConvertFrom-Json
        if ($packet.port -lt 1024 -or $packet.port -gt 65535 -or
            $packet.capability -notmatch '^[a-zA-Z0-9_-]{43}$' -or
            $packet.expires -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) { throw 'Invalid local service response.' }
        $uri = 'http://127.0.0.1:' + [int]$packet.port + '/api/local/status'
        $headers = @{ Origin='app://signflow'; Authorization="Bearer $($packet.capability)" }
        $status = Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -NoProxy -MaximumRedirection 0 -TimeoutSec 5
        if ($status.remaining -ne $Remaining -or $status.waiting) { throw 'Incorrect local usage information.' }
        $child.StandardInput.Close()
        if (!$child.WaitForExit(10000) -or $child.ExitCode -ne 0) { throw 'Service did not stop cleanly on disconnect.' }
    } finally {
        if (!$child.HasExited) { $child.Kill() }
        $child.Dispose()
    }
}

Install-TestBuild
Assert-NativePayload
$helper = Join-Path $dest 'resources\app\LegacyConfig.exe'
Read-LegacyRoot $helper -Missing
$fixture = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ('signflow-' + [guid]::NewGuid()))).FullName
$fresh = (New-Item -ItemType Directory -Path "$fixture\fresh").FullName
Assert-Service @{profile=$fresh;key='test-only-key';takes='10';confirmed=$true} 10
if (!(Test-Path -LiteralPath "$fresh\usage.sqlite")) { throw 'Missing fresh profile ledger.' }

./scripts/install-local.ps1 -Install
$launcher = "$dest\SignFlowLauncher.exe"
$hash = (Get-FileHash -LiteralPath $launcher).Hash
$root = (Resolve-Path "$PSScriptRoot\..").Path
if ((Read-LegacyRoot $helper) -ne $root) { throw 'Incorrect installed launcher metadata.' }
# Simulate the pre-upgrade shortcut without ever running its target.
$legacyLink = $shell.CreateShortcut($link)
$legacyLink.TargetPath = $launcher
$legacyLink.Save()
if ($shell.CreateShortcut($link).TargetPath -ne $launcher) { throw 'Could not simulate the old shortcut.' }

# An older checkout may retain only its settings and ledger. Compile another
# launcher against a synthetic, non-ASCII directory with no broker or Node.
$project = (New-Item -ItemType Directory -Path "$fixture\Legacy café").FullName
$app = New-Item -ItemType Directory -Path "$fixture\resources\app" -Force
Copy-Item -LiteralPath $helper -Destination $app.FullName
$probe = "$app\LegacyConfig.exe"
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
function New-TestLauncher([string]$Broker) {
    $paths = 'internal static class LocalPaths { internal const string Node=@"missing.exe"; internal const string Broker=@"' + $Broker + '"; }'
    [IO.File]::WriteAllText("$fixture\LocalPaths.cs",$paths,[Text.UTF8Encoding]::new($true))
    & $compiler /nologo /target:winexe /platform:anycpu /r:System.Windows.Forms.dll "/out:$fixture\SignFlowLauncher.exe" "$root\apps\desktop\LiveLauncher.cs" "$fixture\LocalPaths.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Legacy fixture did not compile.' }
}
New-TestLauncher 'C:relative\apps\desktop\local-live.mjs'
Read-LegacyRoot $probe -Missing
New-TestLauncher "$project\apps\desktop\local-live.mjs"
[IO.File]::WriteAllLines("$project\.env",@(
    'SIGN_SPEAK_API_KEY=test-only-key','SIGNFLOW_PROVIDER_CAP_CONFIRMED=yes',
    'SIGNFLOW_TAKES=8','SIGNFLOW_LEDGER=previous.sqlite'
))
$ledger = "$project\previous.sqlite"
$seed = @'
const db=new (require('node:sqlite').DatabaseSync)(process.argv[1])
db.exec("CREATE TABLE uses(pool TEXT, issued INTEGER); CREATE TABLE leases(id TEXT PRIMARY KEY, pool TEXT UNIQUE, expires INTEGER); INSERT INTO uses VALUES('general',1)")
db.close()
'@
& "$dest\resources\service\node.exe" -e $seed $ledger
if ($LASTEXITCODE -ne 0) { throw 'Could not create a synthetic usage ledger.' }
$envHash = (Get-FileHash -LiteralPath "$project\.env").Hash
$ledgerHash = (Get-FileHash -LiteralPath $ledger).Hash
New-Item -ItemType Directory -Path $profile | Out-Null
$preferences = @{'quick-sign.txt'='no';'shortcut.txt'='Ctrl+Alt+K';'quick-preview.txt'='no';'quick-dismiss.txt'='15';'quick-sounds.txt'='no'}
foreach ($name in $preferences.Keys) { Set-Content -LiteralPath "$profile\$name" -Value $preferences[$name] -NoNewline }
# An upgrade must replace a previous build's endpoint, even for a new
# offline test build with an empty endpoint. Never start the app here.
$originFile = "$dest\resources\app\signing-origin.txt"
Set-Content -LiteralPath $originFile -Value 'https://previous.invalid' -NoNewline
Install-TestBuild
Assert-NativePayload -LocalMode
if ((Read-LegacyRoot $helper) -ne $root -or (Get-FileHash -LiteralPath $launcher).Hash -ne $hash) {
    throw 'Upgrade altered the original launcher or its project metadata.'
}
foreach ($name in $preferences.Keys) {
    if ((Get-Content -Raw -LiteralPath "$profile\$name") -ne $preferences[$name]) { throw 'Upgrade altered existing preferences.' }
}
$legacy = Read-LegacyRoot $probe
if ($legacy -cne $project) { throw 'Incorrect project root for the synthetic legacy launcher.' }
Assert-Service @{legacyRoot=$legacy} 7
if ((Get-FileHash -LiteralPath "$project\.env").Hash -ne $envHash -or (Get-FileHash -LiteralPath $ledger).Hash -ne $ledgerHash) {
    throw 'Upgrade or service startup modified legacy settings or usage.'
}
Write-Output 'Fresh and upgraded service startup, single Start link, original launcher metadata, legacy ledger and preferences passed.'

# Exercise the actual Finish page after the silent install checks. Disable all
# signing services before opening the app. Use a separate PowerShell process for the native button checks.
Set-Content -LiteralPath "$profile\signing.dat" -Value 'off' -NoNewline
& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "$PSScriptRoot\windows-finish.ps1" -Setup $setup
if ($LASTEXITCODE) { throw 'Installer Finish page checks failed.' }
