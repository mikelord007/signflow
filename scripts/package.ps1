[CmdletBinding()]
param([switch]$ChromeOnly, [switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$work = Join-Path $root '.work'
$verified = Join-Path $work 'verified-extension'
$dist = Join-Path $root 'dist\extension'
$release = Join-Path $root 'release'
$version = (Get-Content -Raw -LiteralPath "$root\package.json" | ConvertFrom-Json).version
if ($version -notmatch '^\d+(\.\d+){1,3}$') { throw 'Invalid Chrome release version.' }

if (-not $SkipBuild) {
    Push-Location -LiteralPath $root
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    } finally { Pop-Location }
}

# This package is flat by design. Review changes to its contents explicitly.
$expected = @('app.js','camera.html','camera.js','icon16.png','icon32.png','icon48.png','icon128.png',
    'index.html','inter.woff2','licenses.txt','manifest.json','platform.js','style.css','target.js','form.js','worker.js')
foreach ($folder in $work,$verified,$release) {
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    if ((Get-Item -Force -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Refusing to package through a linked directory $folder"
    }
}
foreach ($folder in $dist,$verified) {
    foreach ($item in Get-ChildItem -LiteralPath $folder -Force) {
        if ($item.PSIsContainer -or $item.Name -cnotin $expected -or
            ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Unexpected package entry $($item.Name). Check for private files or stale build output."
        }
    }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$filename = "SignFlow-$version-Chrome.zip"
$stage = Join-Path $work ([guid]::NewGuid().ToString('N') + '.zip')
try {
    $zip = [IO.Compression.ZipFile]::Open($stage, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in $expected) {
            $entry = $zip.CreateEntry($name)
            # Keep build time out of the ZIP so identical input yields an identical archive.
            $entry.LastWriteTime = [DateTimeOffset]'2000-01-01T00:00:00+00:00'
            $outputStream = $entry.Open()
            try {
                $bytes = [IO.File]::ReadAllBytes((Join-Path $dist $name))
                $outputStream.Write($bytes,0,$bytes.Length)
            } finally { $outputStream.Dispose() }
        }
    } finally { $zip.Dispose() }

    $zip = [IO.Compression.ZipFile]::OpenRead($stage)
    try {
        if ($zip.Entries.Count -ne $expected.Count) { throw 'Unexpected ZIP contents.' }
        foreach ($name in $expected) {
            $entry = $zip.GetEntry($name)
            if (-not $entry -or $entry.Length -eq 0) { throw "Missing or empty ZIP entry $name" }
            $file = Join-Path $verified $name
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$file,$true)
            if ((Get-FileHash -LiteralPath $file).Hash -ne (Get-FileHash -LiteralPath "$dist\$name").Hash) {
                throw "ZIP round-trip failed for $name"
            }
            $bytes = [IO.File]::ReadAllBytes($file)
            $content = [Text.Encoding]::UTF8.GetString($bytes)
            if ($content -match 's8k_(sk|ak)_|SIGN_SPEAK_API_KEY|SIGNFLOW_(JUDGE|ACCESS)_CODE|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[a-zA-Z0-9_.-]{16,}|X-Amz-Signature=') {
                throw "Possible secret in $name"
            }
            if ($content -match 'localhost|\b127\.\d+\.\d+\.\d+\b|\b0\.0\.0\.0\b|\[::1\]|(?:https?|wss?)://(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|[\w.-]+\.local\b)') {
                throw "Local endpoint in $name"
            }
            if ($content -match 'data:(audio|video)/|data:image/[\w.+-]+;base64,|\.(mp4|mov|webm|m4v|mp3|wav)\b') {
                throw "Unexpected embedded media or media reference in $name"
            }
        }
    } finally { $zip.Dispose() }
    $manifest = Get-Content -Raw -LiteralPath "$verified\manifest.json" | ConvertFrom-Json
    if ($manifest.manifest_version -ne 3 -or $manifest.version -ne $version) { throw 'Manifest version mismatch.' }
    Copy-Item -LiteralPath $stage -Destination "$release\$filename" -Force
    Write-Output "Verified $filename ($($expected.Count) entries) in $verified"
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage }
}

if (-not $ChromeOnly) { & "$PSScriptRoot\desktop.ps1" }

# Include the standalone practice page, installer and any screenshots already present.
$checksums = Join-Path $release 'SHA256SUMS.txt'
$lines = Get-ChildItem -LiteralPath $release -File -Recurse |
    Where-Object { $_.FullName -ne $checksums } | Sort-Object FullName | ForEach-Object {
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
