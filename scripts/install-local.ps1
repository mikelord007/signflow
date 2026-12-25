# Local owner setup. The NSIS package and the existing SignFlow installation are left untouched.
[CmdletBinding(DefaultParameterSetName='Help')]
param(
    [Parameter(ParameterSetName='Install',Mandatory)][switch]$Install,
    [Parameter(ParameterSetName='Check',Mandatory)][switch]$CheckOnly,
    [Parameter(ParameterSetName='Remove',Mandatory)][switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
if (-not ($Install -or $CheckOnly -or $Uninstall)) {
    Write-Output 'Use -CheckOnly, -Install or -Uninstall for the per-user SignFlow Live preview.'
    return
}
if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or -not [Environment]::Is64BitOperatingSystem) {
    throw 'The local preview requires 64-bit Windows.'
}
$root = (Resolve-Path -LiteralPath "$PSScriptRoot\..").Path
$version = '0.3.0'
$local = [Environment]::GetFolderPath('LocalApplicationData')
$profileRoot = [Environment]::GetFolderPath('UserProfile')
if (-not $profileRoot -or $local -ne "$profileRoot\AppData\Local") {
    throw 'The local preview requires the standard per-user Local AppData location.'
}
$programs = Join-Path $local 'Programs'
$base = Join-Path $programs 'SignFlow Live'
$dest = Join-Path $base $version
$gui = Join-Path $dest 'SignFlowLive.exe'
$menu = [Environment]::GetFolderPath('Programs')
$link = Join-Path $menu 'SignFlow Live.lnk'
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
$receipt = Join-Path $dest 'signflow-live-receipt.json'

function Assert-SignFlowPath([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $item.FullName -ne [IO.Path]::GetFullPath($Path)) { throw "Untrusted path $Path" }
}
function Assert-SignFlowOwner([string]$Path) {
    Assert-SignFlowPath $Path
    if ((Get-Acl -LiteralPath $Path).GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $owner.Value) {
        throw "The local preview directory must belong to this account. Check $Path"
    }
}
function Get-SignFlowPayload([string]$Folder) {
    Assert-SignFlowPath $Folder
    $queue = [Collections.Generic.Queue[string]]::new()
    $queue.Enqueue($Folder)
    while ($queue.Count) {
        foreach ($item in Get-ChildItem -LiteralPath $queue.Dequeue() -Force) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked entries are not allowed.' }
            $name = $item.FullName.Substring($Folder.Length+1)
            if ($item.PSIsContainer) {
                if ($name -notin 'resources','resources\app','locales') { throw "Unexpected folder $name" }
                $queue.Enqueue($item.FullName)
            } else {
                if ($name -eq 'signflow-live-receipt.json') { continue }
                if ($item.Name -match '^\.|\.env|\.sqlite|\.pem|\.key|\.mp4|\.webm') { throw 'Unexpected private file in preview.' }
                [pscustomobject]@{name=$name; hash=(Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash}
            }
        }
    }
}
function Assert-SignFlowPayload([object[]]$Expected,[object[]]$Actual) {
    if ($Expected.Count -lt 10 -or $Expected.Count -ne $Actual.Count -or
        (Compare-Object -ReferenceObject $Expected -DifferenceObject $Actual -Property name,hash)) {
        throw 'The preview file list or contents changed. No unverified files will be installed or removed.'
    }
}
function Set-SignFlowPrivateAcl([string]$Path) {
    $acl = Get-Acl -LiteralPath $Path
    $acl.SetAccessRuleProtection($true,$false)
    foreach ($identity in $owner.Value,'S-1-5-18','S-1-5-32-544') {
        $sid = [Security.Principal.SecurityIdentifier]::new($identity)
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $sid,'FullControl','ContainerInherit, ObjectInherit','None','Allow'))
    }
    Set-Acl -LiteralPath $Path -AclObject $acl
    Assert-SignFlowOwner $Path
}
foreach ($folder in $local,$menu) { Assert-SignFlowPath $folder }
if (Test-Path -LiteralPath $programs) { Assert-SignFlowPath $programs }
if (Test-Path -LiteralPath $base) { Assert-SignFlowOwner $base }

