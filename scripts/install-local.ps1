# Enable or remove local recognition on the single per-user SignFlow installation.
[CmdletBinding(DefaultParameterSetName='Help')]
param(
    [Parameter(ParameterSetName='Install',Mandatory)][switch]$Install,
    [Parameter(ParameterSetName='Check',Mandatory)][switch]$CheckOnly,
    [Parameter(ParameterSetName='Remove',Mandatory)][switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
if (-not ($Install -or $CheckOnly -or $Uninstall)) {
    Write-Output 'Use -CheckOnly, -Install or -Uninstall to manage local recognition in SignFlow.'
    return
}
if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or [Environment]::OSVersion.Version.Major -lt 10) {
    throw 'SignFlow requires Windows 10 or later.'
}
# PowerShell can itself be emulated. Match the native runtime chosen by NSIS.
$stageName = switch ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()) {
    'X64'   { 'stage' }
    'X86'   { 'stage-ia32' }
    'Arm64' { 'stage-arm64' }
    default { throw 'Unsupported Windows architecture.' }
}
$root = (Resolve-Path -LiteralPath "$PSScriptRoot\..").Path
$version = (Get-Content -Raw -LiteralPath "$root\package.json" | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid release version.' }
$local = [Environment]::GetFolderPath('LocalApplicationData')
$menu = [Environment]::GetFolderPath('Programs')
$dest = Join-Path $local 'Programs\SignFlow'
$client = Join-Path $dest 'SignFlow.exe'
$gui = Join-Path $dest 'SignFlowLauncher.exe'
$link = Join-Path $menu 'SignFlow.lnk'

function Assert-SignFlowPath([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $item.FullName -ne [IO.Path]::GetFullPath($Path)) { throw "Untrusted path $Path" }
}
function Set-SignFlowTarget([string]$Target) {
    $shortcut.TargetPath = $Target
    $shortcut.WorkingDirectory = $dest
    $shortcut.IconLocation = "$dest\resources\app\icon.ico,0"
    # Start menu indexing may briefly lock a freshly created installer link.
    for ($attempt = 0; ; $attempt++) {
        Assert-SignFlowPath $link
        try {
            $shortcut.Save()
            break
        } catch {
            if ($attempt -ge 10) { throw }
            Start-Sleep -Milliseconds 250
        }
    }
    $saved = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
    if ($saved.TargetPath -ne $Target -or $saved.Arguments) {
        throw 'The Start menu shortcut could not be verified.'
    }
}

if (-not $CheckOnly) {
    foreach ($path in $local,"$local\Programs",$dest,"$dest\resources","$dest\resources\app",$client,$menu,$link) {
        Assert-SignFlowPath $path
    }
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
    if ($shortcut.TargetPath -notin $client,$gui -or $shortcut.Arguments) {
        throw 'The SignFlow Start menu link has been customized. No changes made.'
    }
    if (Test-Path -LiteralPath $gui) {
        Assert-SignFlowPath $gui
        $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($gui)
        if ($info.ProductName -ne 'SignFlow' -or $info.OriginalFilename -ne 'SignFlowLauncher.exe') {
            throw 'Unexpected launcher file. No changes made.'
        }
    }
    foreach ($proc in Get-Process -Name SignFlowLauncher,SignFlow -ErrorAction SilentlyContinue) {
        if ($proc.Path -in $client,$gui) { throw 'Quit SignFlow from the tray first.' }
    }
}
if ($Uninstall) {
    Set-SignFlowTarget $client
    if (Test-Path -LiteralPath $gui) { Remove-Item -LiteralPath $gui }
    Write-Output 'Local recognition disabled. SignFlow, its shortcut, preferences and usage ledger were kept.'
    return
}

$stage = Join-Path $root ".work\desktop\$stageName"
$archive = Join-Path $root "release\SignFlow-$version-Setup.exe"
$broker = Join-Path $root 'apps\desktop\local-live.mjs'
$node = Get-Command node.exe -CommandType Application | Select-Object -First 1 -ExpandProperty Source
foreach ($path in "$root\.work","$root\.work\desktop",$stage,$archive,$broker,$node) { Assert-SignFlowPath $path }
$manifest = Get-Content -LiteralPath "$stage\resources\app\package.json" -Raw | ConvertFrom-Json
if ($manifest.name -ne 'signflow' -or $manifest.version -ne $version) { throw "Build version $version first." }
& $node "$root\tests\desktop-archive.mjs" $archive $stage
if ($LASTEXITCODE -ne 0) { throw 'The desktop stage does not match the release installer.' }
if ($Install) {
    # The installer also writes Uninstall.exe. Only compare files included in the build.
    foreach ($item in Get-ChildItem -LiteralPath $stage -Recurse -Force -File) {
        Assert-SignFlowPath $item.FullName
        $installed = Join-Path $dest $item.FullName.Substring($stage.Length + 1)
        Assert-SignFlowPath $installed
        if ((Get-FileHash -LiteralPath $item.FullName).Hash -ne (Get-FileHash -LiteralPath $installed).Hash) {
            throw "Install the current SignFlow $version package first. Mismatch at $installed"
        }
    }
}

# Keep existing configuration metadata for upgrades and older builds. The current client reads only the configuration path.
$temp = Join-Path $root ('.work\launcher-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
$launcher = Join-Path $temp 'SignFlowLauncher.exe'
$paths = Join-Path $temp 'LocalPaths.cs'
try {
    $text = 'internal static class LocalPaths { internal const string Node=@"' +
        $node.Replace('"','""') + '"; internal const string Broker=@"' + $broker.Replace('"','""') + '"; }'
    [IO.File]::WriteAllText($paths,$text,[Text.UTF8Encoding]::new($true))
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
    & $compiler /nologo /target:winexe /platform:anycpu /optimize+ /r:System.Windows.Forms.dll "/win32icon:$stage\resources\app\icon.ico" "/out:$launcher" "$root\apps\desktop\LiveLauncher.cs" $paths
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $launcher)) { throw 'Could not compile the local launcher.' }
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($launcher)
    if ($info.ProductName -ne 'SignFlow' -or $info.OriginalFilename -ne 'SignFlowLauncher.exe') { throw 'Wrong launcher identity.' }
    if ($CheckOnly) { Write-Output "Validated the $version package and compiled the launcher. No installation changes."; return }
    Copy-Item -LiteralPath $launcher -Destination $gui -Force
    Set-SignFlowTarget $client
    Write-Output "Local recognition enabled on the existing SignFlow shortcut at $link"
} finally {
    foreach ($file in $paths,$launcher) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    }
    [IO.Directory]::Delete($temp,$false)
}
