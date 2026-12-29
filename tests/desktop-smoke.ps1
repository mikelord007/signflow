# Exercise only a disposable staged copy, never a user's installation.
param([Parameter(Mandatory)][string]$Stage)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot\..").Path
$work = Split-Path -Parent $Stage
if ($work -notin "$root\.work\desktop-test","$root\.work\desktop","$root\.work\arm-test") {
    throw 'Expected a disposable SignFlow stage.'
}
$appDir = Join-Path $Stage 'resources\app'
$src = Join-Path $root 'apps\desktop'
if ((Get-FileHash "$appDir\start.cjs").Hash -ne (Get-FileHash "$src\start.cjs").Hash) {
    throw 'Unexpected desktop entry point.'
}
# Use an isolated Windows runner. The smoke fixture can briefly display a bar.
$fixtures = @('desktop-smoke')
if ($env:GITHUB_ACTIONS -eq 'true' -and $env:RUNNER_ENVIRONMENT -eq 'github-hosted') {
    $fixtures += 'desktop-live-smoke'
}
foreach ($fixture in $fixtures) {
    Copy-Item -LiteralPath "$root\tests\$fixture.cjs" -Destination "$appDir\start.cjs" -Force
    try {
        $profile = Join-Path $work ('test-' + [guid]::NewGuid().ToString('N'))
        $arguments = @('--disable-gpu', '--in-process-gpu', ('--user-data-dir="' + $profile + '"'), '--enable-logging=file', ('--log-file="' + $profile + '\smoke.log"'))
        if ($fixture -eq 'desktop-live-smoke') {
            $arguments += @('--use-fake-device-for-media-stream', '--disable-background-networking',
                '--disable-features=WebRtcHideLocalIpsWithMdns', '--host-resolver-rules="MAP * ~NOTFOUND"')
        }
        New-Item -ItemType Directory -Path $profile | Out-Null
        $runner = Start-Process -FilePath "$stage\SignFlow.exe" -ArgumentList $arguments -WorkingDirectory $profile -PassThru
        if (-not $runner.WaitForExit(45000)) {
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
