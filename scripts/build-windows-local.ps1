# Entry point for the disposable checkout created by Build SignFlow.cmd.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$OutputRoot)
$ErrorActionPreference = 'Stop'

function Find-SignFlowBuildTools {
    $x86 = ${env:ProgramFiles(x86)}
    $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue
    $npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue
    if (!$node -or !$npm -or [version](& node.exe -p 'process.versions.node') -lt [version]'22.14.0') {
        'OpenJS.NodeJS.24'
    }
    $nsis = $env:MAKENSIS
    if (!$nsis) {
        $nsis = (Get-Command makensis.exe -CommandType Application -ErrorAction SilentlyContinue).Source
        if (!$nsis) { $nsis = Join-Path $x86 'NSIS\makensis.exe' }
    }
    if ((Test-Path -LiteralPath $nsis -PathType Leaf) -and
        ((& $nsis /VERSION) -match '(\d+\.\d+)') -and [version]$Matches[1] -ge [version]'3.11') {
        $env:MAKENSIS = $nsis
    } else {
        'NSIS.NSIS'
    }
    $facades = Join-Path $x86 'Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8\Facades'
    $importer = Get-Command tlbimp.exe -CommandType Application -ErrorAction SilentlyContinue
    if (!$importer) {
        $importer = Get-ChildItem -LiteralPath "$x86\Microsoft SDKs\Windows" -Filter tlbimp.exe -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1
    }
    if (!$importer -or !(Test-Path -LiteralPath "$facades\System.Runtime.dll")) {
        'Microsoft.DotNet.Framework.DeveloperPack_4'
    }
    $contracts = Get-ChildItem -LiteralPath "$x86\Windows Kits\10\References" -Directory -ErrorAction SilentlyContinue |
        Where-Object { (Test-Path -LiteralPath "$($_.FullName)\Windows.Foundation.UniversalApiContract") -and
                       (Test-Path -LiteralPath "$($_.FullName)\Windows.Foundation.FoundationContract") }
    if (!$contracts) { 'Microsoft.WindowsSDK.10.0.22621' }
}

