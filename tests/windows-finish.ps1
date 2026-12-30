# Exercise both outcomes of the packaged NSIS wizard on the disposable upgrade profile.
using namespace System.Windows.Automation
param([Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    (Get-Content -Raw -LiteralPath "$env:APPDATA\SignFlow\signing.dat") -cne 'off') {
    throw 'Requires the hosted offline installation fixture.'
}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$app = "$env:LOCALAPPDATA\Programs\SignFlow\SignFlow.exe"
function Get-InstalledApp {
    Get-Process -Name SignFlow -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $app }
}
function Wait-Control($Process, $Property, $Value, $Type) {
    $condition = [PropertyCondition]::new($Property, $Value)
    $deadline = [DateTime]::UtcNow.AddSeconds(90)
    do {
        Start-Sleep -Milliseconds 200
        $Process.Refresh()
        if ($Process.HasExited) { throw 'Installer closed before Finish.' }
        if (!$Process.MainWindowHandle.ToInt64()) { continue }
        $dialog = [AutomationElement]::FromHandle($Process.MainWindowHandle)
        # NSIS also uses ID 1 for children of the nested page dialog.
        # Only the wizard's own forward button advances the installer.
        $scope = if ($Type -eq [ControlType]::Button) { [TreeScope]::Children } else { [TreeScope]::Descendants }
        foreach ($control in $dialog.FindAll($scope, $condition)) {
            if ($control.Current.ControlType -eq $Type -and $control.Current.IsEnabled -and !$control.Current.IsOffscreen) {
                Write-Output "Found $($control.Current.Name)" | Out-Host
                return $control
            }
        }
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Installer did not show $Value."
}

foreach ($open in $false,$true) {
    $installer = Start-Process -FilePath $Setup -PassThru
    try {
        # Standard NSIS forward button has IDOK (1) on both pages.
        $install = Wait-Control $installer ([AutomationElement]::AutomationIdProperty) '1' ([ControlType]::Button)
        $install.GetCurrentPattern([InvokePattern]::Pattern).Invoke()
        $box = Wait-Control $installer ([AutomationElement]::NameProperty) 'Open SignFlow now' ([ControlType]::CheckBox)
        $toggle = $box.GetCurrentPattern([TogglePattern]::Pattern)
        if ($toggle.Current.ToggleState -ne [ToggleState]::On) { throw 'Expected Open SignFlow now checked by default.' }
        if (!$open) {
            $toggle.Toggle()
            if ($toggle.Current.ToggleState -ne [ToggleState]::Off) { throw 'Cannot uncheck Open SignFlow now.' }
        }
        if (Get-InstalledApp) { throw 'SignFlow opened before Finish.' }
        $finish = Wait-Control $installer ([AutomationElement]::AutomationIdProperty) '1' ([ControlType]::Button)
        if ($finish.Current.Name.Replace('&','') -ne 'Finish') { throw 'Expected the Finish button.' }
        $finish.GetCurrentPattern([InvokePattern]::Pattern).Invoke()
        if (!$installer.WaitForExit(15000) -or $installer.ExitCode) { throw 'Finish did not complete setup.' }
        if (!$open) {
            Start-Sleep -Seconds 1
            if (Get-InstalledApp) { throw 'Unchecking the box still launched SignFlow.' }
        } else {
            $deadline = [DateTime]::UtcNow.AddSeconds(25)
            do {
                Start-Sleep -Milliseconds 250
                $window = Get-InstalledApp | Where-Object { $_.MainWindowHandle.ToInt64() }
            } until ($window -or [DateTime]::UtcNow -gt $deadline)
            if (!$window) { throw 'No installed SignFlow window after Finish.' }
        }
    } finally {
        if (!$installer.HasExited) { $installer.Kill() }
        Get-InstalledApp | Stop-Process -Force -ErrorAction SilentlyContinue
    }
}
Write-Output 'Finish opened the installed SignFlow only when checked.'
