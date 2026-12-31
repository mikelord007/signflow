# Run in a fresh PowerShell 7 process. No Windows tools, installation or downloads.
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$work = Join-Path $project ('.work/local build ' + [guid]::NewGuid())
$results = Join-Path $work 'SignFlow Builds'
$source = Join-Path $work 'source'
$null = New-Item -ItemType Directory -Path $results,$source -Force
. "$project/scripts/build-windows-local.ps1" -OutputRoot $results

function Assert-BuildCheck($Success,[string]$Reason) {
    if (!$Success) { throw $Reason }
}
function Expect-BuildFailure([scriptblock]$Action,[string]$Message) {
    try { & $Action }
    catch {
        if ($_.Exception.Message -notlike "*$Message*") { throw }
        return
    }
    throw "Expected a failure containing $Message"
}

# Keep the tool prompts and the read-only check separate from actual WinGet.
function Test-BuildPrerequisites {
    function Find-SignFlowBuildTools {
        if (!$script:installed) { 'Microsoft.DotNet.Framework.DeveloperPack_4' }
    }
    function winget.exe {
        Assert-BuildCheck (($args -join ' ') -eq 'install --id Microsoft.DotNet.Framework.DeveloperPack_4 --exact --source winget --version 4.8') 'Wrong targeting pack'
        $script:installed = $true
        $global:LASTEXITCODE = 0
    }
    function Read-Host { $script:consent }
    $script:consent = 'n'
    Expect-BuildFailure { Initialize-SignFlowBuildTools } 'Install the missing tools'
    Assert-BuildCheck (!$script:installed) 'Setup ran after a decline'
    $script:consent = 'y'
    Initialize-SignFlowBuildTools
    Assert-BuildCheck $script:installed 'Setup did not run'
}

# Reproduce a machine with Git, PowerShell and Node, but no WinGet.
function Test-SetupWithoutWinGet {
    function Get-Command { Assert-BuildCheck ($args[0] -eq 'winget.exe') 'Unexpected tool lookup' }
    function Find-SignFlowBuildTools {
        if (!$script:direct.Count) {
            'NSIS.NSIS'
            'Microsoft.DotNet.Framework.DeveloperPack_4'
            'Microsoft.WindowsSDK.10.0.22621'
        }
    }
    function Read-Host {
        Assert-BuildCheck ($args[0] -like '*directly*') 'Did not request consent for direct downloads'
        return $script:consent
    }
    function Install-SignFlowBuildTool($Tool) {
        Assert-BuildCheck ($Tool.url -like 'https://*' -and $Tool.sha256 -match '^[0-9a-f]{64}$') 'Missing HTTPS pin'
        $script:direct += $Tool.file
    }
    $script:direct = @()
    $script:consent = 'n'
    Expect-BuildFailure { Initialize-SignFlowBuildTools } 'Install the missing tools'
    Assert-BuildCheck (!$script:direct.Count) 'Downloaded after declining'
    $script:consent = 'y'
    Initialize-SignFlowBuildTools
    Assert-BuildCheck (($script:direct -join ',') -eq 'nsis-3.12-setup.exe,ndp48-devpack-enu.exe,winsdksetup.exe') 'Wrong installers'
}

