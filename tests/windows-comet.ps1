# Optional private Windows job after npm ci, npm run build and
# ./scripts/desktop.ps1 -SkipInstaller. Set RUNNER_ENVIRONMENT to runner.environment.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:RUNNER_ARCH -ne 'X64') { throw 'Requires a disposable GitHub-hosted Windows x64 runner.' }
$root = (Resolve-Path "$PSScriptRoot\..").Path
$work = Join-Path $root '.work\desktop-test'
$helper = (Resolve-Path "$work\stage\resources\app\SignFlowTarget.exe").Path
$probe = Join-Path $work 'CometProbe.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:x64 "/link:$work\uia.dll" "/out:$probe" "$PSScriptRoot\windows-comet.cs"
if ($LASTEXITCODE) { throw 'Comet test fixture compilation failed.' }

# The stable link changes. Refuse a new installer until its WinGet manifest
# and browser version have been checked and both pins updated.
$browser = "$env:ProgramFiles\Perplexity\Comet\Application\comet.exe"
if ((Test-Path -LiteralPath $browser) -or (Get-Process comet -ErrorAction SilentlyContinue)) {
    throw 'Expected a clean runner without Comet.'
}
$installer = Join-Path $env:RUNNER_TEMP 'comet.exe'
& curl.exe --silent --fail --location --retry 2 --max-time 130 -A 'Windows-Package-Manager/1.12.0' -o $installer 'https://www.perplexity.ai/rest/browser/download?platform=win_x64&channel=stable'
if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne '6AA122CEE7661B5E2056256CD63FEAB278D1644C4ECFF1CD913E1F87F2E7AF3C') {
    throw 'Download did not match the pinned Comet WinGet manifest.'
}
$proc = Start-Process -FilePath $installer -ArgumentList '--install','--silent' -PassThru -Wait
if ($proc.ExitCode -ne 0 -or (Get-Item -LiteralPath $browser).VersionInfo.ProductVersion -ne '159.0.8154.574') {
    throw 'Comet installation or version check failed.'
}
Write-Output 'Testing Comet 159.0.8154.574 on a disposable Windows runner.'
& node "$PSScriptRoot\windows-comet.mjs" $browser $probe $helper
if ($LASTEXITCODE) { throw 'Comet address bar regression failed.' }
