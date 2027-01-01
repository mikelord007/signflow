param([Parameter(Mandatory)][string]$Helper)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Foreground control test requires a GitHub-hosted Windows runner.'
}
$helperPath = (Resolve-Path -LiteralPath $Helper).Path
$work = Join-Path $env:RUNNER_TEMP "SignFlowLocate-$PID"
New-Item -ItemType Directory -Path $work | Out-Null
try {
    # Pump UIA messages in an independent WinForms UI thread. Only this
    # disposable window is ever a target. Send the accelerator only while it has focus.
    @'
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

class LocateFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
    static string helper,excluded;
    static Form form;
    static int clicks,unexpected;

    static void Check(bool ok,string problem) {
        if(!ok)throw new InvalidOperationException(problem);
    }
    static async Task<string> Query(string label,string snapshot=null,string exclude=null){
        Check(GetForegroundWindow()==form.Handle,"Lost fixture focus");
        string args="\""+label+"\" --exclude-pid "+(exclude??excluded);
        if(snapshot!=null)args+=" --invoke "+snapshot;
        using(var child=Process.Start(new ProcessStartInfo(helper,args) {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
        })){
            try{
                var reply=child.StandardOutput.ReadToEndAsync();
                Check(await Task.Run(()=>child.WaitForExit(6000)) && child.ExitCode==0,"Locator timeout or error");
                return await reply;
            }finally{if(!child.HasExited)child.Kill();}
        }
    }

    static T Add<T>(string label,int y) where T : Control,new(){
        var c=new T {AccessibleName=label,Text=label};
        c.SetBounds(20,y,180,32);
        form.Controls.Add(c);
        return c;
    }
    static async Task WaitForForeground(){
        for(int i=0;i<40 && GetForegroundWindow()!=form.Handle;i++){
            form.Activate();
            await Task.Delay(50);
        }
        Check(GetForegroundWindow()==form.Handle,"Expected foreground Settings fixture, visible="+form.Visible+" active="+(Form.ActiveForm==form)+" target="+form.Handle+" focused="+GetForegroundWindow()+" bounds="+form.Bounds);
    }
    static async Task ExerciseDesktop(string exe,string profile,string input){
        // The fixture button has a consequential label to exercise Nova's
        // confirmation policy, but only updates a local counter and flag.
        var action=Add<Button>("Send",15);
        bool background=false;
        action.Click+=(s,e)=>{
            // UI Automation can activate the button itself. Check its root
            // against this exact form, never just a matching process name.
            if(GetAncestor(GetForegroundWindow(),2)!=form.Handle)background=true;
            clicks++;
            File.WriteAllText(Path.Combine(profile,"clicked"),"ok");
        };
        form.Activate();
        await Task.Delay(250);
        await WaitForForeground();
        // Keep the live panel clear of the synthetic target.
        var workArea=Screen.FromControl(form).WorkingArea;
        Cursor.Position=new Point(workArea.Right-15,workArea.Bottom-15);
        string args="--disable-gpu --in-process-gpu --user-data-dir=\""+profile+"\" "+
            "--disable-background-networking --use-fake-device-for-media-stream "+
            "--disable-features=WebRtcHideLocalIpsWithMdns "+
            "\"--host-resolver-rules=MAP * ~NOTFOUND\" --proxy-server=http://127.0.0.1:9";
        var start=new ProcessStartInfo(exe,args) {
            WorkingDirectory=profile,UseShellExecute=false,CreateNoWindow=true
        };
        start.EnvironmentVariables["SIGNFLOW_FIXTURE_PID"]=Process.GetCurrentProcess().Id.ToString();
        start.EnvironmentVariables["SIGNFLOW_FIXTURE_INPUT"]=input;
        using(var child=Process.Start(start)){
            try{
                if(input=="typed"){
                    string ready=Path.Combine(profile,"hotkey-ready");
                    for(int i=0;!child.HasExited && !File.Exists(ready) && i<160;i++)await Task.Delay(50);
                    await WaitForForeground();
                    Check(File.Exists(ready) && GetForegroundWindow()==form.Handle,"Cannot test hotkey without foreground");
                    SendKeys.SendWait("^%+ ");
                }
                Check(await Task.Run(()=>child.WaitForExit(50000)),"Staged ink integration timed out");
                string result=Path.Combine(profile,"result.txt");
                Check(File.Exists(result),"Missing staged ink result");
                string report=File.ReadAllText(result);
                Console.WriteLine(report);
                Check(child.ExitCode==0,report);
                Check(clicks==1 && !background,"Expected one foreground invocation. Count "+clicks+", background "+background);
            }finally{if(!child.HasExited)child.Kill();}
        }
    }
    static async Task Exercise(){
        var settings=Add<Button>("Settings",15);
        settings.Click+=(s,e)=>clicks++;
        var send=Add<Button>("Send",60);
        send.Click+=(s,e)=>unexpected++;
        var menu=Add<CheckBox>("Menu",105);
        menu.Click+=(s,e)=>unexpected++;
        var disabled=Add<Button>("Disabled",150);
        disabled.Enabled=false;
        var secret=Add<TextBox>("Code",195);
        secret.PasswordChar='*';
        var duplicate=Add<Button>("Settings",240);
        duplicate.Visible=false;
        duplicate.Click+=(s,e)=>unexpected++;
        form.Activate();
        await Task.Delay(250);
        await WaitForForeground();
        string snapshot=await Query("settings");
        var fields=snapshot.Split(',');
        Check(fields.Length==7,"Missing exact match or malformed reply");
        var rect=settings.RectangleToScreen(settings.ClientRectangle);
        Check(Math.Abs(Int32.Parse(fields[0])-rect.X)<=3 && Math.Abs(Int32.Parse(fields[1])-rect.Y)<=3 &&
              Math.Abs(Int32.Parse(fields[2])-rect.Width)<=6 && Math.Abs(Int32.Parse(fields[3])-rect.Height)<=6 &&
              Int64.Parse(fields[4])==form.Handle.ToInt64() && Int32.Parse(fields[5])==Process.GetCurrentProcess().Id,
              "Expected physical settings rectangle and foreground identity");
        Check(clicks==0,"Location triggered a button");
        Check(await Query("Settings",null,fields[5])=="","Excluded foreground accepted");
        foreach(var miss in new[]{"Setting","Settings now","Code","Disabled",new string('x',65)})
            Check(await Query(miss)=="","Unsafe or inexact location accepted");
        foreach(var blocked in new[]{"Send","Menu","Exit","Close"}){
            var mark=await Query(blocked);
            Check(mark.Length>0,"Expected marker for "+blocked);
            Check(await Query(blocked,mark)=="","Unexpected action for "+blocked);
        }
        duplicate.Visible=true;
        Check(await Query("Settings")=="","Ambiguous match accepted");
        Check(await Query("Settings",snapshot)=="","Ambiguous invoke accepted");
        duplicate.Visible=false;
        settings.Left+=30;
        Check(await Query("Settings",snapshot)=="","Moved button accepted");
        settings.Left-=30;
        Check(await Query("Settings",snapshot+".1")=="","Mismatched runtime identity accepted");
        Check(clicks==0 && unexpected==0 && !menu.Checked,"Unapproved action");
        Check(await Query("Settings",snapshot)==snapshot,"Reviewed button not confirmed");
        await Task.Delay(200);
        Check(clicks==1 && unexpected==0,"Expected only one benign invocation");
        Console.WriteLine("Verified foreground location, reviewed Settings invocation and unsafe/ambiguous refusals.");
    }
    [STAThread] static int Main(string[] args){
        if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted")return 1;
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        helper=args[0];
        excluded=args[1];
        int code=1;
        using(form=new Form {Text="SignFlow locator fixture",Width=450,Height=360,TopMost=true,StartPosition=FormStartPosition.CenterScreen}){
            form.Shown+=async (s,e)=>{
                try{
                    if(args[0]=="--ink")await ExerciseDesktop(args[1],args[2],args[3]);
                    else await Exercise();
                    code=0;
                }
                catch(Exception error){Console.Error.WriteLine(error.Message);}
                finally{form.Close();}
            };
            Application.Run(form);
        }
        return code;
    }
}
'@ | Set-Content -Encoding ascii -LiteralPath "$work\Fixture.cs"
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:anycpu /r:System.Windows.Forms.dll /r:System.Drawing.dll "/out:$work\Fixture.exe" "$work\Fixture.cs"
    if ($LASTEXITCODE) { throw 'Locator fixture compilation failed.' }
    & "$work\Fixture.exe" $helperPath $PID
    if ($LASTEXITCODE) { throw 'Foreground control checks failed.' }

    # Only replace the disposable staged entry, never a release or installation.
    $stage = (Resolve-Path "$PSScriptRoot\..\.work\desktop-test\stage").Path
    $entry = Join-Path $stage 'resources\app\start.cjs'
    $original = (Resolve-Path "$PSScriptRoot\..\apps\desktop\start.cjs").Path
    if ($helperPath -ne (Join-Path $stage 'resources\app\SignFlowLocate.exe') -or
        (Get-FileHash -LiteralPath $entry).Hash -ne (Get-FileHash -LiteralPath $original).Hash) {
        throw 'Expected an unmodified disposable desktop stage.'
    }
    try {
        Copy-Item -LiteralPath "$PSScriptRoot\desktop-ink-smoke.cjs" -Destination $entry -Force
        foreach ($mode in 'signed','typed') {
            New-Item -ItemType Directory -Path "$work\$mode" | Out-Null
            & "$work\Fixture.exe" --ink "$stage\SignFlow.exe" "$work\$mode" $mode
            if ($LASTEXITCODE) { throw "Staged $mode Flow Dive ink integration failed." }
        }
    } finally {
        Copy-Item -LiteralPath $original -Destination $entry -Force
    }
} finally {
    Remove-Item -Recurse -Force -LiteralPath $work
}