function Test-InstallerChecks {
    function curl.exe {
        $global:LASTEXITCODE = $script:curlExit
        $script:download = $args[-2]
        Assert-BuildCheck ($args[-3] -eq '--output' -and $args[-1] -eq $fixture.url) 'Wrong download arguments'
        Set-Content -LiteralPath $script:download -Value 'abc' -Encoding ascii -NoNewline
    }
    function Start-Process {
        param($FilePath,$ArgumentList,$WorkingDirectory,$Verb,[switch]$PassThru,[switch]$Wait)
        Assert-BuildCheck ($Wait -and $PassThru -and $Verb -eq 'RunAs' -and $FilePath -eq $script:download) 'Setup must wait for the verified installer'
        $script:launches++
        return @{ExitCode=$script:installExit}
    }
    $fixture = @{url='https://fixture.invalid/setup.exe';file='setup.exe';label='fixture';arguments='/S';sha256=('0' * 64)}
    $script:launches = 0
    $script:curlExit = 22
    Expect-BuildFailure { Install-SignFlowBuildTool $fixture } 'Could not download'
    $script:curlExit = 0
    Expect-BuildFailure { Install-SignFlowBuildTool $fixture } 'Checksum mismatch'
    Assert-BuildCheck ($script:launches -eq 0 -and !(Test-Path -LiteralPath $script:download)) 'Unverified installer ran or remained on disk'
    $fixture.sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    $script:installExit = 3010
    Expect-BuildFailure { Install-SignFlowBuildTool $fixture } 'Restart Windows'
    $script:installExit = 1603
    Expect-BuildFailure { Install-SignFlowBuildTool $fixture } 'setup returned 1603'
    $script:installExit = 0
    Install-SignFlowBuildTool $fixture
    Assert-BuildCheck ($script:launches -eq 3 -and !(Test-Path -LiteralPath $script:download)) 'Unexpected installer count or leftover files'
}

function Test-BuildOutput {
    function Initialize-SignFlowBuildTools {}
    function git.exe {
        $global:LASTEXITCODE = 0
        return '1234567890abcdef1234567890abcdef12345678'
    }
    function npm.cmd {
        $global:LASTEXITCODE = 0
        if ($args[0] -eq 'ci') {
            if ($script:mode -eq 'dependencies') { $global:LASTEXITCODE = 1 }
            return
        }
        Assert-BuildCheck (($args -join ' ') -eq 'run package:win') 'Unexpected npm command'
        if ($script:mode -eq 'packaging') { $global:LASTEXITCODE = 1; return }
        $null = New-Item -ItemType Directory -Path release -Force
        $file = 'SignFlow-0.7.0-Setup.exe'
        Set-Content -LiteralPath "release/$file" -Value $script:mode
        $digest = (Get-FileHash -LiteralPath "release/$file").Hash.ToLowerInvariant()
        if ($script:mode -eq 'badChecksum') { $digest = '0' * 64 }
        Set-Content -LiteralPath "release/$file.sha256" -Value "$digest  $file"
    }
    function Start-Process { $script:opened = $true }
    Set-Content -LiteralPath package.json -Value '{"version":"0.7.0"}'
    $script:mode = 'dependencies'
    Expect-BuildFailure { Invoke-SignFlowBuild } 'Dependency installation failed'
    $script:mode = 'packaging'
    Expect-BuildFailure { Invoke-SignFlowBuild } 'Windows packaging failed'
    $script:mode = 'badChecksum'
    Expect-BuildFailure { Invoke-SignFlowBuild } 'checksum does not match'
    Assert-BuildCheck (!$script:opened -and !(Get-ChildItem -LiteralPath $results)) 'Failed build published a result'
    foreach ($script:mode in 'first','second') {
        $script:opened = $false
        Invoke-SignFlowBuild
        Assert-BuildCheck $script:opened 'No output directory opened'
    }
    $published = @(Get-ChildItem -LiteralPath $results -Directory)
    Assert-BuildCheck ($published.Count -eq 2) 'Earlier build overwritten'
    foreach ($folder in $published) {
        $commit = Get-Content -LiteralPath (Join-Path $folder.FullName commit.txt)
        Assert-BuildCheck ($commit -eq '1234567890abcdef1234567890abcdef12345678') 'Commit missing'
    }
}

Push-Location -LiteralPath $source
try {
    Test-BuildPrerequisites
    Test-SetupWithoutWinGet
    Test-InstallerChecks
    Test-BuildOutput
    Write-Host 'Local builder tests passed.'
} finally {
    Pop-Location
    Remove-Item -LiteralPath $work -Recurse -Force
}