if ($Uninstall) {
    Assert-SignFlowOwner $dest
    Assert-SignFlowPath $receipt
    $record = Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json
    if ($record.product -ne 'SignFlow Live' -or $record.version -ne $version -or $record.owner -ne $owner.Value -or
        $record.location -ne $dest -or $record.shortcut -ne $link) { throw 'Installation receipt mismatch.' }
    $payload = @(Get-SignFlowPayload $dest)
    Assert-SignFlowPayload $record.files $payload
    foreach ($proc in Get-Process -Name SignFlowLive,SignFlow,SignFlowCaps,SignFlowTarget -ErrorAction SilentlyContinue) {
        if ($proc.Path -and $proc.Path.StartsWith(($dest+'\'),[StringComparison]::OrdinalIgnoreCase)) {
            throw 'Quit SignFlow Live from its tray menu before removing the local preview.'
        }
    }
    if (Test-Path -LiteralPath $link) {
        Assert-SignFlowPath $link
        $existing = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        if ($existing.TargetPath -ne $gui -or $existing.Arguments) { throw 'The Start menu shortcut has changed.' }
        Remove-Item -LiteralPath $link
    }
    if ((Resolve-Path -LiteralPath $dest).Path -ne "$local\Programs\SignFlow Live\0.3.0") { throw 'Unexpected installation directory.' }
    # Remove only verified files. Refuse any directory containing additional data.
    foreach ($entry in $payload) { Remove-Item -LiteralPath (Join-Path $dest $entry.name) -Force }
    Remove-Item -LiteralPath $receipt
    foreach ($dir in "$dest\resources\app","$dest\resources","$dest\locales",$dest) {
        if (Test-Path -LiteralPath $dir) { [IO.Directory]::Delete($dir,$false) }
    }
    if (-not (Get-ChildItem -LiteralPath $base -Force)) { [IO.Directory]::Delete($base,$false) }
    Write-Output 'SignFlow Live removed. The normal app, project, preferences and usage ledger were kept.'
    return
}

if ($Install -and ((Test-Path -LiteralPath $dest) -or (Test-Path -LiteralPath $link))) {
    throw 'The versioned installation or Start menu link already exists. No files were overwritten.'
}
$stage = Join-Path $root '.work\desktop\stage'
$archive = Join-Path $root "release\SignFlow-$version-Setup.exe"
$broker = Join-Path $root 'apps\desktop\local-live.mjs'
$node = Get-Command node.exe -CommandType Application | Select-Object -First 1 -ExpandProperty Source
foreach ($path in "$root\.work","$root\.work\desktop",$stage,$archive,$broker,$node) { Assert-SignFlowPath $path }
$before = @(Get-SignFlowPayload $stage)
$manifest = Get-Content -LiteralPath "$stage\resources\app\package.json" -Raw | ConvertFrom-Json
if ($manifest.name -ne 'signflow' -or $manifest.version -ne $version) { throw 'Build version 0.3.0 first.' }
foreach ($file in 'SignFlow.exe','resources\app\local-proxy.cjs','resources\app\SignFlowCaps.exe','resources\app\SignFlowTarget.exe') {
    if ($before.name -notcontains $file) { throw "Missing package asset $file" }
}
& $node "$root\tests\desktop-archive.mjs" $archive $stage
if ($LASTEXITCODE -ne 0) { throw 'The desktop stage does not match the release installer.' }

# Compile the local-only GUI stub. Neither the .env nor any server code is copied.
$temp = Join-Path $root ('.work\live-launcher-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
$launcher = Join-Path $temp 'SignFlowLive.exe'
$paths = Join-Path $temp 'LocalPaths.cs'
try {
    $text = 'internal static class LocalPaths { internal const string Node=@"' +
        $node.Replace('"','""') + '"; internal const string Broker=@"' + $broker.Replace('"','""') + '"; }'
    [IO.File]::WriteAllText($paths,$text,[Text.UTF8Encoding]::new($true))
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /r:System.Windows.Forms.dll "/win32icon:$stage\resources\app\icon.ico" "/out:$launcher" "$root\apps\desktop\LiveLauncher.cs" $paths
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $launcher)) { throw 'Could not compile the local launcher.' }
    if ($CheckOnly) { Write-Output 'Validated the 0.3.0 package and compiled the local launcher. No installation changes.'; return }

    if (-not (Test-Path -LiteralPath $programs)) { New-Item -ItemType Directory -Path $programs | Out-Null }
    if (-not (Test-Path -LiteralPath $base)) {
        New-Item -ItemType Directory -Path $base | Out-Null
        Set-SignFlowPrivateAcl $base
    }
    Assert-SignFlowOwner $base
    $pending = Join-Path $base ('install-'+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $pending | Out-Null
    Set-SignFlowPrivateAcl $pending
    try {
        foreach ($entry in $before) {
            $destination = Join-Path $pending $entry.name
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
            [IO.File]::Copy((Join-Path $stage $entry.name),$destination,$false)
        }
        Assert-SignFlowPayload $before @(Get-SignFlowPayload $pending)
        Copy-Item -LiteralPath $launcher -Destination $pending
        $files = @(Get-SignFlowPayload $pending)
        $record = [ordered]@{product='SignFlow Live';version=$version;owner=$owner.Value;location=$dest;shortcut=$link;files=$files}
        $record | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$pending\signflow-live-receipt.json" -Encoding UTF8
        Assert-SignFlowOwner $pending
        if ((Resolve-Path -LiteralPath $pending).Path -ne $pending -or (Test-Path -LiteralPath $dest)) { throw 'The destination changed.' }
        [IO.Directory]::Move($pending,$dest)
        if (Test-Path -LiteralPath $link) { throw 'A conflicting Start menu shortcut appeared.' }
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        $shortcut.TargetPath = $gui
        $shortcut.WorkingDirectory = $dest
        $shortcut.IconLocation = "$dest\resources\app\icon.ico,0"
        $shortcut.Description = 'Start a local SignFlow Live session. Camera use requires a separate action.'
        $shortcut.Save()
        Write-Output "Installed SignFlow Live $version at $gui"
        Write-Output "Start menu link $link"
    } finally {
        if (Test-Path -LiteralPath $pending) {
            Assert-SignFlowOwner $pending
            if ((Resolve-Path -LiteralPath $pending).Path -ne $pending -or
                [IO.Path]::GetDirectoryName($pending) -ne "$local\Programs\SignFlow Live" -or
                [IO.Path]::GetFileName($pending) -notmatch '^install-[0-9a-f]{32}$') { throw 'Unexpected staging path.' }
            $null = Get-SignFlowPayload $pending
            Remove-Item -LiteralPath $pending -Recurse -Force
        }
    }
} finally {
    foreach ($file in $paths,$launcher) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    }
    [IO.Directory]::Delete($temp,$false)
}
