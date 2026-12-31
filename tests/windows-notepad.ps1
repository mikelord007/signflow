# Disposable GitHub-hosted Windows runner only. Never open or save a file.
param([switch]$ContextCheck)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Notepad integration requires an isolated GitHub-hosted Windows runner.'
}
$helper = (Resolve-Path "$PSScriptRoot/../.work/desktop-test/stage/resources/app/SignFlowTarget.exe").Path
$notepad = Join-Path ([Environment]::SystemDirectory) 'notepad.exe'
if (!(Test-Path -LiteralPath $notepad) -or (Get-Process -Name notepad -ErrorAction SilentlyContinue)) {
    throw 'Expected the classic Windows Notepad executable and no existing Notepad processes.'
}

Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class NotepadFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(
        IntPtr parent, IntPtr after, string className, string title);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(
        IntPtr hwnd, uint msg, IntPtr capacity, [Out] StringBuilder text, uint flags, uint ms, out UIntPtr count);

    public static void Check(Process app, string expected) {
        app.Refresh();
        IntPtr win=app.MainWindowHandle;
        uint owner;
        if (app.HasExited || win==IntPtr.Zero || GetForegroundWindow()!=win ||
            GetWindowThreadProcessId(win,out owner)==0 || owner!=app.Id)
            throw new Exception("The disposable Notepad window does not have focus.");
        IntPtr field=FindWindowEx(win,IntPtr.Zero,"Edit",null);
        if (field==IntPtr.Zero || GetWindowThreadProcessId(field,out owner)==0 || owner!=app.Id)
            throw new Exception("Expected a classic Notepad Edit control.");
        // WM_GETTEXT reads the Edit itself. Allow one extra character to detect duplicates.
        var text=new StringBuilder(expected.Length+2);
        UIntPtr count;
        if (SendMessageTimeout(field,0x000D,new IntPtr(text.Capacity),text,2,1000,out count)==IntPtr.Zero ||
            count.ToUInt64()!=(ulong)expected.Length || text.ToString()!=expected)
            throw new Exception("Unexpected text in disposable Notepad.");
    }
}
'@

$app = [Diagnostics.Process]::Start([Diagnostics.ProcessStartInfo]@{FileName=$notepad; UseShellExecute=$false})
$target = $null
try {
    if (!$app.WaitForInputIdle(10000)) { throw 'Notepad did not start.' }
    [NotepadFixture]::Check($app, '')
    if ($ContextCheck) {
        # Only this unsaved document on the clean hosted runner may receive keys.
        node "$PSScriptRoot/windows-context.mjs" --notepad $app.Id
        if ($LASTEXITCODE) { throw 'Notepad shortcut review failed.' }
        [NotepadFixture]::Check($app, 'I can do Thursday at 3 PM. Could we meet online?')
        Write-Output 'Verified exactly one context reply using double Caps in fresh Notepad.'
        return
    }
    $target = [Diagnostics.Process]::Start([Diagnostics.ProcessStartInfo]@{
        FileName=$helper; Arguments="$PID"; UseShellExecute=$false; CreateNoWindow=$true
        RedirectStandardInput=$true; RedirectStandardOutput=$true
    })
    $line = $target.StandardOutput.ReadLineAsync()
    if (!$line.Wait(20000) -or ($line.Result -split "`t")[0] -ne 'notepad - text field') {
        throw 'The shipping helper did not identify an empty Notepad field.'
    }
    [NotepadFixture]::Check($app, '')
    $phrase = 'SignFlow test draft.'
    $target.StandardInput.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($phrase)))
    $target.StandardInput.Close()
    if (!$target.WaitForExit(6000) -or $target.ExitCode -ne 0) { throw 'Notepad insertion failed.' }
    [NotepadFixture]::Check($app, $phrase)
    Write-Output 'Verified one phrase in a fresh, unsaved Windows Notepad document.'
} finally {
    foreach ($process in $target,$app) {
        if ($null -eq $process) { continue }
        if (!$process.HasExited) { $process.Kill(); $process.WaitForExit() }
        $process.Dispose()
    }
}
