// Test-only native clicks and Ctrl+L, Backspace, Ctrl+T on the isolated
// Comet window. SignFlowTarget alone supplies text. Never send Enter.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using UIA;

class CometProbe {
    const string Query="signflow example";
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint button,uint x,uint y,uint data,UIntPtr extra);
    [DllImport("user32.dll")] static extern void keybd_event(byte key,byte scan,uint flags,UIntPtr extra);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    static void Key(byte n,bool up=false){keybd_event(n,0,up?2u:0u,UIntPtr.Zero);}
    static void Combo(byte n){
        Key(17);Key(n);Key(n,true);Key(17,true);
        Thread.Sleep(300);
    }
    static bool Click(IntPtr hwnd,IUIAutomationElement e){
        var rect=(double[])e.GetCurrentPropertyValue(30001);
        if(GetForegroundWindow()!=hwnd || rect[2]<50 || rect[3]<4 ||
            !SetCursorPos((int)(rect[0]+rect[2]/2),(int)(rect[1]+rect[3]/2)))return false;
        Thread.Sleep(40);
        if(GetForegroundWindow()!=hwnd)return false;
        mouse_event(2,0,0,0,UIntPtr.Zero);
        mouse_event(4,0,0,0,UIntPtr.Zero);
        Thread.Sleep(300);
        return true;
    }

    [MTAThread] static int Main(string[] args){
        if (Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
            Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true") return 1;
        SetProcessDPIAware();
        string mode=args[0];
        int pid=int.Parse(args[1]);
        var u=(IUIAutomation)new CUIAutomation();
        var hwnd=GetForegroundWindow();
        var win=u.ElementFromHandle(hwnd);
        if(win.CurrentProcessId!=pid || !Process.GetProcessById(pid).ProcessName.Equals("comet",StringComparison.OrdinalIgnoreCase))
            return 2;
        if(mode!="new-tab" && mode!="verify" && !win.CurrentName.Contains("SignFlow Omnibox Fixture"))return 3;
        if(mode=="window")return 0;
        var edits=win.FindAll((TreeScope)4,u.CreatePropertyCondition(30003,50004));
        for(int i=0;i<edits.Length;i++){
            var e=edits.GetElement(i);
            if(e.CurrentProcessId!=pid || e.CurrentIsPassword!=0 || e.CurrentIsEnabled==0 ||
                e.CurrentIsOffscreen!=0 || e.CurrentClassName!="OmniboxViewViews")continue;
            var v=(IUIAutomationValuePattern)e.GetCurrentPattern(10002);
            var t=(IUIAutomationTextPattern)e.GetCurrentPattern(10014);
            if(v==null || t==null || v.CurrentIsReadOnly!=0 || GetForegroundWindow()!=hwnd)return 4;
            if(mode=="verify")return v.CurrentValue==Query && t.DocumentRange.GetText(-1)==Query ? 0 : 5;
            if(mode=="tab"){
                if(v.CurrentValue!=Query)return 6;
                Combo(84);
                return 0;
            }
            if(mode=="clear"){
                if(v.CurrentValue!=Query)return 7;
                Combo(76);
                if(GetForegroundWindow()!=hwnd || u.CompareElements(e,u.GetFocusedElement())==0 ||
                    t.GetSelection().Length!=1 || t.GetSelection().GetElement(0).GetText(-1)!=Query)return 8;
                Key(8);Key(8,true);Thread.Sleep(300);
            }else if(mode=="url" || mode=="new-tab"){
                if(!Click(hwnd,e))return 9;
            }else return 10;
            if(GetForegroundWindow()!=hwnd || e.CurrentHasKeyboardFocus==0 ||
                u.CompareElements(e,u.GetFocusedElement())==0)return 11;
            var ranges=t.GetSelection();
            if(ranges.Length!=1)return 12;
            string selected=ranges.GetElement(0).GetText(-1);
            string raw=v.CurrentValue;
            if(mode!="url")return raw=="" && String.IsNullOrEmpty(selected) ? 0 : 13;
            // A real click can select an address with its scheme elided.
            if(raw!="https://signflow.invalid/fixture" && raw!="signflow.invalid/fixture")return 14;
            return selected==raw ? 0 : 15;
        }
        return 16;
    }
}
