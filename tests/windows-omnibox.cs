// Hosted-only discovery of the isolated Edge fixture's browser controls.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using UIA;

class Omnibox {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [MTAThread]
    static int Main(){
        if (Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted") return 1;
        var u=(IUIAutomation)new CUIAutomation();
        var win=u.ElementFromHandle(GetForegroundWindow());
        if (Process.GetProcessById(win.CurrentProcessId).ProcessName!="msedge" ||
            !win.CurrentName.Contains("SignFlow Omnibox Fixture")) return 2;
        var edits=win.FindAll((TreeScope)4,u.CreatePropertyCondition(30003,50004));
        Console.WriteLine("Edge editable controls: "+edits.Length);
        for(int i=0;i<edits.Length;i++){
            var e=edits.GetElement(i);
            if (e.CurrentIsPassword!=0 || e.CurrentIsOffscreen!=0) continue;
            Console.WriteLine("role={0} class={1} framework={2} id={3} address={4}",e.CurrentControlType,e.CurrentClassName,e.CurrentFrameworkId,e.CurrentAutomationId,e.CurrentName.ToLowerInvariant().Contains("address"));
            if (!e.CurrentName.ToLowerInvariant().Contains("address")) continue;
            e.SetFocus();
            Thread.Sleep(350);
            var focused=u.GetFocusedElement();
            Console.WriteLine("focus={0}, address={1}",focused.CurrentHasKeyboardFocus,u.CompareElements(e,focused));
            for(var a=e; a!=null && u.CompareElements(a,win)==0; a=u.RawViewWalker.GetParentElement(a)){
                Console.WriteLine("ancestor: role={0} class={1} id={2}",a.CurrentControlType,a.CurrentClassName,a.CurrentAutomationId);
            }
            var v=e.GetCurrentPattern(10002) as IUIAutomationValuePattern;
            var t=e.GetCurrentPattern(10014) as IUIAutomationTextPattern;
            Console.WriteLine("ValuePattern={0}, TextPattern={1}",v!=null,t!=null);
            if(v==null||t==null)continue;
            var sel=t.GetSelection();
            Console.WriteLine("value length={0}, readonly={1}, full text length={2}, ranges={3}, children={4}",v.CurrentValue.Length,v.CurrentIsReadOnly,t.DocumentRange.GetText(-1).Length,sel.Length,t.DocumentRange.GetChildren().Length);
            if(sel.Length==1)Console.WriteLine("selection length="+sel.GetElement(0).GetText(-1).Length);
        }
        return 0;
    }
}