function Install-SignFlowBuildTool($Tool) {
    # Pin the same installers as microsoft/winget-pkgs. Never run a mirror's
    # error page or a changed binary, even after a successful HTTP response.
    $dir = Join-Path ([IO.Path]::GetTempPath()) ('SignFlow-' + [guid]::NewGuid())
    $null = New-Item -ItemType Directory -Path $dir
    try {
        $file = Join-Path $dir $Tool.file
        Write-Host "Downloading $($Tool.label) from $(([uri]$Tool.url).Host)..."
        # SourceForge serves an HTML landing page to Invoke-WebRequest.
        # Use Windows curl just as desktop-node.ps1 does for runtime downloads.
        & curl.exe --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' `
            --retry 2 --max-time 900 --output $file $Tool.url
        if ($LASTEXITCODE -ne 0) { throw "Could not download $($Tool.label). Check your connection and try again." }
        if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $Tool.sha256) {
            throw "Checksum mismatch for $($Tool.label). Setup stopped before running it."
        }
        $program = $file
        $arguments = $Tool.arguments
        if ($file.EndsWith('.msi')) {
            $program = Join-Path $env:WINDIR 'System32\msiexec.exe'
            $arguments = '/i "' + $file + '" ' + $arguments
        }
        Write-Host "Installing $($Tool.label). This can take several minutes."
        $process = Start-Process -FilePath $program -ArgumentList $arguments -WorkingDirectory $dir -Verb RunAs -Wait -PassThru
        if ($process.ExitCode -in 3010,1641) {
            throw "$($Tool.label) requires a restart. Restart Windows, then run Build SignFlow.cmd again."
        }
        if ($process.ExitCode -ne 0) {
            throw "$($Tool.label) setup returned $($process.ExitCode). Check administrator approval and available disk space."
        }
    } finally {
        Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Initialize-SignFlowBuildTools {
    $missing = @(Find-SignFlowBuildTools)
    if (!$missing.Count) { return }
    $tools = Get-Content -LiteralPath "$PSScriptRoot/windows-build-tools.json" -Raw | ConvertFrom-Json -AsHashtable
    $useWinGet = $null -ne (Get-Command winget.exe -ErrorAction SilentlyContinue)
    Write-Host 'These build tools are missing or outdated:'
    foreach ($name in $missing) {
        if (!$tools.ContainsKey($name)) { throw "Unknown build tool: $name" }
        if ($useWinGet) { Write-Host "  $name" }
        else { Write-Host "  $($tools[$name].label)" }
    }
    Write-Host 'Setup can download several GB and may prompt for administrator approval.'
    if ($useWinGet) {
        $prompt = 'Install these tools using WinGet? [y/N]'
    } else {
        Write-Host 'WinGet is unavailable. SignFlow can download the installers directly and verify their SHA-256 checksums.'
        $prompt = 'Download and install these tools directly? [y/N]'
    }
    if ((Read-Host $prompt) -notin 'y','yes') {
        throw 'Install the missing tools and run the builder again.'
    }
    foreach ($name in $missing) {
        if (!$useWinGet) {
            Install-SignFlowBuildTool $tools[$name]
            continue
        }
        $options = @('install','--id',$name,'--exact','--source','winget')
        if ($name -eq 'Microsoft.DotNet.Framework.DeveloperPack_4') { $options += '--version','4.8' }
        & winget.exe @options
        if ($LASTEXITCODE -ne 0) { throw "Could not install $name. Check WinGet output, then run the builder again." }
    }
    $env:Path = "$env:ProgramFiles\nodejs;$env:Path"
    $remaining = @(Find-SignFlowBuildTools)
    if ($remaining.Count) {
        throw "Still missing: $($remaining -join ', '). Check the SDK and .NET Framework 4.8 tools, then restart the builder."
    }
}

function Publish-SignFlowInstaller([string]$Commit) {
    $version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
    if ($version -notmatch '^\d+\.\d+\.\d+$' -or $Commit -notmatch '^[0-9a-f]{40}$') { throw 'Unexpected version or commit.' }
    $file = "SignFlow-$version-Setup.exe"
    $hash = (Get-FileHash -LiteralPath "release\$file" -Algorithm SHA256).Hash.ToLowerInvariant()
    $record = (Get-Content -LiteralPath "release\$file.sha256" -Raw).Trim()
    if ($record -cne "$hash  $file") { throw 'The installer checksum does not match. No build was published.' }

    # A fresh directory prevents an earlier 0.7.0 build being mistaken for this one.
    $name = "$(Get-Date -Format yyyyMMdd-HHmmss-fff)-$($Commit.Substring(0,10))"
    $dest = Join-Path $OutputRoot $name
    Set-Content -LiteralPath 'release\commit.txt' -Value $Commit -Encoding ascii
    [IO.Directory]::Move((Resolve-Path -LiteralPath release).Path, $dest)
    return $dest
}

function Invoke-SignFlowBuild {
    $commit = & git.exe rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Could not identify the downloaded Git commit.' }
    Write-Host "Building SignFlow from $commit"
    Initialize-SignFlowBuildTools
    # Use the checked-in public configuration, independent of shell overrides.
    foreach ($name in 'SIGNFLOW_ORIGIN','SIGNFLOW_SIGNING_ORIGIN','SIGNFLOW_WINDOWS_DOWNLOAD') {
        [Environment]::SetEnvironmentVariable($name,$null,'Process')
    }
    # esbuild uses its locked platform package. desktop.ps1 fetches and
    # verifies Electron for all three architectures, so no postinstall is needed.
    & npm.cmd ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    # The launcher cleans up the checkout even on failure. Keep diagnostics
    # for a failed package outside it, distinct from the installer folders.
    $log = Join-Path $PWD 'package.log'
    & npm.cmd run package:win 2>&1 | Tee-Object -LiteralPath $log | Out-Host
    if ($LASTEXITCODE -ne 0) {
        $code = $LASTEXITCODE
        $saved = Join-Path $OutputRoot "package-$($commit.Substring(0,10))-$([guid]::NewGuid()).log"
        if (Test-Path -LiteralPath $log) { Move-Item -LiteralPath $log -Destination $saved }
        else { Set-Content -LiteralPath $saved -Value "npm run package:win exited with code $code without output." }
        throw "Windows packaging failed with exit code $code. Log saved in $saved"
    }
    $dest = Publish-SignFlowInstaller $commit
    Write-Host "Verified Windows installer and checksums saved in $dest" -ForegroundColor Green
    try { Start-Process -FilePath "$env:WINDIR\explorer.exe" -ArgumentList ('"'+$dest+'"') }
    catch { Write-Warning 'Open the folder shown above to find your installer.' }
}

if ($MyInvocation.InvocationName -ne '.') {
    if (!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
        throw 'The installer build requires x64 Windows.'
    }
    Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
    try { Invoke-SignFlowBuild } finally { Pop-Location }
}
