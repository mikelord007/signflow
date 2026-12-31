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
    Test-BuildOutput
    Write-Host 'Local builder tests passed.'
} finally {
    Pop-Location
    Remove-Item -LiteralPath $work -Recurse -Force
}
