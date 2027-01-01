param([switch]$Smoke,[switch]$SkipInstaller)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$built = Join-Path $root 'dist\desktop'
$src = Join-Path $root 'apps\desktop'
$release = Join-Path $root 'release'
$folder = if ($SkipInstaller) { 'desktop-test' } else { 'desktop' }
$work = Join-Path $root ".work\$folder"
$stages = @{
    x64 = Join-Path $work 'stage'
    ia32 = Join-Path $work 'stage-ia32'
    arm64 = Join-Path $work 'stage-arm64'
}
$architectures = @('x64')
if (!$SkipInstaller -or $Smoke) { $architectures += 'ia32' }
if (!$SkipInstaller) { $architectures += 'arm64' }
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$version = (Get-Content -Raw -LiteralPath "$src\package.json" | ConvertFrom-Json).version
$out = Join-Path $work "SignFlow-$version-Setup.exe"
$electron = Join-Path $root 'node_modules\electron'
foreach ($asset in 'index.html','icon.ico','app.js','framing.js','style.css','inter.woff2','licenses.txt','hands.js','vision_wasm_internal.js','vision_wasm_internal.wasm','hand_landmarker.task') {
    if (-not (Test-Path -LiteralPath "$built\$asset")) { throw "Missing $asset. Run npm run build first." }
}
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $version -ne (Get-Content -Raw -LiteralPath "$root\package.json" | ConvertFrom-Json).version) {
    throw 'Update desktop version before packaging.'
}
foreach ($path in "$root\.work",$work,$release) {
    New-Item -ItemType Directory -Path $path -Force | Out-Null
    if ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Refusing to build through a linked directory: $path"
    }
}
# Validate SIGNFLOW_SIGNING_ORIGIN before downloading or staging runtimes.
# Use the same public origin parser as the packaged main process.
& node "$PSScriptRoot\desktop-origin.mjs" "$work\signing-origin.txt"
if ($LASTEXITCODE) { throw 'Invalid or missing signing origin.' }
# npm ci populates @electron/get's cache for the build host. Reuse
# those archives and verify even cache hits against the pinned npm package.
$fetch = @'
const {join}=require('node:path')
const [electron,...arches]=process.argv.slice(2)
const load=require('node:module').createRequire(join(electron,'package.json'))
const {downloadArtifact}=load('@electron/get')
const {version}=load('./package.json')
const checksums=load('./checksums.json')
if(version!=='32.3.3')throw Error('Unexpected Electron version')
Promise.all(arches.map(async arch=>{
  const filename='electron-v'+version+'-win32-'+arch+'.zip'
  if(!checksums[filename])throw Error('No pinned checksum for '+filename)
  const zip=await downloadArtifact({artifactName:'electron',version,platform:'win32',arch,
    checksums,cacheRoot:process.env.electron_config_cache})
  return [arch,zip]
})).then(entries=>console.log(JSON.stringify(Object.fromEntries(entries))))
'@
$paths = $fetch | & node --input-type=commonjs - $electron @architectures
if ($LASTEXITCODE -ne 0 -or !$paths) { throw 'Could not verify Windows Electron runtimes.' }
$archives = $paths | ConvertFrom-Json -AsHashtable

& node "$PSScriptRoot\desktop-service.mjs" "$work\service.mjs"
if ($LASTEXITCODE) { throw 'Could not bundle the local desktop service.' }
# Compile platform-neutral helpers for all payloads. The OS selects the
# native CLR, independently of the architecture of the launching Electron.
$common = @('/nologo','/target:exe','/optimize+',"/r:$fw\WPF\WindowsBase.dll",
            "/r:$fw\WPF\UIAutomationClient.dll","/r:$fw\WPF\UIAutomationTypes.dll")
# Embed the OS-provided native UI Automation interfaces. No interop assembly
# or SDK is needed on the install machine.
$importer = Get-Command tlbimp.exe -CommandType Application -ErrorAction SilentlyContinue
if (!$importer) {
    $importer = Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft SDKs\Windows" -Filter tlbimp.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -Last 1
}
if (!$importer) { throw 'Install the Windows SDK .NET Framework tools (Tlbimp.exe) to build the Windows adapter.' }
$tool = if ($importer.Source) { $importer.Source } else { $importer.FullName }
$interop = Join-Path $work 'uia.dll'
& $tool "$env:WINDIR\System32\UIAutomationCore.dll" /namespace:UIA "/out:$interop" /silent
if ($LASTEXITCODE -ne 0) { throw 'Could not import Windows UI Automation interfaces.' }
& "$fw\csc.exe" @common /platform:anycpu "/link:$interop" "/out:$work\SignFlowTarget.exe" "$src\Target.cs" "$src\Paste.cs" "$src\FieldPolicy.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile native field adapter.' }
# Build-time Windows SDK metadata only. The OS supplies the OCR runtime
# and installed language packs. No screenshots or sidecar DLLs are staged.
$kits = "${env:ProgramFiles(x86)}\Windows Kits\10\References"
$sdk = Get-ChildItem -LiteralPath $kits -Directory | Where-Object {
    Test-Path -LiteralPath "$($_.FullName)\Windows.Foundation.UniversalApiContract"
} | Sort-Object { [version]$_.Name } | Select-Object -Last 1
if (!$sdk) { throw 'Install the Windows 10 or 11 SDK to build the local OCR helper.' }
$winrt = Get-ChildItem "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL\System.Runtime.WindowsRuntime" -Filter System.Runtime.WindowsRuntime.dll -Recurse | Select-Object -First 1
if (!$winrt) { throw 'Windows Runtime interop is missing from .NET Framework.' }
$sourceRefs = @("/link:$interop", '/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
    '/r:System.Web.Extensions.dll',"/r:$($winrt.FullName)")
