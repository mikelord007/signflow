# Exercise both outcomes of the packaged NSIS wizard on the disposable upgrade profile.
param([Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    (Get-Content -Raw -LiteralPath "$env:APPDATA\SignFlow\signing.dat") -cne 'off') {
    throw 'Requires the hosted offline installation fixture.'
}
# Interact with only the known NSIS wizard and its nested native buttons.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Wizard {
    delegate bool Visit(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, Visit callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr w);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr w,StringBuilder text,int count);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w,StringBuilder text,int count);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr w,int msg,int a,int b);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w,int msg,int a,int b);
    public static bool Checked(IntPtr w){ return SendMessage(w,0x00f0,0,0).ToInt32()==1; }
    public static void Click(IntPtr w){ if(!PostMessage(w,0x00f5,0,0))throw new Exception("Button unavailable"); }
    public static IntPtr Find(IntPtr dialog,string name){
        if(dialog==IntPtr.Zero)return IntPtr.Zero;
        IntPtr found=IntPtr.Zero;
        EnumChildWindows(dialog,delegate(IntPtr w,IntPtr data){
            var text=new StringBuilder(128);
            GetClassName(w,text,128);
            if(text.ToString()!="Button" || !IsWindowVisible(w) || !IsWindowEnabled(w))return true;
            GetWindowText(w,text,128);
            string label=text.ToString().Replace("&","").Trim();
            if(label!=name && !(name=="Install" && label.StartsWith("Next")))return true;
            found=w;
            return false;
        },IntPtr.Zero);
        return found;
    }
}
'@
$app = "$env:LOCALAPPDATA\Programs\SignFlow\SignFlow.exe"
function Get-InstalledApp {
    Get-Process -Name SignFlow -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $app }
}
function Wait-Control($Process, $Name) {
    $deadline = [DateTime]::UtcNow.AddSeconds(75)
    do {
        Start-Sleep -Milliseconds 200
        $Process.Refresh()
        if ($Process.HasExited) { throw 'Installer closed before Finish.' }
        $button = [Wizard]::Find($Process.MainWindowHandle,$Name)
        if ($button -ne [IntPtr]::Zero) { return $button }
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Installer did not show $Name."
}

foreach ($open in $false,$true) {
    $installer = Start-Process -FilePath $Setup -PassThru
    try {
        [Wizard]::Click((Wait-Control $installer 'Install'))
        $box = Wait-Control $installer 'Open SignFlow now'
        if (![Wizard]::Checked($box)) { throw 'Expected Open SignFlow now checked by default.' }
        if (!$open) {
            [Wizard]::Click($box)
            Start-Sleep -Milliseconds 200
            if ([Wizard]::Checked($box)) { throw 'Cannot uncheck Open SignFlow now.' }
        }
        if (Get-InstalledApp) { throw 'SignFlow opened before Finish.' }
        [Wizard]::Click((Wait-Control $installer 'Finish'))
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
