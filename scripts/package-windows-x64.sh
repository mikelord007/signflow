#!/usr/bin/env bash
# Cross-build a private x64 preview on Linux. Native release tests still run on Windows.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -sm) == 'Linux x86_64' ]]
cache="$PWD/.work/windows-x64"
mkdir -p "$cache"
build=$(mktemp -d "$cache/build.XXXXXXXX")
stage="$build/stage"
app="$stage/resources/app"
service="$stage/resources/service"
trap 'rm -rf -- "$build"' EXIT

# Verify cached downloads too. Unpack tools into this build, never system paths.
fetch() {
    local path="$cache/$1" digest="$2" url="$3"
    if [[ ! -f "$path" ]]; then
        curl --disable --fail --location --silent --show-error --retry 2 --max-time 600 \
            --proto '=https' --proto-redir '=https' "$url" -o "$build/download"
        echo "$digest  $build/download" | sha256sum --check --status
        mv "$build/download" "$path"
    fi
    echo "$digest  $path" | sha256sum --check
}
nuget() {
    local file="$1.$2.nupkg"
    fetch "$file" "$3" "https://api.nuget.org/v3-flatcontainer/$1/$2/$file"
    unzip -q "$cache/$file" -d "$build/$1"
}

# Build-only tools. The Windows helpers target .NET Framework 4.8, AnyCPU.
nuget microsoft.netframework.referenceassemblies.net48 1.0.3 8a7e348538e7eb91351696911689f49e3d4f63f8bab517432bbe159b8b1104a2
nuget microsoft.net.compilers.toolset 4.12.0 fe24ef31a6ffcb7c49383d2fd362763dee291ad9b9d98cc0c19ef80203b99ebc
nuget interop.uiautomationclient 10.19041.0 0d2ed17db2cb13a262f0580ab992db87577651c25a9899053df4114b4d9ff3b1
nuget microsoft.windows.sdk.contracts 10.0.22621.2428 dbeba07806dacdb38a8f6e4677e2b06c52d79aeab58e0f5b38191bd41314e416
nuget system.runtime.windowsruntime 4.7.0 e36bc23b21d5c14372706d3098f0bf5e383f7f98d1b36f02eab31184c37eb8ec
nuget microsoft.netcore.app.runtime.linux-x64 8.0.12 fddff10c1b02a803503b5069f40058f774504717cb55b1674cbeed41c4ff506a
nuget runtime.linux-x64.microsoft.netcore.dotnethost 8.0.12 4330c46566c7208c58a4fd6051cda3ae25ab9ae9761d1d39448d0d3c759a0eab
dotnet="$build/runtime"
runtime="$build/microsoft.netcore.app.runtime.linux-x64/runtimes/linux-x64"
mkdir -p "$dotnet/host/fxr/8.0.12" "$dotnet/shared/Microsoft.NETCore.App/8.0.12"
install -m 700 "$build/runtime.linux-x64.microsoft.netcore.dotnethost/runtimes/linux-x64/native/dotnet" "$dotnet/dotnet"
cp "$runtime/native/libhostfxr.so" "$dotnet/host/fxr/8.0.12/"
cp "$runtime"/{native,lib/net8.0}/* "$dotnet/shared/Microsoft.NETCore.App/8.0.12/"
deb=https://deb.debian.org/debian/pool/main/n/nsis
fetch nsis_3.11-1_amd64.deb e6eb6ffb70f0df09e95dedb2d2cf55ad3c2679f7c2ae357d0c00cc4c83178690 "$deb/nsis_3.11-1_amd64.deb"
fetch nsis-common_3.11-1_all.deb 103a3284c1a5356efa0aba90fdfc391c3cde8e7df8726377cef0f98471584047 "$deb/nsis-common_3.11-1_all.deb"
for file in nsis_3.11-1_amd64.deb nsis-common_3.11-1_all.deb; do dpkg-deb -x "$cache/$file" "$build/tools"; done
export NSISDIR="$build/tools/usr/share/nsis"

# Use the same pinned runtimes, renderer, signing origin and service as desktop.ps1.
unset SIGNFLOW_ORIGIN SIGNFLOW_SIGNING_ORIGIN SIGNFLOW_WINDOWS_DOWNLOAD
node scripts/build.mjs
version=$(node -p 'require("./package.json").version')
[[ "$version" == "$(node -p 'require("./apps/desktop/package.json").version')" ]]
electron=$(node -p 'require("electron/package.json").version')
zip="electron-v$electron-win32-x64.zip"
fetch "$zip" "$(node -p "require('electron/checksums.json')['$zip']")" "https://github.com/electron/electron/releases/download/v$electron/$zip"
unzip -q "$cache/$zip" -x resources/default_app.asar -d "$stage"
[[ $(cat "$stage/version") == "$electron" ]]
mv "$stage/electron.exe" "$stage/SignFlow.exe"
mkdir -p "$app" "$service"
nodeVersion=$(node -p 'require("./scripts/desktop-node.json").version')
folder="node-v$nodeVersion-win-x64"
fetch "$folder.zip" "$(node -p 'require("./scripts/desktop-node.json").x64.zip')" "https://nodejs.org/dist/v$nodeVersion/$folder.zip"
unzip -qj "$cache/$folder.zip" "$folder/node.exe" "$folder/LICENSE" -d "$service"
node scripts/desktop-origin.mjs "$app/signing-origin.txt"
node scripts/desktop-service.mjs "$service/service.mjs"
node --check "$service/service.mjs"
cp dist/desktop/{index.html,icon.ico,app.js,framing.js,style.css,inter.woff2,licenses.txt,hands.js,vision_wasm_internal.js,vision_wasm_internal.wasm,hand_landmarker.task} "$app/"
node scripts/windows-exe-icon.mjs "$stage"
cp apps/desktop/{guard.cjs,context-source.cjs,screen-context.cjs,context-resolver.cjs,context-protocol.mjs,dive.cjs,nova.cjs,mascot.cjs,ink.cjs,shortcuts.cjs,local-proxy.cjs,service-client.cjs,my-signs.cjs,main.cjs,preload.cjs,start.cjs,package.json} "$app/"

# Embed UI Automation COM types just as /link does with Windows tlbimp output.
# The pre-generated type library uses a different namespace.
interop="$build/interop.uiautomationclient"
cat "$interop/LICENSE.txt" >> "$app/licenses.txt"
for name in Target SignFlowSource; do
    sed 's/UIA\./Interop.UIAutomationClient./g' "apps/desktop/$name.cs" > "$build/$name.cs"
done
ref="$build/microsoft.netframework.referenceassemblies.net48/build/.NETFramework/v4.8"
contracts="$build/microsoft.windows.sdk.contracts/ref/netstandard2.0"
compile() {
    local name="$1"
    shift
    "$dotnet/dotnet" "$build/microsoft.net.compilers.toolset/tasks/netcore/bincore/csc.dll" \
        /nologo /noconfig /nostdlib /langversion:5 /target:exe /platform:anycpu /optimize+ /deterministic \
        /r:"$ref"/{mscorlib,System,System.Core,Microsoft.CSharp,WindowsBase,UIAutomationClient,UIAutomationTypes}.dll \
        /out:"$app/$name.exe" "$@"
}
link="/link:$interop/lib/net45/Interop.UIAutomationClient.dll"
compile SignFlowTarget "$link" "$build/Target.cs" apps/desktop/{Paste,FieldPolicy}.cs
compile SignFlowSource "$link" /r:"$ref"/{System.Drawing,System.Windows.Forms,System.Web.Extensions}.dll \
    /r:"$ref"/Facades/{System.Runtime,System.Collections,System.Runtime.InteropServices.WindowsRuntime,System.Threading.Tasks,System.Runtime.InteropServices}.dll \
    /r:"$contracts"/Windows.Foundation.{FoundationContract,UniversalApiContract}.winmd \
    /r:"$build/system.runtime.windowsruntime/ref/netstandard1.0/System.Runtime.WindowsRuntime.dll" \
    "$build/SignFlowSource.cs" apps/desktop/FieldPolicy.cs
compile SignFlowLocate /r:"$ref"/{System.Drawing,System.Web.Extensions,System.Windows.Forms}.dll apps/desktop/{SignFlowLocate,Nova,FieldPolicy}.cs
compile SignFlowCaps apps/desktop/Caps.cs
compile LegacyConfig apps/desktop/LegacyConfig.cs
bash tests/paste-helper-linux.sh "$dotnet/dotnet" "$app/SignFlowTarget.exe" "$build"

installer="SignFlow-$version-x64-Setup.exe"
"$build/tools/usr/bin/makensis" -V2 -DSF_X64_ONLY "-DSF_VERSION=$version" "-DSTAGE=$stage" \
    "-DOUT=$build/$installer" apps/desktop/setup.nsi
node tests/desktop-archive.mjs "$build/$installer" "$stage"
mv "$build/$installer" release/
(cd release && sha256sum "$installer" | tee "$installer.sha256")