foreach ($contract in 'Windows.Foundation.FoundationContract','Windows.Foundation.UniversalApiContract') {
    $file = Get-ChildItem "$($sdk.FullName)\$contract" -Filter "$contract.winmd" -Recurse |
        Sort-Object { [version]$_.Directory.Name } | Select-Object -Last 1
    if (!$file) { throw "Missing $contract" }
    $sourceRefs += "/r:$($file.FullName)"
}
# csc.exe from the installed runtime does not resolve the SDK facades
# implicitly. Use the reference assemblies from the .NET targeting pack.
$frameworkRefs = "${env:ProgramFiles(x86)}\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8\Facades"
foreach ($facade in 'System.Runtime','System.Collections','System.Runtime.InteropServices.WindowsRuntime','System.Threading.Tasks','System.Runtime.InteropServices') {
    $file = Join-Path $frameworkRefs "$facade.dll"
    if (!(Test-Path -LiteralPath $file)) { throw "Install .NET Framework 4.8 targeting pack for $facade." }
    $sourceRefs += "/r:$file"
}
& "$fw\csc.exe" @common @sourceRefs /platform:anycpu "/out:$work\SignFlowSource.exe" "$src\SignFlowSource.cs" "$src\FieldPolicy.cs"
if ($LASTEXITCODE) { throw 'Could not build Windows source reader.' }
& "$fw\csc.exe" @common /platform:anycpu /r:Microsoft.CSharp.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll "/out:$work\SignFlowLocate.exe" "$src\SignFlowLocate.cs" "$src\Nova.cs" "$src\FieldPolicy.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile foreground control locator.' }
& "$fw\csc.exe" @common /platform:anycpu "/out:$work\SignFlowCaps.exe" "$src\Caps.cs"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile Caps Lock shortcut.' }

& "$fw\csc.exe" /nologo /target:exe /optimize+ /platform:anycpu "/out:$work\LegacyConfig.exe" "$src\LegacyConfig.cs"
if ($LASTEXITCODE) { throw 'Could not compile the settings migration helper.' }
$helpers = @('SignFlowTarget.exe','SignFlowSource.exe','SignFlowLocate.exe','SignFlowCaps.exe','LegacyConfig.exe')

function Test-SignFlowMachine([string]$Path,[string]$Architecture) {
    $machine = @{x64=0x8664; ia32=0x014c; arm64=0xaa64; anycpu=0x014c}
    $reader = [System.Reflection.PortableExecutable.PEReader]::new([IO.File]::OpenRead($Path))
    try {
        $headers = $reader.PEHeaders
        if ([int]$headers.CoffHeader.Machine -ne $machine[$Architecture]) {
            throw "Unexpected machine for $Architecture at $Path"
        }
        # IL-only, neither Requires32Bit nor Prefers32Bit.
        if ($Architecture -eq 'anycpu' -and (([int]$headers.CorHeader.Flags -band 0x20003) -ne 1)) {
            throw "Expected an AnyCPU helper at $Path"
        }
    } finally { $reader.Dispose() }
}
foreach ($helper in $helpers) {
    Test-SignFlowMachine "$work\$helper" 'anycpu'
}
foreach ($platform in 'anycpu','x86') {
    Write-Output "Testing native controls and shortcut watcher ($platform)"
    & "$fw\csc.exe" @common "/platform:$platform" "/out:$work\CapsTest.exe" /main:CapsTests "$src\Caps.cs" "$root\tests\caps.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile Caps Lock tests.' }
    & "$work\CapsTest.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Caps Lock shortcut tests failed.' }
    & "$fw\csc.exe" @common @sourceRefs "/platform:$platform" "/out:$work\SourceTest.exe" /main:SourceTests "$src\SignFlowSource.cs" "$src\FieldPolicy.cs" "$root\tests\desktop-source.cs"
    if ($LASTEXITCODE) { throw 'Could not compile source tests.' }
    & "$work\SourceTest.exe"
    if ($LASTEXITCODE) { throw 'Desktop source tests failed.' }
    & "$fw\csc.exe" @common "/platform:$platform" "/link:$interop" /r:System.Windows.Forms.dll "/out:$work\DesktopTest.exe" /main:DesktopTargetTests "$src\Target.cs" "$src\Paste.cs" "$src\FieldPolicy.cs" "$root\tests\desktop-target.cs" "$root\tests\windows-paste.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile native tests.' }
    & "$work\DesktopTest.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Desktop guard tests failed.' }
}

