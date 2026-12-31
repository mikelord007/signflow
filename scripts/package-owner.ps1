param([switch]$NovaOnly)
# Separate owner utility. Never package any local .env, private data, or dependencies.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/..").Path
$version = (Get-Content "$root/package.json" -Raw | ConvertFrom-Json).version
$dest = Join-Path $root "release/SignFlow-$version-Owner-Setup.zip"
New-Item -Type Directory -Path "$root/release" -Force | Out-Null
$files = @('apps/signing/Start Setup.cmd','apps/signing/Update Models.cmd','apps/signing/Connect Flow Dive.cmd','apps/signing/Connect Context.cmd','apps/api/mint.mjs','apps/signing/wrangler.jsonc',
  'apps/signing/package.json','apps/signing/package-lock.json','apps/signing/worker.mjs','apps/signing/interpret.mjs',
  'apps/signing/owner.mjs','apps/api/context.mjs','apps/desktop/context-protocol.mjs','docs/context.md','docs/shared-signing.md')
$files += @('apps/signing/Update Nova.cmd','apps/signing/Check Nova.cmd','apps/signing/Set OpenAI Limit.cmd','apps/signing/nova.mjs','apps/signing/nova-check.b64')
if ($NovaOnly) {
    $dest = Join-Path $root "release/SignFlow-Nova-Owner.zip"
    $files = $files | Where-Object { -not $_.EndsWith('.cmd') -or $_.EndsWith('Nova.cmd') -or $_.EndsWith('Set OpenAI Limit.cmd') }
}
$stream = [IO.File]::Create($dest)
try {
    $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create)
    foreach ($name in $files) {
        $inputPath = Join-Path $root $name
        $body = [IO.File]::ReadAllText($inputPath)
        if ($body -match 's8k_(sk|ak)_|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer [a-zA-Z0-9_-]{16,}|sk-proj-[A-Za-z0-9_-]{20,}|(SIGN_SPEAK_API_KEY|OPENAI_FLOW_DIVE_KEY|OPENAI_API_KEY)\s*[:=]\s*[''"]') {
            throw "Unexpected secret marker in $name"
        }
        $path = if ($name.EndsWith('.cmd')) { [IO.Path]::GetFileName($name) } else { $name }
        $entry = $zip.CreateEntry($path)
        $output = $entry.Open()
        try {
            if ($name.EndsWith('.cmd')) { $body = $body -replace '\r?\n',"`r`n" }
            $data = [Text.Encoding]::UTF8.GetBytes($body)
            $output.Write($data,0,$data.Length)
        } finally { $output.Dispose() }
    }
} finally {
    if ($zip) { $zip.Dispose() }
    $stream.Dispose()
}
Get-FileHash -Algorithm SHA256 $dest | Format-List
