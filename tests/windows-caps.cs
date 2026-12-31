// Key events only on the isolated browser fixture of a disposable CI machine.
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

class DoubleCaps {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,StringBuilder title,int length);
    [DllImport("user32.dll")] static extern void keybd_event(byte key,byte scan,uint flags,UIntPtr extra);
    static int Main(string[] args){
        if(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
           Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true")return 1;
        uint pid=uint.Parse(args[0]);
        var hwnd=GetForegroundWindow();
        bool away=args.Length==2 && args[1]=="away";
        string expected=args.Length==2 && args[1]=="notepad"?"Notepad":away?"SignFlow Away Fixture":"SignFlow Composer Fixture";
        for(int i=0;i<2;i++){
            uint current;
            var title=new StringBuilder(200);
            GetWindowThreadProcessId(hwnd,out current);
            GetWindowText(hwnd,title,title.Capacity);
            if(current!=pid || hwnd!=GetForegroundWindow() || !title.ToString().Contains(expected))return 2;
            if(away)return 0;
            keybd_event(0x14,0x3A,0,UIntPtr.Zero);
            Thread.Sleep(70);
            keybd_event(0x14,0x3A,2,UIntPtr.Zero);
            if(i==0)Thread.Sleep(90);
        }
        return 0;
    }
}
