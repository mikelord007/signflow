// Hosted runner only. Select a synthetic URL and read back the result. The
// production helper alone performs a write. No keyboard or navigation.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using UIA;

class Omnibox {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [MTAThread]
    static int Main(string[] args){
        if (Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted") return 1;
        var u=(IUIAutomation)new CUIAutomation();
        var win=u.ElementFromHandle(GetForegroundWindow());
        if (Process.GetProcessById(win.CurrentProcessId).ProcessName!="msedge" ||
            !win.CurrentName.Contains("SignFlow Omnibox Fixture")) return 2;
        var edits=win.FindAll((TreeScope)4,u.CreatePropertyCondition(30003,50004));
        for(int i=0;i<edits.Length;i++){
            var e=edits.GetElement(i);
            if (e.CurrentIsPassword!=0 || e.CurrentIsOffscreen!=0 || e.CurrentClassName!="OmniboxViewViews") continue;
            var v=(IUIAutomationValuePattern)e.GetCurrentPattern(10002);
            if (args[0]=="verify") return v.CurrentValue=="signflow fixture text" ? 0 : 3;
            if (args[0]!="focus") return 4;
            e.SetFocus();
            Thread.Sleep(350);
            if(u.CompareElements(e,u.GetFocusedElement())==0 || v.CurrentValue!="https://signflow.invalid/fixture")return 5;
            var t=(IUIAutomationTextPattern)e.GetCurrentPattern(10014);
            t.DocumentRange.Select();
            Thread.Sleep(250);
            var sel=t.GetSelection();
            return sel.Length==1 && sel.GetElement(0).GetText(-1)==v.CurrentValue ? 0 : 6;
        }
        return 7;
    }
}
