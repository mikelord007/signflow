[CmdletBinding()]
param([switch]$Live)
$ErrorActionPreference = 'Stop'
if (-not $Live) {
    Write-Output 'To opt in, run & ./scripts/local-live.ps1 -Live'
    Write-Output 'Only starting a take in SignFlow sends camera video to Sign-Speak and can use provider credits.'
    return
}
$launcher = Join-Path $PSScriptRoot '..\apps\desktop\local-live.mjs'
$node = Get-Command node.exe -CommandType Application | Select-Object -First 1 -ExpandProperty Source
# The Node broker alone reads .env. No secret passes through this PowerShell process.
& $node --disable-warning=ExperimentalWarning $launcher --live
if ($LASTEXITCODE -ne 0) { throw 'Local live access could not start or ended unexpectedly.' }
