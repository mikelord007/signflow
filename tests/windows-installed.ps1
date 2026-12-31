# No test entry point, flags or alternate profile. Launch the Start menu link
# created by the installer, on a separate clean runner for each scenario.
param([Parameter(Mandatory)][ValidateSet('fresh','upgrade')][string]$Scenario)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Installed screenshots require a disposable GitHub-hosted Windows runner.'
}
$version = (Get-Content -Raw ./package.json | ConvertFrom-Json).version
$dest = Join-Path $env:LOCALAPPDATA 'Programs\SignFlow'
$userDir = Join-Path $env:APPDATA 'SignFlow'
$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs 'SignFlow.lnk'
foreach ($path in $dest,$userDir,$link) {
    if (Test-Path -LiteralPath $path) { throw 'Expected a clean machine.' }
}
$proof = (New-Item -ItemType Directory -Path 'release/installed-proof' -Force).FullName
$fw = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$inspect = Join-Path $env:RUNNER_TEMP "inspect-installed-$PID.exe"
& "$fw\csc.exe" /nologo /target:exe /platform:x64 /r:System.Drawing.dll /r:System.Windows.Forms.dll "/r:$fw\WPF\WindowsBase.dll" "/r:$fw\WPF\UIAutomationClient.dll" "/r:$fw\WPF\UIAutomationTypes.dll" "/out:$inspect" "$PSScriptRoot\windows-installed.cs"
if ($LASTEXITCODE) { throw 'Could not compile the installed window probe.' }

function Install-Setup([string]$Folder, [string]$Release, [string]$Source) {
    $name = "SignFlow-$Release-Setup.exe"
    $setup = (Resolve-Path "$Folder/$name").Path
    $hash = (Get-FileHash -LiteralPath $setup).Hash
    if ((Get-Content -Raw "$setup.sha256").Trim() -ne "$hash  $name") { throw 'Setup checksum mismatch.' }
    if ($Source -eq 'original' -and $hash -ne 'c52872b256b19d92ddb4fbbf03a8bb9f64fa8465de551261f7758d24e371da1c') {
        throw 'Expected the previously verified private 0.6.3 installer.'
    }
    $installer = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
    if ($installer.ExitCode) { throw 'Setup failed.' }
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
    if ($shortcut.TargetPath -ne "$dest\SignFlow.exe" -or $shortcut.Arguments -or
        @(Get-ChildItem -LiteralPath $programs -Filter 'SignFlow*.lnk').Count -ne 1) {
        throw 'Unexpected Start menu destination.'
    }
    $app = "$dest\resources\app"
    $manifest = Get-Content -Raw "$app\package.json" | ConvertFrom-Json
    $record = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\SignFlow'
    if ($manifest.version -ne $Release -or $record.DisplayVersion -ne $Release -or
        $manifest.main -ne 'start.cjs' -or (Get-Content -Raw "$app\start.cjs").Trim() -cne "require('./main.cjs').start()") {
        throw 'Unexpected installed version or entry point.'
    }
    if ($Release -eq $version -and (
        !(Select-String -Quiet -SimpleMatch 'sfStatus' "$app\app.js") -or
        !(Select-String -Quiet -SimpleMatch '.sfDesktop' "$app\style.css"))) {
        throw 'Missing Status at a Glance in the installed bundles.'
    }
    [ordered]@{
        version = $Release; source = $Source; setupSha256 = $hash
        appJsSha256 = (Get-FileHash "$app\app.js").Hash
        styleCssSha256 = (Get-FileHash "$app\style.css").Hash
        launch = "Start menu SignFlow.lnk"; scenario = $Scenario
    } | ConvertTo-Json | Tee-Object -FilePath "$proof/$Release.json"
}

function Open-Installed([string]$State) {
    if (Get-Process -Name SignFlow -ErrorAction SilentlyContinue) { throw 'App was already open.' }
    try {
        Start-Process -FilePath $link
        & $inspect "$dest\SignFlow.exe" $proof $State
        if ($LASTEXITCODE) { throw "Installed app check failed at $State" }
    } finally {
        # SignFlow hides to tray on Close. Stop only this disposable install.
        Get-Process -Name SignFlow -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq "$dest\SignFlow.exe" } |
            Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
}

if ($Scenario -eq 'upgrade') {
    if ($env:BASELINE -eq 'success') { Install-Setup '.work/previous' '0.6.3' 'original' }
    elseif ($env:BASELINE -eq 'failure') { Install-Setup '.work/baseline/release' '0.6.3' 'rebuilt 2a9faf9' }
    else { throw 'Unknown baseline.' }
    Open-Installed 'before'
    $preferences = @{
        'quick-preview.txt'='no'; 'quick-sounds.txt'='no'; 'quick-frame.txt'='no'
        'quick-dismiss.txt'='15'; 'signing-model.txt'='iris.5.glance'; 'shortcut.txt'='Ctrl+Alt+K'
    }
    foreach ($key in $preferences.Keys) { Set-Content "$userDir\$key" -NoNewline -Value $preferences[$key] }
}
Install-Setup 'release' $version $env:GITHUB_SHA
if ($Scenario -eq 'fresh') {
    Open-Installed 'fresh'
    Open-Installed 'returning'
} else {
    Open-Installed 'upgraded'
    foreach ($key in $preferences.Keys) {
        if ((Get-Content -Raw "$userDir\$key") -cne $preferences[$key]) { throw "Changed preference $key." }
    }
}