foreach ($arch in $architectures) {
    $stage = $stages[$arch]
    $appDir = Join-Path $stage 'resources\app'
    if (Test-Path -LiteralPath $stage) {
        if ((Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Refusing to clean a linked staging directory.'
        }
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
    Write-Output "Staging Windows $arch"
    [IO.Compression.ZipFile]::ExtractToDirectory($archives[$arch],$stage)
    Test-SignFlowMachine "$stage\electron.exe" $arch
    if ((Get-Content -Raw -LiteralPath "$stage\version").Trim() -ne '32.3.3') { throw 'Unexpected Electron version.' }
    Rename-Item -LiteralPath "$stage\electron.exe" -NewName 'SignFlow.exe'
    Remove-Item -LiteralPath "$stage\resources\default_app.asar"
    if (Test-Path -LiteralPath "$stage\electron.d.ts") { Remove-Item -LiteralPath "$stage\electron.d.ts" }
    New-Item -ItemType Directory -Path $appDir | Out-Null
    Copy-Item -LiteralPath "$work\signing-origin.txt" -Destination $appDir
    foreach ($asset in 'index.html','icon.ico','app.js','framing.js','style.css','inter.woff2','licenses.txt','hands.js','vision_wasm_internal.js','vision_wasm_internal.wasm','hand_landmarker.task') {
        Copy-Item -LiteralPath "$built\$asset" -Destination $appDir
    }
    & node "$PSScriptRoot\windows-exe-icon.mjs" $stage
    if ($LASTEXITCODE) { throw "Could not embed the SignFlow icon for $arch." }
    foreach ($file in 'guard.cjs','context-source.cjs','screen-context.cjs','context-resolver.cjs','context-protocol.mjs','dive.cjs','nova.cjs','mascot.cjs','ink.cjs','shortcuts.cjs','local-proxy.cjs','service-client.cjs','my-signs.cjs','main.cjs','preload.cjs','start.cjs','package.json') {
        Copy-Item -LiteralPath "$src\$file" -Destination $appDir
    }
    foreach ($helper in $helpers) {
        Copy-Item -LiteralPath "$work\$helper" -Destination $appDir
    }
    $service = Join-Path $stage 'resources\service'
    & "$PSScriptRoot\desktop-node.ps1" -Architecture $arch -Destination $service
    Test-SignFlowMachine "$service\node.exe" $arch
    Copy-Item -LiteralPath "$work\service.mjs" -Destination $service
    if ($arch -in 'x64','ia32') {
        & "$service\node.exe" --check "$service\service.mjs"
        if ($LASTEXITCODE) { throw "Node.js $arch failed to parse the local service." }
    }
    if ($Smoke -and $arch -in 'x64','ia32') {
        & "$root\tests\desktop-smoke.ps1" -Stage $stage
    }
}
if ($SkipInstaller) { return }
$nsis = $env:MAKENSIS
if (!$nsis) { $nsis = (Get-Command makensis.exe -CommandType Application).Source }
$compilerVersion = & $nsis /VERSION
if ($LASTEXITCODE -ne 0 -or "$compilerVersion" -notmatch '(\d+\.\d+)' -or [version]$Matches[1] -lt [version]'3.11') {
    throw 'NSIS 3.11 or newer is required to detect the native Windows architecture.'
}
& $nsis /V2 "/DSF_VERSION=$version" "/DSTAGE=$($stages.x64)" "/DSTAGE_IA32=$($stages.ia32)" "/DSTAGE_ARM64=$($stages.arm64)" "/DOUT=$out" "$src\setup.nsi"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $out)) { throw 'NSIS packaging failed.' }
& node "$root\tests\desktop-archive.mjs" $out $stages.x64 $stages.ia32 $stages.arm64
if ($LASTEXITCODE -ne 0) { throw 'NSIS validation failed.' }
$package = Join-Path $release (Split-Path -Leaf $out)
Copy-Item -LiteralPath $out -Destination $package -Force
$hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash.ToLowerInvariant()
$line = "$hash  $(Split-Path -Leaf $package)"
Set-Content -LiteralPath "$package.sha256" -Value $line -Encoding ascii
Write-Output $line
