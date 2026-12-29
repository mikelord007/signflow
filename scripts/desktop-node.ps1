# Pinned Windows ZIPs and node.exe hashes from https://nodejs.org/dist/v22.24.0/SHASUMS256.txt.
# LICENSE comes from the same archive. Do not distribute npm or any archive scripts.
param(
    [Parameter(Mandatory)][ValidateSet('x64','ia32','arm64')][string]$Architecture,
    [Parameter(Mandatory)][string]$Destination
)
$ErrorActionPreference = 'Stop'
$pins = Get-Content -Raw -LiteralPath "$PSScriptRoot/desktop-node.json" | ConvertFrom-Json -AsHashtable
$platform = if ($Architecture -eq 'ia32') { 'x86' } else { $Architecture }
$version = $pins.version
$folder = "node-v$version-win-$platform"
$cache = Join-Path $PSScriptRoot "../.work/$folder.zip"
if (!(Test-Path -LiteralPath $cache)) {
    $temp = "$cache.$([guid]::NewGuid().ToString('N')).tmp"
    try {
        & curl.exe --fail --silent --show-error --location --retry 2 --max-time 120 -o $temp "https://nodejs.org/dist/v$version/$folder.zip"
        if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $pins[$Architecture].zip) {
            throw "Node.js download failed verification for $Architecture."
        }
        Move-Item -LiteralPath $temp -Destination $cache
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
    }
}
if ((Get-FileHash -LiteralPath $cache -Algorithm SHA256).Hash -ne $pins[$Architecture].zip) {
    throw "Unverified Node.js cache entry: $cache"
}
New-Item -ItemType Directory -Path $Destination | Out-Null
$zip = [IO.Compression.ZipFile]::OpenRead($cache)
try {
    foreach ($file in 'node.exe','LICENSE') {
        $dest = Join-Path $Destination $file
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry("$folder/$file"),$dest)
        $expected = if ($file -eq 'LICENSE') { $pins.license } else { $pins[$Architecture].exe }
        if ((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ne $expected) {
            throw "Unexpected Node.js $file for $Architecture."
        }
    }
} finally { $zip.Dispose() }
