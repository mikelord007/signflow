# Only a disposable runner may put synthetic Windows Forms in the foreground.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Windows Forms integration requires a GitHub-hosted Windows runner.'
}
$work = (Resolve-Path "$PSScriptRoot\..\.work\desktop-test").Path
$helper = (Resolve-Path "$work\stage\resources\app\SignFlowTarget.exe").Path
$fixture = Join-Path $work 'SignFlowFormsFixture.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:anycpu /r:System.Windows.Forms.dll /r:System.Drawing.dll "/out:$fixture" "$PSScriptRoot\windows-forms.cs"
if ($LASTEXITCODE) { throw 'Windows Forms fixture compilation failed.' }
# PowerShell stands in for the SDK client PID. The editable window must
# belong to a separate process for the shipping helper to accept it.
& $fixture $helper $PID
if ($LASTEXITCODE) { throw 'Windows Forms insertion failed.' }
