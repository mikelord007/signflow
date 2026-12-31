[CmdletBinding()]
param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$release = Join-Path $root 'release'
$version = (Get-Content -Raw -LiteralPath "$root\package.json" | ConvertFrom-Json).version
if ($version -notmatch '^\d+(\.\d+){1,3}$') { throw 'Invalid release version.' }

if (-not $SkipBuild) {
    Push-Location -LiteralPath $root
    try {
        # The outer npm command already selected PowerShell. Run the same
        # entry point as npm run build without resolving a second npm shim.
        Write-Host 'Building the SignFlow desktop and practice files with Node.js...'
        & node ./scripts/build.mjs
        if ($LASTEXITCODE -ne 0) { throw "node scripts/build.mjs failed with exit code $LASTEXITCODE." }
    } finally { Pop-Location }
}

& "$PSScriptRoot\desktop.ps1"

# Include only this release. Previous builds and private owner tools stay separate.
$checksums = Join-Path $release 'SHA256SUMS.txt'
$lines = Get-Item -LiteralPath "$release\SignFlow-$version-Setup.exe","$release\SignFlow-$version-Practice.html" | Sort-Object FullName | ForEach-Object {
        $relative = $_.FullName.Substring($release.Length+1).Replace('\','/')
        $path = $_.FullName
        for ($attempt = 0; ; $attempt++) {
            try {
                $digest = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
                break
            } catch [IO.IOException] {
                if ($attempt -ge 30) { throw }
                Start-Sleep -Seconds 1
            }
        }
        "$digest  $relative"
    }
[IO.File]::WriteAllLines($checksums,[string[]]$lines,[Text.UTF8Encoding]::new($false))
Write-Output "Wrote $checksums"
